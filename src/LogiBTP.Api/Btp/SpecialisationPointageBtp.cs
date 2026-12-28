using LogiBTP.Annuaire.Web;
using LogiBTP.Calendrier.Web;
using LogiBTP.Crm.Web;
using LogiBTP.Crm;
using LogiBTP.Planning.Web;
using LogiBTP.Pointage;
using LogiBTP.Pointage.Web;
using LogiBTP.Socle.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Spécialisation du module Pointage par le cœur : salariés et intérimaires actifs (service principal par
/// `service_membre`), chantiers ouverts et internes (`cha_interne`, db/199), types de main-d'œuvre = natures du
/// regroupement MO, services, ordres de la famille E (module Exécution actif) ; droit de saisie : le salarié lui-même,
/// le responsable de son service (ou du service parent). Synthèse (lot 2) : RH = membre d'un service de nature
/// ADMINISTRATIF ou profil qui valide les pointages de tous ; chef = responsable du service principal du salarié ou de son parent ; demande de correction : tâche
/// du CRM au service administratif (module CRM actif). Jours travaillés : calendrier effectif du salarié (fériés et
/// fermetures exclus). Congés : tâche du CRM au service administratif à la demande, absence tenue dans le planning
/// (module Planning actif ; tâche gérée d'origine « conge »).
/// </summary>
public class SpecialisationPointageBtp(IHttpContextAccessor http) : SpecialisationPointage
{
    private IServiceProvider Services => http.HttpContext?.RequestServices ?? throw new InvalidOperationException("Pointage : contexte HTTP absent");

    private sealed record CalendrierSalarie(int Id, int? CalId, int? SrvId);

    /// <summary>Jours travaillés d'une semaine : journées à minutes du calendrier effectif du salarié (lundi à vendredi s'il est inconnu).</summary>
    public override async Task<Dictionary<int, List<DateOnly>>> JoursTravaillesAsync(PointageDbContext db, IReadOnlyCollection<int> salaries, DateOnly lundi, CancellationToken ct)
    {
        var r = (await MinutesPrevuesAsync(db, salaries, lundi, ct)).ToDictionary(x => x.Key, x => x.Value.Keys.Order().ToList());
        foreach (var s in salaries.Where(s => !r.ContainsKey(s))) r[s] = Enumerable.Range(0, 5).Select(i => lundi.AddDays(i)).ToList();
        return r;
    }

    /// <summary>Minutes de chaque journée travaillée, d'après le calendrier effectif du salarié (fériés, fermetures du service exclus).</summary>
    public override async Task<Dictionary<int, Dictionary<DateOnly, int>>> MinutesPrevuesAsync(PointageDbContext db, IReadOnlyCollection<int> salaries, DateOnly lundi, CancellationToken ct)
    {
        var calendriers = Services.GetRequiredService<ServiceCalendrier>();
        var lignes = await db.Database.SqlQueryRaw<CalendrierSalarie>("""
            SELECT sal_id AS id, cal_id, srv_id FROM v_salarie_calendrier WHERE sal_id = ANY(@ids)
            """, new NpgsqlParameter("ids", salaries.ToArray())).ToListAsync(ct);
        var cache = new Dictionary<(int?, int?), Dictionary<DateOnly, int>>();
        var r = new Dictionary<int, Dictionary<DateOnly, int>>();
        foreach (var l in lignes)
        {
            if (!cache.TryGetValue((l.CalId, l.SrvId), out var jours))
            {
                jours = (await calendriers.JourneesAsync(l.CalId, lundi, lundi.AddDays(6), l.SrvId is int s ? [new Portee("service", s.ToString())] : [], ct))
                    .Where(j => j.Minutes > 0).ToDictionary(j => j.Date, j => j.Minutes);
                cache[(l.CalId, l.SrvId)] = jours;
            }
            r[l.Id] = jours;
        }
        return r;
    }

    public override Task<int?> SalarieDeAsync(PointageDbContext db, Utilisateur u, CancellationToken ct) => ComptesBtp.SalarieAsync(db, u.Code, ct);

    private sealed record TacheExistante(long Id, int Version);

    /// <summary>
    /// Après un congé : à la demande, tâche du CRM au service administratif, tenue à jour puis fermée au traitement ; dans le planning, absence du salarié
    /// (option tant que demandée, confirmée et à la couleur de la nature une fois validée, supprimée si refusée ou
    /// annulée ; demi-journées bornées à midi ; heures calculées par le calendrier, mode 2).
    /// </summary>
    public override async Task ApresCongeAsync(PointageDbContext db, IServiceProvider services, Utilisateur u, SalariePointage salarie, CongeEntite c, string action,
        CancellationToken ct)
    {
        var modules = services.GetRequiredService<ModulesSociete>();
        var journal = services.GetRequiredService<ILoggerFactory>().CreateLogger("Pointage");
        var objet = $"Congé demandé : {salarie.Nom} {salarie.Prenom} du {c.PcoDu:dd/MM/yyyy}{(c.PcoDebutMidi ? " après-midi" : "")} au {c.PcoAu:dd/MM/yyyy}{(c.PcoFinMidi ? " midi" : "")}";
        if (action == "DEMANDER" && await modules.EstActifAsync(ModulesFacultatifs.Crm, ct))
        {
            var srv = await db.Database.SqlQueryRaw<int?>(
                "SELECT srv_id AS \"Value\" FROM service WHERE srv_nature = 'ADMINISTRATIF' AND srv_actif ORDER BY srv_parent_id NULLS FIRST, srv_ordre LIMIT 1").FirstOrDefaultAsync(ct);
            if (srv is int service)
            {
                try
                {
                    var note = await services.GetRequiredService<ServiceCrm>().Enregistrer(null, new NoteSaisie(NatureNote.Tache, EtatNote.AFaire, null, service,
                        objet,
                        c.PcoCommentaire is null ? null : $"<p>{System.Net.WebUtility.HtmlEncode(c.PcoCommentaire)}</p>",
                        null, DateTimeOffset.UtcNow.AddDays(2), null, false, false, false, [new LienSaisi(TypesFiche.Salarie, salarie.Id.ToString(), true)], null), u, ct);
                    c.PcoNotId = note.Note.Id;
                    await db.SaveChangesAsync(ct);
                }
                catch (Exception e) when (e is not OperationCanceledException)
                {
                    journal.LogWarning(e, "Tâche du CRM non créée pour le congé {Conge}", c.PcoId);
                }
            }
        }
        // Demande traitée : tâche terminée, même module CRM coupé entre-temps ; demande modifiée : l'objet suit ses dates.
        else if (c.PcoNotId is long tache)
        {
            var etat = c.PcoEtat == EtatConge.Demande ? null : EtatNote.Termine;
            await db.Database.ExecuteSqlAsync($"UPDATE crm_note SET not_etat = coalesce({etat}, not_etat), not_objet = left({objet}, 200), not_maj_par = {u.Code}, not_maj_le = now() WHERE not_id = {tache} AND not_etat IN ({EtatNote.AFaire}, {EtatNote.EnCours})", ct);
        }
        if (!await modules.EstActifAsync(ModulesFacultatifs.Planning, ct)) return;
        try
        {
            var planning = services.GetRequiredService<ServicePlanning>();
            var existante = c.PcoTacId is long t
                ? await db.Database.SqlQueryRaw<TacheExistante>("SELECT tac_id AS id, tac_version AS version FROM pla_tache WHERE tac_id = @t", new NpgsqlParameter("t", t)).FirstOrDefaultAsync(ct)
                : null;
            if (c.PcoEtat is "REFUSE" or "ANNULE")
            {
                if (existante is not null) await planning.SupprimerAsync(existante.Id, existante.Version, u, ct, true);
                c.PcoTacId = null;
            }
            else
            {
                var nature = c.PcoNature is null ? null : await db.NaturesAbsence.AsNoTracking().FirstOrDefaultAsync(n => n.PnaCode == c.PcoNature, ct);
                var valide = c.PcoEtat == "VALIDE";
                var saisie = new TacheSaisie(2, LiaisonsBtp.DateHeure(c.PcoDu, c.PcoDebutMidi ? 12 : 0),
                    c.PcoFinMidi ? LiaisonsBtp.DateHeure(c.PcoAu, 12) : LiaisonsBtp.DateHeure(c.PcoAu.AddDays(1)), null, 1, salarie.SrvId, "absence", null,
                    valide ? nature?.PnaLibelle ?? "Absence" : "Congé demandé", [new AffectationSaisie(salarie.Interimaire ? "INTERIM" : "SALARIE", salarie.Id.ToString())],
                    "conge", c.PcoId.ToString(), c.PcoCommentaire, 0, valide ? nature?.PnaCouleur : null, valide ? "CONFIRMEE" : "OPTION", existante?.Version);
                if (existante is not null) await planning.ModifierAsync(existante.Id, saisie, u, ct, true);
                else c.PcoTacId = await planning.CreerIdAsync(saisie, u, ct, true);
            }
            await db.SaveChangesAsync(ct);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            journal.LogWarning(e, "Absence du planning non tenue pour le congé {Conge}", c.PcoId);
        }
    }

    public override Task<List<SalariePointage>> SalariesAsync(PointageDbContext db, FiltreSalaries f, CancellationToken ct) =>
        db.Database.SqlQueryRaw<SalariePointage>("""
            SELECT s.sal_id AS id, coalesce(s.sal_matricule_paie, s.sal_code) AS matricule, s.sal_nom AS nom, s.sal_prenom AS prenom, sv.srv_id, sv.srv_libelle AS service,
                   coalesce(s.sal_statut = 'INTERIM', FALSE) AS interimaire, s.sal_ppf_id AS ppf_id, s.sal_agence AS agence,
                   -- Matricule affiché : celui de la paie, suivi du code (db/251 : le matricule historique recopie le code).
                   CASE WHEN s.sal_matricule_paie IS NULL THEN NULL ELSE s.sal_code END AS code, s.sal_matricule_paie AS matricule_paie, s.sal_poste AS fonction
            FROM salarie s
            LEFT JOIN service_membre sm ON sm.sme_ind_id = s.sal_ind_id AND sm.sme_principal
            LEFT JOIN service sv ON sv.srv_id = sm.sme_srv_id
            WHERE (@ids IS NULL AND s.sal_actif AND s.sal_usage <> 'N' AND (s.sal_date_sortie IS NULL OR s.sal_date_sortie >= current_date - 31)
                   AND (@srv IS NULL OR sv.srv_id = @srv OR sv.srv_parent_id = @srv)
                   AND (@srvs IS NULL OR sv.srv_id = ANY(@srvs) OR sv.srv_parent_id = ANY(@srvs))
                   AND (@fct IS NULL OR s.sal_poste = ANY(@fct))
                   AND (@mots IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(@mots) m WHERE unaccent(concat_ws(' ', s.sal_nom, s.sal_prenom, s.sal_code, s.sal_matricule_paie)) NOT ILIKE unaccent(m)))
                   OR s.sal_id = ANY(@ids))
            ORDER BY s.sal_nom, s.sal_prenom
            LIMIT @n
            """,
            SqlBtp.P("ids", f.Ids?.ToArray(), NpgsqlTypes.NpgsqlDbType.Array | NpgsqlTypes.NpgsqlDbType.Integer),
            SqlBtp.P("srv", f.Service, NpgsqlTypes.NpgsqlDbType.Integer),
            new NpgsqlParameter("srvs", NpgsqlTypes.NpgsqlDbType.Array | NpgsqlTypes.NpgsqlDbType.Integer) { Value = f.Services is { Count: > 0 } ? f.Services.ToArray() : DBNull.Value },
            new NpgsqlParameter("fct", NpgsqlTypes.NpgsqlDbType.Array | NpgsqlTypes.NpgsqlDbType.Text) { Value = f.Fonctions is { Count: > 0 } ? f.Fonctions.ToArray() : DBNull.Value },
            // Recherche par mots, dans n'importe quel ordre et sans accents : « Martin Raphaël » trouve MARTIN Raphael (B1227B, M6).
            new NpgsqlParameter("mots", NpgsqlTypes.NpgsqlDbType.Array | NpgsqlTypes.NpgsqlDbType.Text) { Value = string.IsNullOrWhiteSpace(f.Recherche) ? DBNull.Value
                : f.Recherche.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Select(m => $"%{m.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%").ToArray() },
            new NpgsqlParameter("n", f.Ids?.Count ?? f.Taille)).ToListAsync(ct);

    public override Task<List<ChantierPointage>> ChantiersAsync(PointageDbContext db, string? recherche, IReadOnlyCollection<int>? ids, CancellationToken ct) =>
        db.Database.SqlQueryRaw<ChantierPointage>("""
            SELECT c.cha_id AS id, c.cha_code AS code, c.cha_libelle AS libelle, (c.cha_statut <> 'OUVERT' AND NOT c.cha_interne) AS clos, c.cha_interne AS interne,
                   c.cha_ville AS ville, t.per_raison_sociale AS client
            FROM chantier c LEFT JOIN personne t ON t.per_id = c.cha_tiers_id
            WHERE (@ids IS NULL AND ((c.cha_statut = 'OUVERT' AND (NOT f_chantier_dotation(c.cha_id) OR f_chantier_entretien_ouvert(c.cha_id))) OR c.cha_interne)
                   AND (@r IS NULL OR c.cha_code ILIKE @r OR c.cha_libelle ILIKE @r OR c.cha_ville ILIKE @r)
                   OR c.cha_id = ANY(@ids))
            ORDER BY c.cha_interne, c.cha_code DESC
            LIMIT 50
            """,
            SqlBtp.P("ids", ids?.ToArray(), NpgsqlTypes.NpgsqlDbType.Array | NpgsqlTypes.NpgsqlDbType.Integer),
            new NpgsqlParameter("r", NpgsqlTypes.NpgsqlDbType.Text) { Value = string.IsNullOrWhiteSpace(recherche) ? DBNull.Value : $"%{recherche.Trim()}%" }).ToListAsync(ct);

    /// <summary>Bouton « Tous » de la borne (A30) : chantiers ouverts (hors dotations, sauf entretien en cours) et internes, sans la limite de la recherche.</summary>
    public override Task<List<ChantierPointage>> TousChantiersAsync(PointageDbContext db, CancellationToken ct) =>
        db.Database.SqlQueryRaw<ChantierPointage>("""
            SELECT c.cha_id AS id, c.cha_code AS code, c.cha_libelle AS libelle, FALSE AS clos, c.cha_interne AS interne,
                   c.cha_ville AS ville, t.per_raison_sociale AS client
            FROM chantier c LEFT JOIN personne t ON t.per_id = c.cha_tiers_id
            WHERE (c.cha_statut = 'OUVERT' AND (NOT f_chantier_dotation(c.cha_id) OR f_chantier_entretien_ouvert(c.cha_id))) OR c.cha_interne
            ORDER BY c.cha_interne, c.cha_code
            LIMIT 5000
            """).ToListAsync(ct);

    private sealed record RestaurantSql(long Id, string Nom, bool Provisoire, long? CooId, string? Ligne1, string? Ligne2, string? Ligne3, string? CodePostal,
        string? Ville, decimal? Latitude, decimal? Longitude, string? GeocodeAdresse);

    /// <summary>
    /// Restaurants (lot 10, A29) : tiers actifs de relation RESTAURANT, adresse principale ; les adresses pas encore
    /// géocodées le sont (20 au plus par appel) ; les plus proches du chantier d'abord (distance à vol d'oiseau), puis
    /// les autres par nom.
    /// </summary>
    public override async Task<List<RestaurantPointage>> RestaurantsAsync(PointageDbContext db, int? chantier, string? recherche, CancellationToken ct,
        IReadOnlyCollection<long>? ids = null)
    {
        var l = await db.Database.SqlQueryRaw<RestaurantSql>("""
            SELECT p.per_id AS id, coalesce(nullif(p.per_nom_commercial, ''), p.per_raison_sociale) AS nom, p.per_provisoire AS provisoire,
                   a.coo_id, a.coo_ligne1 AS ligne1, a.coo_ligne2 AS ligne2, a.coo_ligne3 AS ligne3, a.coo_code_postal AS code_postal, a.coo_ville AS ville,
                   a.coo_latitude AS latitude, a.coo_longitude AS longitude, a.coo_geocode_adresse AS geocode_adresse
            FROM personne p
            LEFT JOIN LATERAL (SELECT c.* FROM usage_coordonnee u JOIN coordonnee c ON c.coo_id = u.uco_coo_id
                               WHERE u.uco_per_id = p.per_id AND c.coo_nature = 'ADRESSE' ORDER BY u.uco_principal DESC, u.uco_ordre, c.coo_id LIMIT 1) a ON TRUE
            WHERE p.per_casquettes ? 'RESTAURANT' AND (p.per_actif OR @ids IS NOT NULL)
              AND (@ids IS NULL OR p.per_id = ANY(@ids))
              AND (@r IS NULL OR f_annuaire_normaliser(concat_ws(' ', p.per_raison_sociale, p.per_nom_commercial, a.coo_ville)) LIKE '%' || f_annuaire_normaliser(@r) || '%')
            ORDER BY 2
            LIMIT 500
            """,
            SqlBtp.P("ids", ids?.ToArray(), NpgsqlTypes.NpgsqlDbType.Array | NpgsqlTypes.NpgsqlDbType.Bigint),
            new NpgsqlParameter("r", NpgsqlTypes.NpgsqlDbType.Text) { Value = string.IsNullOrWhiteSpace(recherche) ? DBNull.Value : recherche.Trim() }).ToListAsync(ct);
        var geo = http.HttpContext?.RequestServices.GetService<Geocodage>();
        (decimal Lat, decimal Lon)? centre = chantier is int c && geo is not null ? await geo.ChantierAsync(db, c, ct) : null;
        var positions = new Dictionary<long, PositionGeo>();
        if (centre is not null && geo is not null)
        {
            var aFaire = l.Where(x => x.CooId is not null).Select(x => (x, t: Geographie.TexteAdresse(x.Ligne1, x.Ligne2, x.Ligne3, x.CodePostal, x.Ville)))
                .Where(y => y.t is not null && y.t != y.x.GeocodeAdresse).Select(y => new Geocodage.AdresseAGeocoder(y.x.CooId!.Value, y.t!));
            positions = await geo.CoordonneesAsync(db, aFaire, 20, ct);
        }
        decimal? Distance(RestaurantSql x)
        {
            if (centre is not { } ce) return null;
            var p = x.CooId is long id && positions.TryGetValue(id, out var g) ? (g.Latitude, g.Longitude)
                : x.Latitude is { } la && x.Longitude is { } lo && Geographie.TexteAdresse(x.Ligne1, x.Ligne2, x.Ligne3, x.CodePostal, x.Ville) == x.GeocodeAdresse ? (la, lo) : ((decimal, decimal)?)null;
            return p is { } q ? Geographie.DistanceKm(ce.Lat, ce.Lon, q.Item1, q.Item2) : null;
        }
        return l.Select(x => new RestaurantPointage(x.Id, x.Nom, x.Ville, Distance(x), x.Provisoire, Geographie.TexteAdresse(x.Ligne1, x.Ligne2, x.Ligne3, x.CodePostal, x.Ville)))
            .OrderBy(x => x.DistanceKm is null).ThenBy(x => x.DistanceKm).ThenBy(x => x.Nom, StringComparer.CurrentCultureIgnoreCase).ToList();
    }

    /// <summary>
    /// Restaurant « non trouvé » (A29) : un restaurant du même nom (et de la même ville) est repris ; sinon tiers provisoire
    /// de relation RESTAURANT (à valider ou fusionner par l'annuaire), avec une adresse réduite à la ville si elle est donnée.
    /// </summary>
    public override async Task<RestaurantPointage> CreerRestaurantAsync(PointageDbContext db, string nom, string? ville, Utilisateur auteur, CancellationToken ct)
    {
        var existant = (await RestaurantsAsync(db, null, nom, ct)).FirstOrDefault(x => string.Equals(x.Nom.Trim(), nom, StringComparison.CurrentCultureIgnoreCase)
            && (ville is null || string.Equals(x.Ville?.Trim(), ville, StringComparison.CurrentCultureIgnoreCase)));
        if (existant is not null) return existant;
        var annuaire = (http.HttpContext?.RequestServices ?? throw new InvalidOperationException("Requête HTTP attendue")).GetRequiredService<ServiceAnnuaire>();
        var p = await annuaire.CreerProvisoire(new SaisieProvisoire { RaisonSociale = nom, Casquettes = ["RESTAURANT"], Confirme = true }, auteur, ct);
        if (ville is not null)
        {
            await db.Database.ExecuteSqlRawAsync("""
                WITH c AS (INSERT INTO coordonnee (coo_nature, coo_ville, coo_pays, coo_modifie_par) VALUES ('ADRESSE', @v, 'FR', @u) RETURNING coo_id)
                INSERT INTO usage_coordonnee (uco_coo_id, uco_per_id, uco_usage, uco_principal) SELECT coo_id, @p, 'SITE', TRUE FROM c
                """, [new NpgsqlParameter("v", ville), new NpgsqlParameter("u", auteur.Code), new NpgsqlParameter("p", p.Id)], ct);
        }
        return new RestaurantPointage(p.Id, nom, ville, null, true);
    }

    public override Task<List<TypeMoPointage>> TypesMoAsync(PointageDbContext db, CancellationToken ct) =>
        db.Database.SqlQueryRaw<TypeMoPointage>("""
            SELECT nat_id AS id, nat_code AS code, nat_libelle AS libelle, nat_srv_id AS srv_id
            FROM nature_element WHERE nat_rgn_code = 'MO' ORDER BY nat_code
            """).ToListAsync(ct);

    public override Task<List<ServicePointageDto>> ServicesAsync(PointageDbContext db, CancellationToken ct) =>
        db.Database.SqlQueryRaw<ServicePointageDto>("""
            SELECT s.srv_id AS id, s.srv_code AS code, s.srv_libelle AS libelle, s.srv_parent_id AS parent_id
            FROM service s LEFT JOIN service p ON p.srv_id = s.srv_parent_id
            WHERE s.srv_actif
            ORDER BY coalesce(p.srv_ordre, s.srv_ordre), coalesce(p.srv_code, s.srv_code), s.srv_parent_id NULLS FIRST, s.srv_ordre
            """).ToListAsync(ct);

    public override Task<List<OrdrePointage>> OrdresAsync(PointageDbContext db, IReadOnlyCollection<int> chantiers, CancellationToken ct) =>
        db.Database.SqlQueryRaw<OrdrePointage>($"""
            SELECT d.ent_id AS id, d.ent_chantier_id AS cha_id, d.ent_numero AS numero, d.ent_objet AS objet, t.tyd_libelle AS type, d.ent_srv_id AS srv_id
            FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id JOIN statut_document s ON s.std_id = d.ent_std_id
            WHERE f_module_actif('execution') AND t.tyd_famille = 'E' AND d.ent_is_reference AND d.ent_chantier_id = ANY(@ids)
              AND s.std_code NOT IN ({SqlBtp.HorsVigueur}) AND coalesce(d.ent_exe_etat, '') <> 'TERMINE'
            ORDER BY d.ent_chantier_id, d.ent_numero
            """, new NpgsqlParameter("ids", chantiers.ToArray())).ToListAsync(ct);

    /// <summary>
    /// Droit de saisie des heures d'un salarié selon la portée du nœud « pointage » (module Droits ; sans lui : SERVICE) :
    /// SOI = ses propres heures, EQUIPE = aussi celles des membres des équipes dont il est le chef aujourd'hui,
    /// SERVICE = aussi celles des salariés de son service ou du service fils (responsable) et de ses équipes, TOUT = tous.
    /// </summary>
    public override async Task<bool> PeutSaisirAsync(PointageDbContext db, Utilisateur u, int salarie, CancellationToken ct) =>
        (await SaisissablesAsync(db, u, [salarie], ct)).Contains(salarie);

    public override async Task<HashSet<int>> SaisissablesAsync(PointageDbContext db, Utilisateur u, IReadOnlyCollection<int> salaries, CancellationToken ct)
    {
        var droits = http.HttpContext?.RequestServices.GetService<IDroits>();
        var portee = droits is null ? "SERVICE" : await droits.PorteeAsync(u, "pointage", ActionsDroits.Modifier, ct);
        if (portee is null) return [];
        if (portee == "TOUT") return [.. salaries];
        return (await db.Database.SqlQueryRaw<int>($$"""
              SELECT DISTINCT s.sal_id AS "Value" FROM salarie s
              JOIN individu i ON i.ind_utilisateur = @u
              LEFT JOIN service_membre sm ON sm.sme_ind_id = s.sal_ind_id AND sm.sme_principal
              LEFT JOIN service sv ON sv.srv_id = sm.sme_srv_id
              LEFT JOIN service sp ON sp.srv_id = sv.srv_parent_id
              WHERE s.sal_id = ANY(@ids) AND (s.sal_ind_id = i.ind_id OR (@service AND (sv.srv_responsable_id = i.ind_id OR sp.srv_responsable_id = i.ind_id))
                OR (@equipe AND s.sal_id IN ({{ComptesBtp.SqlEquipiers}})))
            """, new NpgsqlParameter("u", u.Code), new NpgsqlParameter("ids", salaries.ToArray()), new NpgsqlParameter("service", portee == "SERVICE"),
            new NpgsqlParameter("equipe", portee is "EQUIPE" or "SERVICE"), new NpgsqlParameter("jour", DateOnly.FromDateTime(DateTime.Today))).ToListAsync(ct)).ToHashSet();
    }

    /// <summary>
    /// RH : membre d'un service administratif, ou profil qui valide les pointages de tous (nœud « pointage », Valider,
    /// portée TOUT : profil RH livré par db/1.12).
    /// </summary>
    public override async Task<bool> EstRhAsync(PointageDbContext db, Utilisateur u, CancellationToken ct) =>
        (http.HttpContext?.RequestServices.GetService<IDroits>() is { } droits && await droits.PorteeAsync(u, "pointage", ActionsDroits.Valider, ct) == PorteesDroits.Tout)
        || await db.Database.SqlQueryRaw<bool>("""
            SELECT EXISTS (SELECT 1 FROM individu i JOIN service_membre sm ON sm.sme_ind_id = i.ind_id JOIN service s ON s.srv_id = sm.sme_srv_id
                           WHERE i.ind_utilisateur = @u AND s.srv_nature = 'ADMINISTRATIF' AND s.srv_actif) AS "Value"
            """, new NpgsqlParameter("u", u.Code)).FirstAsync(ct);

    public override async Task<HashSet<int>> ChefDeAsync(PointageDbContext db, Utilisateur u, IReadOnlyCollection<int> salaries, CancellationToken ct) =>
        (await db.Database.SqlQueryRaw<int>($"""
            SELECT DISTINCT c.sal_id AS "Value" FROM ({ComptesBtp.SqlChefs}) c WHERE c.sal_id = ANY(@ids) AND c.ind_utilisateur = @u
            """, new NpgsqlParameter("u", u.Code), new NpgsqlParameter("ids", salaries.ToArray())).ToListAsync(ct)).ToHashSet();

    /// <summary>
    /// Taux de valorisation : coût horaire chargé de la fiche (SALARIE) ; à défaut, salaire mensuel / heures du mois
    /// × 1,42 (charges patronales indicatives, SALAIRE) ; intérimaire : taux de la mission couvrant la période (INTERIM).
    /// </summary>
    public override async Task<Dictionary<int, (decimal Taux, string Source)>> TauxAsync(PointageDbContext db, IReadOnlyCollection<int> salaries, DateOnly du, DateOnly au, CancellationToken ct) =>
        (await db.Database.SqlQueryRaw<TauxSalarie>("""
            SELECT s.sal_id AS id,
                   CASE WHEN s.sal_statut = 'INTERIM' THEN (SELECT m.mis_taux_horaire FROM mission_interim m WHERE m.mis_sal_id = s.sal_id AND m.mis_debut <= @au AND m.mis_fin >= @du
                                                            ORDER BY m.mis_debut DESC LIMIT 1)
                        ELSE coalesce(s.sal_cout_horaire, round(s.sal_salaire / nullif(s.sal_heures_mois, 0) * 1.42, 4)) END AS taux,
                   CASE WHEN s.sal_statut = 'INTERIM' THEN 'INTERIM' WHEN s.sal_cout_horaire IS NOT NULL THEN 'SALARIE' ELSE 'SALAIRE' END AS source
            FROM salarie s WHERE s.sal_id = ANY(@ids)
            """, new NpgsqlParameter("ids", salaries.ToArray()), new NpgsqlParameter("du", du), new NpgsqlParameter("au", au)).ToListAsync(ct))
        .Where(t => t.Taux is not null).ToDictionary(t => t.Id, t => (t.Taux!.Value, t.Source));

    private sealed record TauxSalarie(int Id, decimal? Taux, string Source);

    /// <summary>Fonctions = postes des salariés actifs (filtre des bornes).</summary>
    public override Task<List<string>> FonctionsAsync(PointageDbContext db, CancellationToken ct) =>
        db.Database.SqlQueryRaw<string>(
            "SELECT DISTINCT sal_poste AS \"Value\" FROM salarie WHERE sal_actif AND coalesce(sal_poste, '') <> '' ORDER BY 1").ToListAsync(ct);

    public override Task<List<MotifPointage>> MotifsAsync(PointageDbContext db, string domaine, CancellationToken ct) =>
        db.Database.SqlQueryRaw<MotifPointage>("SELECT mot_code AS code, mot_libelle AS libelle FROM motif WHERE mot_domaine = @d AND mot_actif ORDER BY mot_ordre, mot_libelle",
            new NpgsqlParameter("d", domaine)).ToListAsync(ct);

    public override Task<List<EquipePointage>> EquipesAsync(PointageDbContext db, int? service, DateOnly date, CancellationToken ct) =>
        db.Database.SqlQueryRaw<EquipePointage>("""
            SELECT e.equ_id AS id, e.equ_libelle AS libelle,
                   ARRAY(SELECT m.ressource::int FROM f_membres_equipe(e.equ_id, @d) m WHERE m.type IN ('SALARIE', 'INTERIM')
                         ORDER BY m.chef DESC, m.niveau, m.ressource::int) AS membres
            FROM equipe e
            LEFT JOIN service sv ON sv.srv_id = e.equ_srv_id
            WHERE e.equ_active AND (@s IS NULL OR e.equ_srv_id = @s OR sv.srv_parent_id = @s)
            ORDER BY e.equ_libelle
            """, new NpgsqlParameter("d", date), SqlBtp.P("s", service, NpgsqlTypes.NpgsqlDbType.Integer)).ToListAsync(ct);

    public override Task<OrdrePointage?> OrdreParNumeroAsync(PointageDbContext db, string numero, CancellationToken ct) =>
        db.Database.SqlQueryRaw<OrdrePointage>("""
            SELECT d.ent_id AS id, d.ent_chantier_id AS cha_id, d.ent_numero AS numero, d.ent_objet AS objet, t.tyd_libelle AS type, d.ent_srv_id AS srv_id
            FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id
            WHERE f_module_actif('execution') AND t.tyd_famille = 'E' AND d.ent_is_reference AND d.ent_chantier_id IS NOT NULL AND upper(d.ent_numero) = upper(@n)
            LIMIT 1
            """, new NpgsqlParameter("n", numero)).FirstOrDefaultAsync(ct)!;

    /// <summary>Chantiers des tâches du planning du jour où le salarié est affecté (module Planning actif) : journée pré-remplie.</summary>
    public override async Task<List<int>> ChantiersDuJourAsync(PointageDbContext db, int salarie, DateOnly date, CancellationToken ct) =>
        await db.Database.SqlQueryRaw<int>($"""
            SELECT j.cha_id AS "Value" FROM ({LiaisonsBtp.SqlChantiersDuJourDate}) j
            """, new NpgsqlParameter("s", salarie.ToString()), new NpgsqlParameter("d", date)).ToListAsync(ct);

    private sealed record MotifService(int? SrvId, string Libelle);

    /// <summary>
    /// Non-conformité signalée à la borne : tâche du CRM au service du motif (sinon au service du salarié), rattachée au
    /// chantier et à l'ordre ; sans effet si le CRM est inactif ; une erreur n'annule pas le pointage.
    /// </summary>
    public override async Task ApresNonConformiteAsync(PointageDbContext db, IServiceProvider services, Utilisateur auteur, SalariePointage salarie, int chantier, long? ordre,
        string motif, CancellationToken ct)
    {
        if (!await services.GetRequiredService<ModulesSociete>().EstActifAsync(ModulesFacultatifs.Crm, ct)) return;
        var m = await db.Database.SqlQueryRaw<MotifService>("SELECT mot_srv_id AS srv_id, mot_libelle AS libelle FROM motif WHERE mot_domaine = 'NON_CONFORMITE' AND mot_libelle = @l LIMIT 1",
            new NpgsqlParameter("l", motif)).FirstOrDefaultAsync(ct);
        if ((m?.SrvId ?? salarie.SrvId) is not int service) return;
        var liens = new List<LienSaisi> { new(TypesFiche.Chantier, chantier.ToString(), true) };
        if (ordre is long o)
        {
            var groupe = await db.Database.SqlQueryRaw<long>("SELECT ent_groupe_id AS \"Value\" FROM document WHERE ent_id = @o", new NpgsqlParameter("o", o)).FirstOrDefaultAsync(ct);
            if (groupe != 0) liens.Add(new LienSaisi("document", groupe.ToString()));
        }
        try
        {
            await services.GetRequiredService<ServiceCrm>().Enregistrer(null, new NoteSaisie(NatureNote.Tache, EtatNote.AFaire, null, service,
                $"Non-conformité signalée par {salarie.Prenom} {salarie.Nom} : {motif}", null, null, DateTimeOffset.UtcNow.AddDays(1), null, false, false, false, liens, null), auteur, ct);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            services.GetRequiredService<ILoggerFactory>().CreateLogger("Pointage").LogWarning(e, "Tâche du CRM non créée pour la non-conformité de {Salarie}", salarie.Id);
        }
    }

    /// <summary>Tâche du CRM au premier service administratif (RH), rattachée au salarié ; sans effet si le CRM est inactif.</summary>
    public override async Task ApresCorrectionAsync(PointageDbContext db, IServiceProvider services, Utilisateur u, SalariePointage salarie, CorrectionEntite c, CancellationToken ct)
    {
        if (!await services.GetRequiredService<ModulesSociete>().EstActifAsync(ModulesFacultatifs.Crm, ct)) return;
        var srv = await db.Database.SqlQueryRaw<int?>(
            "SELECT srv_id AS \"Value\" FROM service WHERE srv_nature = 'ADMINISTRATIF' AND srv_actif ORDER BY srv_parent_id NULLS FIRST, srv_ordre LIMIT 1").FirstOrDefaultAsync(ct);
        if (srv is not int service) return;
        try
        {
            await services.GetRequiredService<ServiceCrm>().Enregistrer(null, new NoteSaisie(NatureNote.Tache, EtatNote.AFaire, null, service,
                $"Pointages de {salarie.Nom} {salarie.Prenom} : correction demandée (semaine du {c.PcoLundi:dd/MM/yyyy})",
                c.PcoMotif is null ? null : $"<p>{System.Net.WebUtility.HtmlEncode(c.PcoMotif)}</p>",
                null, DateTimeOffset.UtcNow.AddDays(2), null, false, false, false, [new LienSaisi(TypesFiche.Salarie, salarie.Id.ToString(), true)], null), u, ct);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            services.GetRequiredService<ILoggerFactory>().CreateLogger("Pointage").LogWarning(e, "Tâche du CRM non créée pour la correction {Correction}", c.PcoId);
        }
    }
}
