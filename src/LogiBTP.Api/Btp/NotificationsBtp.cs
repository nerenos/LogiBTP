using System.Text.Json;
using LogiBTP.Crm;
using LogiBTP.Domaine.Ressources;
using LogiBTP.Domaine;
using LogiBTP.Notifications.Web;
using LogiBTP.Relances;
using LogiBTP.Relances.Web;
using LogiBTP.Socle.Web;
using LogiBTP.Socle;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Rappels du CRM devenus visibles (règle <see cref="ReglesRappel"/> : couleur selon les seuils de la société) : une
/// notification par rappel et par couleur (le passage à l'orange puis au rouge notifie de nouveau), au responsable
/// désigné par le rappel (individu → identifiant de connexion) ou, sans individu, à son auteur. Module CRM actif seulement.
/// </summary>
public sealed class SourceRappelsCrm(LogiBtpContext db, ModulesSociete modules) : ISourceNotifications
{
    public string Code => "crm-rappels";
    public TimeSpan Periode => TimeSpan.FromMinutes(1);
    public IReadOnlyList<TypeNotification> Types { get; } = [new("crm", "RAPPEL", "Rappels des notes et tâches du suivi")];

    private sealed record Ligne(long RapId, string RapType, DateTimeOffset? RapQuand, int? RapDelaiJours, long NotId, string NotEtat,
        DateTimeOffset? NotEcheance, string NotObjet, string? Utilisateur);

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        if (!await modules.EstActifAsync(ModulesFacultatifs.Crm, ct)) return [];
        // Pas d'accolades dans le SQL brut d'EF (lues comme paramètres) : valeur absente traitée ici.
        var seuilsJson = await db.Database.SqlQueryRaw<string>("SELECT cpa_valeur::text AS \"Value\" FROM crm_parametre WHERE cpa_cle = 'seuils_rappel'").FirstOrDefaultAsync(ct);
        var seuils = seuilsJson is null ? new SeuilsRappel() : JsonSerializer.Deserialize<SeuilsRappel>(seuilsJson, JsonSerializerOptions.Web) ?? new SeuilsRappel();
        var lignes = await db.Database.SqlQueryRaw<Ligne>("""
            SELECT r.rap_id, r.rap_type, r.rap_quand, r.rap_delai_jours, n.not_id, n.not_etat, n.not_echeance, n.not_objet,
                   coalesce(i.ind_utilisateur, r.rap_cree_par) AS utilisateur
            FROM crm_rappel r JOIN crm_note n ON n.not_id = r.rap_not_id LEFT JOIN individu i ON i.ind_id = r.rap_ind_id
            WHERE r.rap_traite_le IS NULL AND n.not_archivee_le IS NULL AND n.not_etat NOT IN ('TERMINE', 'MEMO', 'ANNULEE')
            """).ToListAsync(ct);
        var res = new List<NouvelleNotification>();
        foreach (var l in lignes)
        {
            var e = ReglesRappel.Etat(new RappelAEvaluer(l.RapType, l.RapQuand, l.RapDelaiJours), l.NotEtat, l.NotEcheance, seuils, maintenant);
            if (!e.Actif || !e.Visible || l.Utilisateur is null) continue;
            res.Add(new NouvelleNotification(l.Utilisateur, "crm", "RAPPEL", $"Rappel : {l.NotObjet}",
                l.NotEcheance is { } ech ? $"Échéance le {ech.ToLocalTime():dd/MM/yyyy HH:mm}" : null,
                e.Couleur switch { "ROUGE" => NiveauNotification.Urgent, "ORANGE" => NiveauNotification.Attention, _ => NiveauNotification.Info }, $"/crm/note/{l.NotId}", "crm_note", l.NotId.ToString(),
                $"crm-rappel:{l.RapId}:{e.Couleur}"));
        }
        return res;
    }
}

/// <summary>
/// Notes « à prendre » d'un service (mêmes conditions que la vue « a_prendre » de <see cref="LogiBTP.Crm.Web.ServiceCrm"/> :
/// sans responsable, avec un service, ni close, ni archivée, ni réponse) : à la création, au changement de service et au
/// rendu au service, une notification par membre du service actuel, sauf l'auteur de l'événement. L'événement est le
/// dernier de crm_note_historique et fait partie de la clé : jamais notifié deux fois, notifié de nouveau au suivant.
/// Seuls les événements récents comptent (<see cref="Anciennete"/>, sous la purge des notifications qui efface les clés) ;
/// une note reprise garde sa date de création d'origine. À chaque passage, les notifications « à prendre » d'une note prise,
/// close ou archivée depuis sont marquées traitées (le module CRM n'a pas d'accroche à la prise). Module CRM actif seulement.
/// </summary>
public sealed class SourceNotesAPrendre(LogiBtpContext db, ModulesSociete modules) : ISourceNotifications
{
    /// <summary>Âge maximal d'un événement notifié.</summary>
    public static readonly TimeSpan Anciennete = TimeSpan.FromDays(7);

    public string Code => "crm-a-prendre";
    public TimeSpan Periode => TimeSpan.FromMinutes(1);
    public IReadOnlyList<TypeNotification> Types { get; } = [new("crm", "A_PRENDRE", "Notes à prendre par mes services")];

    private sealed record Ligne(long NotId, int SrvId, string? Service, string Objet, bool Prive, bool Rgpd, DateTimeOffset? Echeance, long NhiId, string? Auteur);

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        if (!await modules.EstActifAsync(ModulesFacultatifs.Crm, ct)) return [];
        if (portee.GetService<ServiceNotification>() is { } notifications) await SolderPrisesAsync(notifications, ct);
        var lignes = await db.Database.SqlQueryRaw<Ligne>("""
            SELECT n.not_id, n.not_srv_id AS srv_id, s.srv_libelle AS service, n.not_objet AS objet, n.not_prive AS prive, n.not_rgpd AS rgpd,
                   n.not_echeance AS echeance, h.nhi_id, h.nhi_par AS auteur
            FROM crm_note n LEFT JOIN service s ON s.srv_id = n.not_srv_id
            JOIN LATERAL (
                SELECT x.nhi_id, x.nhi_par, CASE WHEN x.nhi_quoi = 'CREATION' THEN least(x.nhi_le, n.not_cree_le) ELSE x.nhi_le END AS le
                FROM crm_note_historique x
                WHERE x.nhi_not_id = n.not_id
                  AND (x.nhi_quoi = 'CREATION' OR (x.nhi_quoi = 'SERVICE' AND x.nhi_apres IS NOT NULL) OR (x.nhi_quoi = 'RESPONSABLE' AND x.nhi_apres IS NULL))
                ORDER BY x.nhi_id DESC LIMIT 1) h ON TRUE
            WHERE n.not_responsable_id IS NULL AND n.not_srv_id IS NOT NULL AND n.not_parent_id IS NULL AND n.not_archivee_le IS NULL
              AND n.not_etat <> ALL(@clos) AND h.le >= @depuis
            ORDER BY h.nhi_id
            """, new NpgsqlParameter("clos", ReglesNote.EtatsClos), new NpgsqlParameter("depuis", (maintenant - Anciennete).ToUniversalTime())).ToListAsync(ct);
        var res = new List<NouvelleNotification>();
        foreach (var service in lignes.GroupBy(l => l.SrvId))
        {
            var membres = await DestinatairesBtp.MembresAsync(db, service.Key, ct);
            foreach (var l in service)
            {
                // Note protégée : l'objet n'est pas écrit dans la notification (même masquage que la liste des notes).
                var objet = l.Prive ? "Note privée" : l.Rgpd ? "Données personnelles" : l.Objet;
                var texte = $"Service {l.Service ?? l.SrvId.ToString()}" + (l.Echeance is { } e ? $", échéance le {e.ToLocalTime():dd/MM/yyyy HH:mm}" : "");
                res.AddRange(membres.Where(m => !string.Equals(m, l.Auteur, StringComparison.OrdinalIgnoreCase)).Select(m =>
                    new NouvelleNotification(m, "crm", "A_PRENDRE", $"À prendre : {objet}", texte, NiveauNotification.Info, $"/crm/note/{l.NotId}", "crm_note",
                        l.NotId.ToString(), $"crm-a-prendre:{l.NotId}:{l.SrvId}:{l.NhiId}")));
            }
        }
        return res;
    }

    private async Task SolderPrisesAsync(ServiceNotification notifications, CancellationToken ct)
    {
        var notes = await db.Database.SqlQueryRaw<long>("""
            SELECT DISTINCT n.not_id AS "Value" FROM notification x JOIN crm_note n ON n.not_id::text = x.ntf_id_element
            WHERE x.ntf_module = 'crm' AND x.ntf_type = 'A_PRENDRE' AND x.ntf_type_element = 'crm_note' AND x.ntf_traitee_le IS NULL
              AND (n.not_responsable_id IS NOT NULL OR n.not_archivee_le IS NOT NULL OR n.not_etat = ANY(@clos))
            """, new NpgsqlParameter("clos", ReglesNote.EtatsClos)).ToListAsync(ct);
        foreach (var note in notes) await notifications.MarquerElementTraiteAsync("crm", "crm_note", note.ToString(), ct, "A_PRENDRE");
    }
}

/// <summary>
/// Tâches confiées (campagne T1223a, lot 7) : une notification au responsable d'une note à la création avec un responsable
/// et à chaque changement de responsable, et à chaque destinataire ajouté (non encore lu), sauf à l'auteur de l'événement.
/// Mêmes ancienneté, masquage (note privée ou RGPD) et lien que <see cref="SourceNotesAPrendre"/>. Module CRM actif seulement.
/// </summary>
public sealed class SourceTachesConfiees(LogiBtpContext db, ModulesSociete modules) : ISourceNotifications
{
    public string Code => "crm-confiees";
    public TimeSpan Periode => TimeSpan.FromMinutes(1);
    public IReadOnlyList<TypeNotification> Types { get; } = [new("crm", "CONFIEE", "Notes et tâches qui me sont confiées")];

    private sealed record Ligne(long NotId, string Utilisateur, string Objet, bool Prive, bool Rgpd, DateTimeOffset? Echeance, string Cle, string? Auteur, bool Destinataire);

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        if (!await modules.EstActifAsync(ModulesFacultatifs.Crm, ct)) return [];
        // Responsable : dernier événement qui l'a désigné (création avec responsable ou réassignation vers lui).
        // Destinataire : ajout récent, pas encore lu ; l'auteur est le dernier à avoir enregistré la note.
        var lignes = await db.Database.SqlQueryRaw<Ligne>("""
            SELECT n.not_id, i.ind_utilisateur AS utilisateur, n.not_objet AS objet, n.not_prive AS prive, n.not_rgpd AS rgpd,
                   n.not_echeance AS echeance, 'resp:' || h.nhi_id AS cle, h.nhi_par AS auteur, FALSE AS destinataire
            FROM crm_note n JOIN individu i ON i.ind_id = n.not_responsable_id
            JOIN LATERAL (
                SELECT x.nhi_id, x.nhi_par, x.nhi_quoi, x.nhi_apres, CASE WHEN x.nhi_quoi = 'CREATION' THEN least(x.nhi_le, n.not_cree_le) ELSE x.nhi_le END AS le
                FROM crm_note_historique x
                WHERE x.nhi_not_id = n.not_id AND (x.nhi_quoi = 'CREATION' OR (x.nhi_quoi = 'RESPONSABLE' AND x.nhi_apres IS NOT NULL))
                ORDER BY x.nhi_id DESC LIMIT 1) h ON TRUE
            WHERE i.ind_utilisateur IS NOT NULL AND n.not_archivee_le IS NULL AND n.not_etat <> ALL(@clos) AND h.le >= @depuis
              AND (h.nhi_quoi = 'CREATION' OR h.nhi_apres = n.not_responsable_id::text)
            UNION ALL
            SELECT n.not_id, i.ind_utilisateur, n.not_objet, n.not_prive, n.not_rgpd, n.not_echeance, 'dest:' || d.nde_ind_id,
                   coalesce(n.not_maj_par, n.not_cree_par), TRUE
            FROM crm_note_destinataire d JOIN crm_note n ON n.not_id = d.nde_not_id JOIN individu i ON i.ind_id = d.nde_ind_id
            WHERE i.ind_utilisateur IS NOT NULL AND d.nde_lu_le IS NULL AND n.not_archivee_le IS NULL AND d.nde_ajoute_le >= @depuis
            ORDER BY 1, 7
            """, new NpgsqlParameter("clos", ReglesNote.EtatsClos), new NpgsqlParameter("depuis", (maintenant - SourceNotesAPrendre.Anciennete).ToUniversalTime())).ToListAsync(ct);
        return lignes.Where(l => !string.Equals(l.Utilisateur, l.Auteur, StringComparison.OrdinalIgnoreCase)).Select(l =>
        {
            // Note protégée : l'objet n'est pas écrit dans la notification (même masquage que la liste des notes).
            var objet = l.Prive ? "Note privée" : l.Rgpd ? "Données personnelles" : l.Objet;
            var titre = l.Destinataire ? $"Message reçu : {objet}" : $"Confiée à vous : {objet}";
            var texte = l.Echeance is { } e ? $"Échéance le {e.ToLocalTime():dd/MM/yyyy HH:mm}" : null;
            return new NouvelleNotification(l.Utilisateur, "crm", "CONFIEE", titre, texte, NiveauNotification.Info, $"/crm/note/{l.NotId}", "crm_note",
                l.NotId.ToString(), $"crm-confiee:{l.NotId}:{l.Cle}");
        }).ToList();
    }
}

/// <summary>
/// Habilitations des salariés actifs et des matériels expirées ou à renouveler dans les 30 jours (la dernière par type et
/// élément) : une synthèse par jour au responsable du service de la ressource (service principal du salarié, service du
/// matériel), aux services administratifs (RH) pour les salariés, sinon aux administrateurs.
/// </summary>
public sealed class SourceHabilitations(LogiBtpContext db) : ISourceNotifications
{
    public string Code => "ressources-habilitations";
    public TimeSpan Periode => TimeSpan.FromHours(6);
    public IReadOnlyList<TypeNotification> Types { get; } = [new("ressources", "HABILITATION", "Habilitations expirées ou à renouveler")];

    private sealed record Ligne(string TypeElement, string Code, DateOnly? ObtenueLe, DateOnly? ValideJusquAu, int? DureeMois, string? Responsable);

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        var lignes = await db.Database.SqlQueryRaw<Ligne>("""
            WITH derniere AS (
                SELECT DISTINCT ON (h.hab_type_element, h.hab_id_element, h.hab_tha_code) h.*
                FROM habilitation h ORDER BY h.hab_type_element, h.hab_id_element, h.hab_tha_code, h.hab_obtenue_le DESC NULLS LAST, h.hab_id DESC)
            SELECT d.hab_type_element AS type_element, d.hab_tha_code AS code, d.hab_obtenue_le AS obtenue_le, d.hab_valide_jusqu_au AS valide_jusqu_au, t.tha_duree_mois AS duree_mois,
                   CASE d.hab_type_element
                     WHEN 'salarie' THEN (SELECT r.ind_utilisateur FROM salarie s JOIN service_membre m ON m.sme_ind_id = s.sal_ind_id AND m.sme_principal
                                          JOIN service sv ON sv.srv_id = m.sme_srv_id JOIN individu r ON r.ind_id = sv.srv_responsable_id WHERE s.sal_id = d.hab_id_element)
                     ELSE (SELECT r.ind_utilisateur FROM materiel mt JOIN service sv ON sv.srv_id = mt.mat_srv_id JOIN individu r ON r.ind_id = sv.srv_responsable_id
                           WHERE mt.mat_id = d.hab_id_element) END AS responsable
            FROM derniere d JOIN type_habilitation t ON t.tha_code = d.hab_tha_code
            WHERE (d.hab_type_element = 'salarie' AND EXISTS (SELECT 1 FROM salarie s WHERE s.sal_id = d.hab_id_element AND s.sal_actif))
               OR (d.hab_type_element = 'materiel' AND EXISTS (SELECT 1 FROM materiel m WHERE m.mat_id = d.hab_id_element AND m.mat_etat <> 'REBUT'))
            """).ToListAsync(ct);
        var aujourdhui = DateOnly.FromDateTime(maintenant.LocalDateTime);
        var alertes = lignes.Select(l => (l.TypeElement, l.Responsable, Etat: ReglesRessources.Etat(new HabilitationEvaluee(l.Code, l.ObtenueLe, l.ValideJusquAu), l.DureeMois, aujourdhui, 30).Etat))
            .Where(x => x.Etat is "EXPIREE" or "A_RENOUVELER").ToList();
        if (alertes.Count == 0) return [];
        var admins = await DestinatairesBtp.AdministrateursAsync(db, ct);
        // Salariés : aussi les membres des services administratifs, la RH du Pointage (T1223d, Q9) ; un compte n'est compté qu'une fois.
        var rh = await DestinatairesBtp.MembresNatureAsync(db, "ADMINISTRATIF", ct);
        var parDestinataire = alertes.SelectMany(a =>
        {
            List<string> dest = [.. a.TypeElement == TypesFiche.Salarie ? rh : [], .. a.Responsable is { } r ? [r] : Array.Empty<string>()];
            return (dest.Count > 0 ? dest : admins).Distinct(StringComparer.OrdinalIgnoreCase).Select(x => (Dest: x, a.Etat, a.TypeElement));
        }).GroupBy(x => x.Dest.ToLowerInvariant());
        return parDestinataire.Select(g =>
        {
            // Le compte ne porte que sur les ressources du destinataire : dit dans le texte, et écran filtré quand il n'y a qu'un genre.
            var genres = g.Select(x => x.TypeElement).Distinct().ToList();
            var seul = genres.Count == 1 ? genres[0] : null;
            var expirees = g.Count(x => x.Etat == "EXPIREE");
            var aRenouveler = g.Count() - expirees;
            return new NouvelleNotification(g.First().Dest, "ressources", "HABILITATION",
                $"Habilitations{(seul is null ? "" : seul == TypesFiche.Salarie ? " des salariés" : " des matériels")} : {expirees} expirée(s), {aRenouveler} à renouveler dans les 30 jours",
                (seul == TypesFiche.Salarie ? "CACES, visites médicales…" : seul is null ? "CACES, visites médicales, contrôles des matériels…" : "Contrôles périodiques…")
                    + " Seules celles dont vous avez la charge sont comptées ; l'écran montre celles de toute la société.",
                expirees > 0 ? NiveauNotification.Attention : NiveauNotification.Info, "/ressources/habilitations?jours=30" + (seul is null ? "" : $"&element={seul}"),
                null, null, $"habilitations:{aujourdhui:yyyy-MM-dd}");
        }).ToList();
    }
}

/// <summary>
/// Entretiens du matériel (lot 5c-4, toutes les 6 h) : plans effectifs en retard ou à prévoir dans les 30 jours
/// (<see cref="PlansEntretien.CalculerAsync"/>), synthèse quotidienne au responsable du service du matériel, sinon aux
/// comptes ADMIN.
/// </summary>
public sealed class SourceEntretiens(LogiBtpContext db) : ISourceNotifications
{
    public string Code => "ressources-entretiens";
    public TimeSpan Periode => TimeSpan.FromHours(6);
    public IReadOnlyList<TypeNotification> Types { get; } = [new("ressources", "ENTRETIEN", "Entretiens du matériel en retard ou à prévoir")];

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        var aujourdhui = DateOnly.FromDateTime(maintenant.LocalDateTime);
        var alertes = (await PlansEntretien.CalculerAsync(db, null, aujourdhui, ct))
            .Where(e => e.Echeance.Etat is "EN_RETARD" or "A_PREVOIR").ToList();
        if (alertes.Count == 0) return [];
        var admins = await DestinatairesBtp.AdministrateursAsync(db, ct);
        var parDestinataire = alertes.SelectMany(a => a.Responsable is { } r ? [(Dest: r, a.Echeance.Etat)] : admins.Select(x => (Dest: x, a.Echeance.Etat)))
            .GroupBy(x => x.Dest.ToLowerInvariant());
        return parDestinataire.Select(g =>
        {
            var retard = g.Count(x => x.Etat == "EN_RETARD");
            return new NouvelleNotification(g.First().Dest, "ressources", "ENTRETIEN",
                $"Entretiens du matériel : {retard} en retard, {g.Count() - retard} à prévoir dans les 30 jours",
                "Plans d'entretien (heures, kilomètres, mois)", retard > 0 ? NiveauNotification.Attention : NiveauNotification.Info, "/ressources/habilitations?jours=30",
                null, null, $"entretiens:{aujourdhui:yyyy-MM-dd}");
        }).ToList();
    }
}

/// <summary>
/// Étapes des ordres (module Exécution, E45 ; toutes les heures, module actif) : étape en retard (date prévue dépassée
/// sans validation) à la ressource principale (salarié), sinon au responsable de l'ordre, sinon au responsable du service ;
/// contrôle du N+1 attendu depuis plus de deux jours au responsable du service porteur (ou de son parent) et à ses
/// délégués en vigueur (`f_controleurs_service`).
/// </summary>
public sealed class SourceEtapesExecution(LogiBtpContext db) : ISourceNotifications
{
    public string Code => "execution-etapes";
    public TimeSpan Periode => TimeSpan.FromHours(1);
    public IReadOnlyList<TypeNotification> Types { get; } =
        [new("execution", "ETAPE_RETARD", "Étapes d'ordres en retard"), new("execution", "ETAPE_CONTROLE", "Contrôles du N+1 en attente")];

    private sealed record Ligne(long OreId, long EntId, string? Numero, string Libelle, DateOnly? PrevuLe, DateOnly? ValideLe, string Genre, string? Destinataire);

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        var aujourdhui = DateOnly.FromDateTime(maintenant.LocalDateTime);
        var lignes = await db.Database.SqlQueryRaw<Ligne>("""
            WITH ordres AS (
                SELECT d.ent_id, d.ent_numero, d.ent_srv_id, d.ent_responsable_id, d.ent_ressource
                FROM v_ordres_ouverts v JOIN document d ON d.ent_id = v.ent_id WHERE f_module_actif('execution')),
            responsable AS (
                SELECT s.srv_id, (SELECT i.ind_utilisateur FROM individu i WHERE i.ind_id = coalesce(s.srv_responsable_id, p.srv_responsable_id)) AS code
                FROM service s LEFT JOIN service p ON p.srv_id = s.srv_parent_id)
            SELECT e.ore_id, o.ent_id, o.ent_numero AS numero, e.ore_libelle AS libelle, e.ore_prevu_le AS prevu_le, e.ore_valide_le AS valide_le, 'RETARD' AS genre,
                   coalesce((SELECT i.ind_utilisateur FROM salarie sa JOIN individu i ON i.ind_id = sa.sal_ind_id
                              WHERE coalesce(e.ore_ressource, o.ent_ressource) ->> 'type' = 'SALARIE' AND sa.sal_id::text = coalesce(e.ore_ressource, o.ent_ressource) ->> 'id'),
                            (SELECT i.ind_utilisateur FROM individu i WHERE i.ind_id = o.ent_responsable_id),
                            (SELECT r.code FROM responsable r WHERE r.srv_id = o.ent_srv_id)) AS destinataire
            FROM exe_ordre_etape e JOIN ordres o ON o.ent_id = e.ore_ordre_id
            WHERE e.ore_valide_le IS NULL AND e.ore_prevu_le < @j
            UNION ALL
            SELECT e.ore_id, o.ent_id, o.ent_numero, e.ore_libelle, e.ore_prevu_le, e.ore_valide_le, 'CONTROLE', i.ind_utilisateur
            FROM exe_ordre_etape e JOIN ordres o ON o.ent_id = e.ore_ordre_id
            LEFT JOIN LATERAL f_controleurs_service(o.ent_srv_id, @j) c ON TRUE
            LEFT JOIN individu i ON i.ind_id = c.ind_id AND i.ind_utilisateur IS NOT NULL
            WHERE e.ore_controle AND e.ore_valide_le IS NOT NULL AND e.ore_controle_le IS NULL AND e.ore_valide_le <= @j - 2
            """, new Npgsql.NpgsqlParameter("j", aujourdhui)).ToListAsync(ct);
        // Contrôle : une ligne par contrôleur (responsable, délégués) ; sans compte, la ligne ne compte que si aucun
        // contrôleur de l'étape n'en a (alors les administrateurs).
        lignes = lignes.Where(l => l.Destinataire is not null || l.Genre != "CONTROLE"
            || !lignes.Any(x => x.Genre == "CONTROLE" && x.OreId == l.OreId && x.Destinataire is not null)).DistinctBy(l => (l.OreId, l.Genre, l.Destinataire)).ToList();
        if (lignes.Count == 0) return [];
        var admins = await DestinatairesBtp.AdministrateursAsync(db, ct);
        return lignes.SelectMany(l => (l.Destinataire is { } d ? [d] : admins).Select(dest => l.Genre == "RETARD"
            ? new NouvelleNotification(dest, "execution", "ETAPE_RETARD", $"Ordre {l.Numero ?? l.EntId.ToString()} : « {l.Libelle} » en retard",
                $"Prévue le {l.PrevuLe:dd/MM/yyyy}, pas encore validée", NiveauNotification.Attention, $"/document/{l.EntId}", null, null, $"exe-retard:{l.OreId}:{l.PrevuLe:yyyy-MM-dd}")
            : new NouvelleNotification(dest, "execution", "ETAPE_CONTROLE", $"Ordre {l.Numero ?? l.EntId.ToString()} : contrôle de « {l.Libelle} » attendu",
                $"Étape validée le {l.ValideLe:dd/MM/yyyy}", NiveauNotification.Info, $"/document/{l.EntId}", null, null, $"exe-controle:{l.OreId}"))).ToList();
    }
}

/// <summary>
/// Pièces des sous-traitants (module Sous-traitance, § 5.3 ; une fois par jour, module actif) : pour chaque marché de
/// sous-traitance en cours, pièces à échéance ou en défaut (manquantes, expirées) ; une synthèse par jour aux membres du
/// service des achats (code ACHAT), sinon aux administrateurs.
/// </summary>
public sealed class SourcePiecesSousTraitance(LogiBtpContext db) : ISourceNotifications
{
    public string Code => "sous-traitance-pieces";
    public TimeSpan Periode => TimeSpan.FromHours(6);
    public IReadOnlyList<TypeNotification> Types { get; } = [new("sous_traitance", "PIECES", "Pièces des sous-traitants à fournir ou à renouveler")];

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        if (!await portee.GetRequiredService<ModulesSociete>().EstActifAsync(ModulesFacultatifs.SousTraitance, ct)) return [];
        var marches = await db.Database.SqlQueryRaw<int>("SELECT mar_id AS \"Value\" FROM marche WHERE mar_sens = 'ST' AND mar_statut = 'EN_COURS'").ToListAsync(ct);
        if (marches.Count == 0) return [];
        var service = portee.GetRequiredService<LogiBTP.SousTraitance.Web.ServiceSousTraitance>();
        int defaut = 0, echeance = 0, concernes = 0;
        foreach (var m in marches)
        {
            var c = await service.ConformiteMarcheAsync(m, ct);
            var d = c.Pieces.Count(p => p.Etat is "MANQUANTE" or "EXPIREE" && p.Obligatoire);
            if (d + c.AEcheance.Count > 0) concernes++;
            (defaut, echeance) = (defaut + d, echeance + c.AEcheance.Count);
        }
        if (concernes == 0) return [];
        var destinataires = await DestinatairesBtp.MembresAsync(db, ["ACHAT"], ct);
        if (destinataires.Count == 0)
        {
            destinataires = await DestinatairesBtp.AdministrateursAsync(db, ct);
        }
        var jour = DateOnly.FromDateTime(maintenant.LocalDateTime);
        return destinataires.Select(dest => new NouvelleNotification(dest, "sous_traitance", "PIECES",
            $"Sous-traitance : {defaut} pièce(s) manquante(s) ou expirée(s), {echeance} à renouveler",
            $"{concernes} marché(s) de sous-traitance concerné(s)", defaut > 0 ? NiveauNotification.Attention : NiveauNotification.Info, "/liste/marches_st?vue=1203", null, null,
            $"st-pieces:{jour:yyyy-MM-dd}")).ToList();
    }
}

/// <summary>
/// Demandes de paiement direct ou de délégation à accepter (ST16) : toutes les heures, une notification par demande non
/// traitée à trois jours de son échéance (réception + 15 jours) ou en retard, au conducteur de travaux du chantier du
/// marché (son compte), sinon aux membres du service Chantier, sinon Achat, sinon aux administrateurs ; clé par demande et
/// par jour.
/// </summary>
public sealed class SourcePaiementsDirects(LogiBtpContext db) : ISourceNotifications
{
    public string Code => "sous-traitance-paiements";
    public TimeSpan Periode => TimeSpan.FromHours(1);
    public IReadOnlyList<TypeNotification> Types { get; } = [new("sous_traitance", "PAIEMENT", "Demandes de paiement des sous-traitants à accepter")];

    private sealed record Demande(long Id, int MarcheId, string? Marche, string? Tiers, string? Facture, string? Conducteur);

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        if (!await portee.GetRequiredService<ModulesSociete>().EstActifAsync(ModulesFacultatifs.SousTraitance, ct)) return [];
        var demandes = await portee.GetRequiredService<LogiBTP.SousTraitance.Web.ServicePaiementDirect>().AEcheanceAsync(ct);
        if (demandes.Count == 0) return [];
        var infos = (await db.Database.SqlQueryRaw<Demande>("""
            SELECT p.spd_id AS id, p.spd_marche_id AS marche_id, m.mar_code AS marche, t.per_raison_sociale AS tiers, coalesce(d.ent_reference_externe, d.ent_numero) AS facture,
                   i.ind_utilisateur AS conducteur
            FROM stt_paiement_direct p JOIN marche m ON m.mar_id = p.spd_marche_id JOIN document d ON d.ent_id = p.spd_facture_id
            LEFT JOIN personne t ON t.per_id = d.ent_tiers_id LEFT JOIN chantier c ON c.cha_id = m.mar_cha_id
            LEFT JOIN individu i ON i.ind_id = c.cha_conducteur_ind_id
            WHERE p.spd_etat = 'RECUE'
            """).ToListAsync(ct)).ToDictionary(x => x.Id);
        var destinataires = await db.Database.SqlQueryRaw<string>("""
            SELECT DISTINCT i.ind_utilisateur AS "Value" FROM service s JOIN service_membre m ON m.sme_srv_id = s.srv_id JOIN individu i ON i.ind_id = m.sme_ind_id
            WHERE s.srv_code = (SELECT srv_code FROM service WHERE srv_code IN ('CHANTIER', 'ACHAT') AND EXISTS (SELECT 1 FROM service_membre x WHERE x.sme_srv_id = srv_id)
                                ORDER BY srv_code = 'CHANTIER' DESC LIMIT 1)
              AND i.ind_utilisateur IS NOT NULL
            """).ToListAsync(ct);
        if (destinataires.Count == 0)
        {
            destinataires = await DestinatairesBtp.AdministrateursAsync(db, ct);
        }
        var jour = DateOnly.FromDateTime(maintenant.LocalDateTime);
        return (from d in demandes
                where infos.ContainsKey(d.Id)
                let i = infos[d.Id]
                from dest in i.Conducteur is { } cond ? [cond] : destinataires
                select new NouvelleNotification(dest, "sous_traitance", "PAIEMENT",
                    d.Delai.Depasse ? $"Demande de paiement en retard : {i.Tiers}" : $"Demande de paiement à accepter avant le {d.Delai.Echeance:dd/MM/yyyy} : {i.Tiers}",
                    $"Facture {i.Facture}, marché {i.Marche}", d.Delai.Depasse ? NiveauNotification.Attention : NiveauNotification.Info, $"/fiche/marche/{i.MarcheId}", null, null,
                    $"st-paiement:{d.Id}:{jour:yyyy-MM-dd}")).ToList();
    }
}

/// <summary>
/// Module Stock, lot 5 (S17, S18, S27) : toutes les heures, saisies de stock de la borne à valider (une notification par
/// pièce aux magasiniers — membres d'un service LOGISTIQUE — et au responsable du service du salarié, sinon aux
/// administrateurs) ; une fois par jour, EPI et outillage dotés à renouveler dans les 30 jours (synthèse par salarié au
/// responsable de son service, sinon aux administrateurs).
/// </summary>
public sealed class SourceStockBtp(LogiBtpContext db) : ISourceNotifications
{
    public string Code => "stock";
    public TimeSpan Periode => TimeSpan.FromHours(1);
    public IReadOnlyList<TypeNotification> Types { get; } =
        [new("stock", "A_VALIDER", "Sorties et retours saisis à la borne, à valider"), new("stock", "RENOUVELER", "EPI et outillage dotés à renouveler"),
         new("stock", "PEREMPTION", "Lots périssables en stock proches de leur date limite")];

    private sealed record SaisieSql(long EntId, string? Numero, string? Nom, int? Salarie);
    private sealed record SalarieSql(int Id, string Nom, int? Service);
    private sealed record PeremptionSql(long Lieu, string Code, int Lots, int Perimes, DateOnly Premiere);

    private Task<List<string>> ChefsAsync(int salarie, CancellationToken ct) =>
        db.Database.SqlQueryRaw<string>($"""
            SELECT DISTINCT c.ind_utilisateur AS "Value" FROM ({ComptesBtp.SqlChefs}) c WHERE c.sal_id = @s AND c.ind_utilisateur IS NOT NULL
            """, new Npgsql.NpgsqlParameter("s", salarie)).ToListAsync(ct);

    private Task<List<string>> AdministrateursAsync(CancellationToken ct) => DestinatairesBtp.AdministrateursAsync(db, ct);

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        if (!await portee.GetRequiredService<ModulesSociete>().EstActifAsync(ModulesFacultatifs.Stock, ct)) return [];
        var r = new List<NouvelleNotification>();
        var magasiniers = await DestinatairesBtp.MembresNatureAsync(db, "LOGISTIQUE", ct);
        var saisies = await db.Database.SqlQueryRaw<SaisieSql>("""
            SELECT d.ent_id, d.ent_numero AS numero, s.sal_prenom || ' ' || s.sal_nom AS nom, d.ent_stk_salarie_id AS salarie
            FROM document d LEFT JOIN salarie s ON s.sal_id = d.ent_stk_salarie_id WHERE d.ent_stk_a_valider
            """).ToListAsync(ct);
        foreach (var x in saisies)
        {
            var dest = magasiniers.Union(x.Salarie is { } sa ? await ChefsAsync(sa, ct) : []).Distinct().ToList();
            if (dest.Count == 0) dest = await AdministrateursAsync(ct);
            r.AddRange(dest.Select(d => new NouvelleNotification(d, "stock", "A_VALIDER", $"Stock : saisie à la borne à valider ({x.Numero})",
                $"{x.Nom ?? "Salarié"} : sortie ou retour comptés dans le stock, à accepter ou refuser", NiveauNotification.Info, "/stock/a-valider", null, null, $"stock-a-valider:{x.EntId}")));
        }
        // Renouvellements : une fois par jour (clé datée), articles dont la date de renouvellement tombe dans les 30 jours.
        var jour = DateOnly.FromDateTime(maintenant.LocalDateTime);
        var aRenouveler = (await MagasinBtp.RenouvellementsAsync(db, null, ct)).Where(x => x.Renouveler is { } d && d <= jour.AddDays(30)).ToList();
        foreach (var g in aRenouveler.GroupBy(x => x.Salarie))
        {
            var nom = (await db.Database.SqlQuery<string>($"SELECT sal_prenom || ' ' || sal_nom AS \"Value\" FROM salarie WHERE sal_id = {g.Key}").ToListAsync(ct)).FirstOrDefault() ?? "Salarié";
            var dest = await ChefsAsync(g.Key, ct);
            if (dest.Count == 0) dest = await AdministrateursAsync(ct);
            var echus = g.Count(x => x.Renouveler <= jour);
            r.AddRange(dest.Select(d => new NouvelleNotification(d, "stock", "RENOUVELER", $"Dotations : {g.Count()} article(s) à renouveler pour {nom}",
                echus > 0 ? $"{echus} déjà échu(s)" : "Dans les 30 jours", echus > 0 ? NiveauNotification.Attention : NiveauNotification.Info, $"/fiche/salarie/{g.Key}", null, null,
                $"stock-renouveler:{g.Key}:{jour:yyyy-MM-dd}")));
        }
        // Péremption (S24.7) : une fois par jour et par lieu, lots d'articles périssables encore en stock dont la date
        // limite tombe dans le délai d'alerte du lieu (slp_alerte_peremption, 30 jours par défaut), périmés compris.
        var peremptions = await db.Database.SqlQuery<PeremptionSql>($"""
            SELECT q.lieu_id AS lieu, c.cha_code AS code, count(*)::int AS lots, count(*) FILTER (WHERE l.lot_limite < {jour})::int AS perimes, min(l.lot_limite) AS premiere
            FROM v_stk_stock_lot q JOIN stk_lot l ON l.lot_id = q.lot_id JOIN stk_article_suivi s ON s.sas_ele_id = l.lot_ele_id AND s.sas_perissable
            JOIN chantier c ON c.cha_id = q.lieu_id LEFT JOIN stk_lieu_parametre p ON p.slp_lieu_id = q.lieu_id
            WHERE q.quantite > 0 AND l.lot_limite IS NOT NULL AND l.lot_limite <= {jour} + coalesce(p.slp_alerte_peremption, 30)
            GROUP BY q.lieu_id, c.cha_code
            """).ToListAsync(ct);
        if (peremptions.Count > 0)
        {
            var dest = magasiniers.Count > 0 ? magasiniers : await AdministrateursAsync(ct);
            foreach (var p in peremptions)
                r.AddRange(dest.Select(d => new NouvelleNotification(d, "stock", "PEREMPTION", $"Stock {p.Code} : {p.Lots} lot(s) périssable(s) à écouler",
                    p.Perimes > 0 ? $"{p.Perimes} lot(s) déjà périmé(s)" : $"Première date limite le {p.Premiere:dd/MM/yyyy}",
                    p.Perimes > 0 ? NiveauNotification.Attention : NiveauNotification.Info, "/liste/stk_lots", null, null, $"stock-peremption:{p.Lieu}:{jour:yyyy-MM-dd}")));
        }
        return r;
    }
}

/// <summary>
/// Certificat de l'installation (module Installation, § 5.3 ; toutes les 6 h) : 30 jours avant son échéance, puis chaque
/// jour, notification aux comptes ADMIN de chaque base ; le renouvellement automatique (tâche planifiée) a lieu 60 jours
/// avant pour l'autorité LogiBTP : un rappel signale qu'il a échoué, ou qu'un certificat importé est à renouveler.
/// </summary>
public sealed class SourceCertificat(LogiBtpContext db, LogiBTP.Installation.Web.CertificatServeur certificat) : ISourceNotifications
{
    public string Code => "installation-certificat";
    public TimeSpan Periode => TimeSpan.FromHours(6);
    public IReadOnlyList<TypeNotification> Types { get; } = [new("installation", "CERTIFICAT", "Certificat HTTPS à renouveler")];

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        if (certificat.Fin is not { } fin) return [];
        var jours = (int)Math.Floor((fin - maintenant).TotalDays);
        if (jours > 30) return [];
        var admins = await DestinatairesBtp.AdministrateursAsync(db, ct);
        var infos = certificat.Dossier.Infos();
        var titre = jours < 0 ? $"Certificat HTTPS expiré depuis le {fin:dd/MM/yyyy}" : $"Certificat HTTPS à renouveler : échéance le {fin:dd/MM/yyyy} ({jours} jour(s))";
        var texte = infos?.Origine switch
        {
            LogiBTP.Installation.OrigineCertificat.LogiBtp => "Le renouvellement automatique a échoué : lancer « installation certificat renouveler » sur le serveur.",
            LogiBTP.Installation.OrigineCertificat.LetsEncrypt => "Le renouvellement Let's Encrypt a échoué : lancer Certificat-LetsEncrypt.ps1 -Renouveler sur le serveur (identifiants DNS, accès internet).",
            _ => $"Certificat émis par {infos?.Emetteur} : le renouveler auprès de son émetteur puis « installation certificat importer ».",
        };
        var aujourdhui = DateOnly.FromDateTime(maintenant.LocalDateTime);
        return admins.Select(a => new NouvelleNotification(a, "installation", "CERTIFICAT", titre, texte, jours < 7 ? NiveauNotification.Urgent : NiveauNotification.Attention,
            "/parametres/installation", null, null, $"certificat:{aujourdhui:yyyy-MM-dd}"));
    }
}

/// <summary>
/// Relances à préparer (plans/relances.md, lot 9, Q15) : le planificateur de chaque base compte les relances dues du jour et
/// notifie « N relances à préparer » aux personnes qui ont le droit de les préparer (Créer sur le nœud « relances »), une fois
/// par jour. Jamais d'envoi : la préparation d'un lot et sa validation restent un geste de la personne. Module Relances actif
/// seulement.
/// Hors requête HTTP, <see cref="SpecialisationRelanceBtp"/> ne verrait ni le module Règlements ni les droits : le calcul
/// passe par <see cref="SpecialisationRelanceNuit"/> (services de la portée de la base) et se fait pour chaque destinataire
/// avec sa propre portée (SOI, EQUIPE, SERVICE, TOUT), comme sa liste de travail. Sans module Droits : administrateurs seuls.
/// </summary>
public sealed class SourceRelancesAPreparer(LogiBtpContext db, RelanceDbContext relances, ModulesSociete modules, ILogger<SpecialisationRelanceBtp> journal) : ISourceNotifications
{
    public string Code => "relances-a-preparer";
    public TimeSpan Periode => TimeSpan.FromHours(6);
    public IReadOnlyList<TypeNotification> Types { get; } = [new("relance", "A_PREPARER", "Relances à préparer")];

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        if (!await modules.EstActifAsync(ModulesFacultatifs.Relance, ct)) return [];
        var service = new ServiceRelance(relances, new SpecialisationRelanceNuit(portee, journal));
        var destinataires = await DestinatairesAsync(db, portee.GetService<IDroits>(), ct);
        return await NotificationsAsync(service, destinataires, DateOnly.FromDateTime(maintenant.LocalDateTime), ct);
    }

    private sealed record LigneCompte(string Code, string Profil);

    /// <summary>Comptes de personnes actifs et valides qui peuvent préparer un lot (Créer sur le nœud) ; sans module Droits : administrateurs.</summary>
    public static async Task<List<Utilisateur>> DestinatairesAsync(DbContext db, IDroits? droits, CancellationToken ct)
    {
        var comptes = await db.Database.SqlQueryRaw<LigneCompte>("""
            SELECT cpt_code AS code, cpt_profil AS profil FROM compte
            WHERE cpt_type = 'PERSONNE' AND cpt_actif AND (cpt_valide_jusqu_au IS NULL OR cpt_valide_jusqu_au >= current_date)
            ORDER BY cpt_code
            """).ToListAsync(ct);
        var res = new List<Utilisateur>();
        foreach (var c in comptes)
        {
            var u = new Utilisateur(c.Code, c.Profil);
            if (droits is null ? u.EstAdmin : await droits.AutoriseAsync(u, SpecialisationRelanceBtp.Noeud, ActionsDroits.Creer, ct)) res.Add(u);
        }
        return res;
    }

    /// <summary>
    /// Une notification par destinataire ayant au moins une relance due à <paramref name="jour"/> dans sa portée ; clé : un jour,
    /// un destinataire (une seule notification par jour).
    /// </summary>
    public static async Task<List<NouvelleNotification>> NotificationsAsync(ServiceRelance service, IReadOnlyList<Utilisateur> destinataires, DateOnly jour, CancellationToken ct)
    {
        var res = new List<NouvelleNotification>();
        foreach (var u in destinataires)
        {
            var n = (await service.Dues(jour, u, ct)).Sum(g => g.Pieces.Count);
            if (n == 0) continue;
            res.Add(new NouvelleNotification(u.Code, "relance", "A_PREPARER", n == 1 ? "1 relance à préparer" : $"{n} relances à préparer",
                "Devis envoyés et factures échues à relancer : préparez le lot puis validez-le, rien n'est envoyé sans votre validation.",
                NiveauNotification.Info, "/relances", null, null, $"relances-a-preparer:{jour:yyyy-MM-dd}"));
        }
        return res;
    }
}

/// <summary>
/// Module MCP, lot 10 : propositions des agents en attente (non échues), une notification par proposition au délégant
/// (compte de la délégation qui l'a déposée), adresse de l'écran de la proposition ; module MCP actif seulement. Clé par
/// proposition : notifiée une fois.
/// </summary>
public sealed class SourcePropositionsAgents(LogiBTP.Mcp.Web.McpDbContext db, ModulesSociete modules) : ISourceNotifications
{
    public string Code => "mcp-propositions";
    public TimeSpan Periode => TimeSpan.FromMinutes(5);
    public IReadOnlyList<TypeNotification> Types { get; } = [new("agents", "PROPOSITION", "Propositions des agents à valider")];

    public async Task<IEnumerable<NouvelleNotification>> ProduireAsync(IServiceProvider portee, DateTimeOffset maintenant, CancellationToken ct)
    {
        if (!await modules.EstActifAsync(ModulesFacultatifs.Mcp, ct)) return [];
        var jour = DateOnly.FromDateTime(maintenant.UtcDateTime);
        var attente = await db.Propositions.AsNoTracking()
            .Where(p => p.MprEtat == LogiBTP.Mcp.EtatProposition.EnAttente && p.MprEcheance > jour)
            .OrderBy(p => p.MprId).Take(500).ToListAsync(ct);
        return attente.Select(p => new NouvelleNotification(p.MprCompte, "agents", "PROPOSITION", $"Proposition à valider : {p.MprLibelle}",
            $"Agent {p.MprClient}, échéance le {p.MprEcheance:dd/MM/yyyy}", NiveauNotification.Info, AdressesApp.UrlProposition(p.MprId), "proposition",
            p.MprId.ToString(System.Globalization.CultureInfo.InvariantCulture), $"mcp-proposition:{p.MprId}")).ToList();
    }
}
