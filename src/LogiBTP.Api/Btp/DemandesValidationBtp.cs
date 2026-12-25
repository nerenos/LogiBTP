using LogiBTP.Crm;
using LogiBTP.Crm.Web;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LogiBTP.Api.Btp;

/// <summary>Service lu pour la chaîne des demandes de validation.</summary>
public sealed record ServiceValidation(int Id, string Libelle, long? ResponsableId, int? ParentId);

/// <summary>Individu dont le compte peut valider un type de pièce, et son service (principal d'abord).</summary>
public sealed record Valideur(long Id, string Libelle, int? SrvId);

/// <summary>Personnes qui reçoivent une demande : service, responsable, et destinataires quand le responsable manque ou ne peut pas valider.</summary>
public sealed record ChaineValidation(int? SrvId, long? ResponsableId, IReadOnlyList<long> Destinataires);

/// <summary>Demande de validation déjà ouverte sur la pièce.</summary>
public sealed record DemandeEnCours(long Id, string Objet);

/// <summary>Individu proposé (identifiant et nom).</summary>
public sealed record IndividuPropose(long Id, string Libelle);

/// <summary>Demande proposée à l'écran avant son enregistrement.</summary>
public sealed record DemandeProposee(int? SrvId, IndividuPropose? Responsable, IReadOnlyList<IndividuPropose> Destinataires, DemandeEnCours? EnCours);

/// <summary>
/// Demandes de validation (campagne T1223d, plan 1, lot 3, Q2 a) : une demande a toujours quelqu'un pour la recevoir.
/// Responsable du service de la pièce, sinon du service du demandeur ; si aucun n'est désigné, ou si celui trouvé ne peut
/// pas valider ce type, tous les comptes qui ont Valider sur le type en sont destinataires. La validation de la pièce clôt
/// la demande. Pièce déjà validée (lot 2.13, Q10) : la demande porte sur un nouvel indice, adressée à ceux qui dévalident ce
/// type et close par la dévalidation. Une seule règle, sur le serveur : l'écran la lit par <c>GET /api/documents/{id}/demande-validation</c>.
/// </summary>
public static class DemandesValidationBtp
{
    /// <summary>Délai proposé, en jours.</summary>
    private const int Delai = 2;

    /// <summary>Ordres dont la validation est demandée dès leur création par transformation (Q2).</summary>
    private static readonly string[] DemandesAutomatiques = [TypesDocument.EOf, TypesDocument.EPo, TypesDocument.EDap, TypesDocument.EDac, TypesDocument.EOst];

    private sealed record LigneCompte(string Profil, long Id, string Libelle, int? SrvId);
    private sealed record Piece(long Id, long Groupe, int TydId, string Code, string Famille, string Libelle, string? Numero, int? SrvId, decimal? Montant, bool Verrouille);

    public static RouteGroupBuilder MapDemandesValidation(this RouteGroupBuilder api)
    {
        api.MapGet("/documents/{id:long}/demande-validation", (long id, HttpContext http, LogiBtpContext db, IDroits? droits, CancellationToken ct) =>
            ProposerAsync(db, id, Utilisateur.Depuis(http), droits, ct));
        return api;
    }

    /// <summary>
    /// Chaîne de repli. Le demandeur ne se demande rien à lui-même : responsable du service trouvé, il laisse la place au
    /// responsable du service parent. Service de la demande : celui de la pièce, sinon du demandeur, sinon d'un valideur
    /// (une tâche sans responsable a un service).
    /// </summary>
    public static ChaineValidation Chaine(int? srvPiece, long? demandeur, int? srvDemandeur, IReadOnlyList<ServiceValidation> services, IReadOnlyList<Valideur> valideurs)
    {
        var parId = services.ToDictionary(s => s.Id);
        long? Responsable(int? srv)
        {
            if (srv is not int id || !parId.TryGetValue(id, out var s)) return null;
            if (s.ResponsableId is null || s.ResponsableId != demandeur) return s.ResponsableId;
            var parent = s.ParentId is int p ? parId.GetValueOrDefault(p)?.ResponsableId : null;
            return parent == demandeur ? null : parent;
        }

        var responsable = Responsable(srvPiece) ?? Responsable(srvDemandeur);
        var autres = valideurs.Where(v => v.Id != demandeur).ToList();
        var destinataires = responsable is long r && autres.Any(v => v.Id == r) ? [] : autres.Select(v => v.Id).Where(v => v != responsable).ToList();
        return new ChaineValidation(srvPiece ?? srvDemandeur ?? (responsable is null ? autres.FirstOrDefault(v => v.SrvId is not null)?.SrvId : null), responsable, destinataires);
    }

    /// <summary>Individus des comptes de personnes actifs qui ont l'action (Valider, Devalider) sur le type ; sans module Droits : administrateurs.</summary>
    public static async Task<List<Valideur>> ValideursAsync(DbContext db, string famille, string code, IDroits? droits, CancellationToken ct,
        string action = ActionsDroits.Valider)
    {
        var comptes = await db.Database.SqlQueryRaw<LigneCompte>("""
            SELECT c.cpt_profil AS profil, i.ind_id AS id, trim(concat_ws(' ', i.ind_prenom, i.ind_nom)) AS libelle,
                   (SELECT m.sme_srv_id FROM service_membre m JOIN service s ON s.srv_id = m.sme_srv_id AND s.srv_actif
                    WHERE m.sme_ind_id = i.ind_id ORDER BY m.sme_principal DESC, m.sme_srv_id LIMIT 1) AS srv_id
            FROM compte c JOIN individu i ON lower(i.ind_utilisateur) = lower(c.cpt_code) AND i.ind_actif
            WHERE c.cpt_type = 'PERSONNE' AND c.cpt_actif AND (c.cpt_valide_jusqu_au IS NULL OR c.cpt_valide_jusqu_au >= current_date)
            ORDER BY i.ind_nom, i.ind_prenom, i.ind_id
            """).ToListAsync(ct);
        var profils = new HashSet<string>();
        foreach (var profil in comptes.Select(c => c.Profil).Distinct())
        {
            var u = new Utilisateur("", profil);
            if (droits is null ? u.EstAdmin : await droits.AutoriseAsync(u, FamillesDocument.NoeudDroits(famille, code), action, ct)) profils.Add(profil);
        }
        return comptes.Where(c => profils.Contains(c.Profil)).Select(c => new Valideur(c.Id, c.Libelle, c.SrvId)).ToList();
    }

    /// <summary>Dernier indice de la pièce, par son identifiant ou celui de son groupe d'indices ; service : le sien, sinon celui de son type (ordres).</summary>
    private static Task<Piece?> PieceAsync(DbContext db, long id, CancellationToken ct) =>
        db.Database.SqlQueryRaw<Piece>("""
            SELECT d.ent_id AS id, coalesce(d.ent_groupe_id, d.ent_id) AS groupe, d.ent_tyd_id AS tyd_id, t.tyd_code AS code, t.tyd_famille AS famille,
                   t.tyd_libelle AS libelle, d.ent_numero AS numero, coalesce(d.ent_srv_id, t.tyd_srv_id) AS srv_id, d.ent_total_ht AS montant, d.ent_verrouille AS verrouille
            FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id
            WHERE d.ent_id = @id OR d.ent_groupe_id = @id ORDER BY d.ent_id DESC LIMIT 1
            """, new NpgsqlParameter("id", id)).FirstOrDefaultAsync(ct);

    /// <summary>Chaîne appliquée à un type de pièce et à un service, pour ce demandeur.</summary>
    private static async Task<(ChaineValidation Chaine, List<Valideur> Valideurs)> AppliquerAsync(DbContext db, string famille, string code, int? srv, Utilisateur u,
        IDroits? droits, CancellationToken ct, string action = ActionsDroits.Valider)
    {
        var services = await db.Database.SqlQueryRaw<ServiceValidation>("""
            SELECT srv_id AS id, srv_libelle AS libelle, srv_responsable_id AS responsable_id, srv_parent_id AS parent_id FROM service WHERE srv_actif
            """).ToListAsync(ct);
        var demandeur = await ComptesBtp.IndividuAsync(db, u.Code, ct);
        var miens = demandeur is long ind
            ? await db.Database.SqlQueryRaw<int>("SELECT sme_srv_id AS \"Value\" FROM service_membre WHERE sme_ind_id = @i", new NpgsqlParameter("i", ind)).ToListAsync(ct) : [];
        var mien = services.Where(s => miens.Contains(s.Id)).OrderBy(s => s.Libelle, StringComparer.CurrentCulture).FirstOrDefault()?.Id;
        var valideurs = await ValideursAsync(db, famille, code, droits, ct, action);
        return (Chaine(srv is int x && services.Any(s => s.Id == x) ? x : null, demandeur, mien, services, valideurs), valideurs);
    }

    /// <summary>Demande proposée au demandeur : qui la recevra, et la demande déjà ouverte sur la pièce.</summary>
    public static async Task<DemandeProposee> ProposerAsync(DbContext db, long id, Utilisateur u, IDroits? droits, CancellationToken ct)
    {
        var piece = await PieceAsync(db, id, ct) ?? throw ExceptionMetier.Introuvable($"Document {id}");
        if (droits is not null) await droits.ExigerAsync(u, FamillesDocument.NoeudDroits(piece.Famille, piece.Code), ActionsDroits.Consulter, ct);
        var (chaine, valideurs) = await AppliquerAsync(db, piece.Famille, piece.Code, piece.SrvId, u, droits, ct,
            piece.Verrouille ? ActionsDroits.Devalider : ActionsDroits.Valider);
        IndividuPropose? responsable = null;
        if (chaine.ResponsableId is long r)
        {
            responsable = await db.Database.SqlQueryRaw<IndividuPropose>(
                "SELECT ind_id AS id, trim(concat_ws(' ', ind_prenom, ind_nom)) AS libelle FROM individu WHERE ind_id = @i", new NpgsqlParameter("i", r)).FirstOrDefaultAsync(ct);
        }
        var enCours = await db.Database.SqlQueryRaw<DemandeEnCours>("""
            SELECT n.not_id AS id, n.not_objet AS objet FROM crm_note n JOIN crm_type_note t ON t.tno_id = n.not_tno_id AND t.tno_code = @type
            JOIN crm_note_lien l ON l.nli_not_id = n.not_id AND l.nli_type_element = 'document' AND l.nli_id_element = @groupe
            WHERE n.not_etat <> ALL(@clos) AND n.not_archivee_le IS NULL ORDER BY n.not_id DESC LIMIT 1
            """, new NpgsqlParameter("type", TypesNote.Validation), new NpgsqlParameter("groupe", piece.Groupe.ToString()),
            new NpgsqlParameter("clos", ReglesNote.EtatsClos)).FirstOrDefaultAsync(ct);
        return new DemandeProposee(chaine.SrvId, responsable,
            valideurs.Where(v => chaine.Destinataires.Contains(v.Id)).Select(v => new IndividuPropose(v.Id, v.Libelle)).ToList(), enCours);
    }

    /// <summary>
    /// Demande créée par le serveur : tâche du CRM (module actif) de type Validation, adressée par la chaîne. Une demande
    /// impossible à créer est journalisée, l'action de l'appelant reste faite.
    /// </summary>
    public static async Task CreerAsync(DbContext db, IServiceProvider services, TypeDocument type, long groupe, int? srv, string objet, string? message, Utilisateur u, CancellationToken ct)
    {
        if (!await services.GetRequiredService<ModulesSociete>().EstActifAsync(ModulesFacultatifs.Crm, ct)) return;
        try
        {
            var (chaine, _) = await AppliquerAsync(db, type.TydFamille, type.TydCode, srv, u, services.GetService<IDroits>(), ct);
            var tno = await db.Database.SqlQueryRaw<int?>("SELECT tno_id AS \"Value\" FROM crm_type_note WHERE tno_code = @t AND tno_actif",
                new NpgsqlParameter("t", TypesNote.Validation)).FirstOrDefaultAsync(ct);
            await services.GetRequiredService<ServiceCrm>().Enregistrer(null, new NoteSaisie(NatureNote.Tache, EtatNote.AFaire, tno, chaine.SrvId, objet, message,
                chaine.ResponsableId, DateTimeOffset.UtcNow.AddDays(Delai), null, false, false, false, [new LienSaisi("document", groupe.ToString(), true)], [.. chaine.Destinataires]), u, ct);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            services.GetRequiredService<ILoggerFactory>().CreateLogger("Droits").LogWarning(e, "Demande de validation non créée pour le document {Document}", groupe);
        }
    }

    /// <summary>
    /// Ordre né d'une transformation (OF, PO, DAP, DAC, OST) et laissé en brouillon : demandé à valider aussitôt, sauf si son
    /// auteur peut le valider lui-même. Agent IA : rien, il passe par ses propositions.
    /// </summary>
    public static async Task ApresTransformationAsync(DbContext db, IServiceProvider services, long entId, TypeDocument type, Utilisateur u, CancellationToken ct)
    {
        if (u.Agent is not null || !DemandesAutomatiques.Contains(type.TydCode)) return;
        if (u.EstAdmin || (services.GetService<IDroits>() is { } droits
            && await droits.AutoriseAsync(u, FamillesDocument.NoeudDroits(type.TydFamille, type.TydCode), ActionsDroits.Valider, ct))) return;
        if (await PieceAsync(db, entId, ct) is not { Verrouille: false } piece) return;
        await CreerAsync(db, services, type, piece.Groupe, piece.SrvId, $"Validation demandée : {type.TydLibelle} {piece.Numero ?? piece.Id.ToString()}", null, u, ct);
    }
}
