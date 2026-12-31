using System.Text.Json;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;
using LogiBTP.Socle.Donnees;

namespace LogiBTP.Api.Btp;

/// <summary>Éléments de la structure dont on veut les documents (graphe des fiches projet, affaire, chantier, marché).</summary>
public sealed record PerimetreStructure(List<int>? Projets, List<int>? Affaires, List<int>? Chantiers, List<int>? Marches);

/// <summary>
/// Document à créer depuis un marché : code du type (V_RECEPTION…) ; mois facturé (marchés à facturer, lot E) : la pièce
/// est datée d'aujourd'hui pour le mois en cours, du dernier jour du mois pour un mois passé.
/// </summary>
public sealed record DocumentMarche(string Type, DateOnly? Mois = null);

/// <summary>Rattachement d'un document à la structure des affaires (champs facultatifs).</summary>
public sealed record RattachementDocument(int? EntProjetId, int? EntAffaireId, int? EntChantierId, int? EntMarcheId);

/// <summary>Règles d'achat d'un tiers lues dans sa fiche.</summary>
internal sealed record ReglesTiersSql(bool TvaIntracom, bool StAutoliquidation, bool SousTraitant);

/// <summary>Accusé de réception d'une commande (lot 9, A24e) : numéro, date, livraison confirmée.</summary>
public sealed record ArcDocument(string? EntArcNumero, DateOnly? EntArcDate, DateOnly? EntArcLivraison);

/// <summary>Date de livraison propre d'une ligne de commande validée (lot 7 des corrections de novembre).</summary>
public sealed record LivraisonLigne(DateOnly? LigDateLivraison);

/// <summary>
/// Structure des affaires (db/160_structure.sql) : référentiels pour les listes de choix (projets, affaires, chantiers,
/// marchés, commandes clients) et rattachement d'un document, même validé (classement, pas modification du contenu).
/// La hiérarchie est complétée : un marché donne son chantier, un chantier son affaire et son projet. Les fiches (création,
/// modification) passent par le module Fiche.
/// </summary>
public static class Structure
{
    private const string Referentiels = """
        SELECT json_build_object(
          'affaires', (SELECT coalesce(json_agg(json_build_object('id', aff_id, 'code', aff_code, 'libelle', aff_libelle, 'nature', aff_nature,
                         'statut', aff_statut, 'tiers_id', aff_tiers_id) ORDER BY aff_code), '[]') FROM affaire),
          'projets', (SELECT coalesce(json_agg(json_build_object('id', prj_id, 'code', prj_code, 'libelle', prj_libelle, 'statut', prj_statut,
                         'tiers_id', prj_tiers_id, 'adresse', prj_adresse, 'code_postal', prj_code_postal, 'ville', prj_ville, 'zone', prj_zone, 'montant_estime', prj_montant_estime) ORDER BY prj_code), '[]') FROM projet),
          'chantiers', (SELECT coalesce(json_agg(json_build_object('id', cha_id, 'code', cha_code, 'libelle', cha_libelle, 'statut', cha_statut,
                         'aff_id', cha_aff_id, 'prj_id', cha_prj_id, 'tiers_id', cha_tiers_id, 'tiers_nom', (SELECT per_raison_sociale FROM personne WHERE per_id = cha_tiers_id), 'ville', cha_ville,
                         'stock_tenu', cha_depot OR cha_stock_tenu) ORDER BY cha_code), '[]') FROM chantier),
          'marches', (SELECT coalesce(json_agg(json_build_object('id', mar_id, 'code', mar_code, 'libelle', mar_libelle, 'statut', mar_statut,
                         'cha_id', mar_cha_id, 'ent_id', mar_ent_id, 'tiers_id', mar_tiers_id, 'montant_ht', mar_montant_ht, 'sens', mar_sens,
                         'nature', mar_nature, 'marche_vente_id', mar_marche_vente_id, 'garantie', mar_garantie) ORDER BY mar_code), '[]') FROM marche),
          'commandes', (SELECT coalesce(json_agg(json_build_object('id', d.ent_id, 'numero', d.ent_numero, 'objet', d.ent_objet,
                         'total_ht', d.ent_total_ht, 'tiers_id', d.ent_tiers_id) ORDER BY d.ent_id DESC), '[]')
                        FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id WHERE t.tyd_code IN ('V_COMMANDE', 'T_COMMANDE')),
          'marche_documents', (SELECT coalesce(json_agg(json_build_object('mar_id', x.mdo_mar_id, 'ent_id', x.mdo_ent_id, 'role', x.mdo_role,
                         'rang', x.mdo_rang, 'date', x.mdo_date, 'numero', d.ent_numero, 'objet', d.ent_objet, 'total_ht', d.ent_total_ht)
                         ORDER BY x.mdo_mar_id, x.mdo_rang), '[]')
                        FROM marche_document x JOIN document d ON d.ent_id = x.mdo_ent_id),
          'fonctions', (SELECT coalesce(json_agg(json_build_object('code', fin_code, 'libelle', fin_libelle, 'portee', fin_portee, 'unique', fin_unique,
                         'paiement_direct', fin_paiement_direct, 'actif', fin_actif) ORDER BY fin_ordre, fin_code), '[]') FROM fonction_intervenant))
        """;

    /// <summary>Types de documents qui reçoivent un accusé de réception (↔ TYPES_ARC de client/src/app/panneaux-btp.js).</summary>
    public static readonly HashSet<string> TypesArc = [.. TypesDocument.Arc];

    /// <summary>
    /// Date de livraison d'une ligne : acceptée seulement sur une commande fournisseur ou de sous-traitance validée (hors verrou,
    /// comme l'ARC) ; seule cette date change.
    /// </summary>
    public static void ControlerLivraisonLigne(string codeType, bool verrouille)
    {
        if (!TypesArc.Contains(codeType)) throw ExceptionMetier.Invalide("LIVRAISON_TYPE", "La date de livraison d'une ligne validée ne concerne que les commandes fournisseur et de sous-traitance");
        if (!verrouille) throw ExceptionMetier.Invalide("LIVRAISON_NON_VALIDEE", "Commande non validée : la date de livraison se saisit dans le document");
    }

    /// <summary>Motif de l'historique d'un changement d'ARC (numéro, date, livraison : avant -> après) ; null si rien ne change.</summary>
    public static string? MotifArc(string? numeroAvant, DateOnly? dateAvant, DateOnly? livraisonAvant, string? numero, DateOnly? date, DateOnly? livraison)
    {
        if (numeroAvant == numero && dateAvant == date && livraisonAvant == livraison) return null;
        static string F(DateOnly? d) => d?.ToString("yyyy-MM-dd") ?? "";
        return $"ARC numéro {numeroAvant} -> {numero} ; date {F(dateAvant)} -> {F(date)} ; livraison {F(livraisonAvant)} -> {F(livraison)}";
    }

    public static IEndpointRouteBuilder MapStructure(this IEndpointRouteBuilder api)
    {
        var g = api.MapGroup("/structure");
        // Facture fournisseur ou de sous-traitance contestée (db/1.32).
        LitigeFactureBtp.Mapper(g);
        g.MapGet("/referentiels", async (LogiBtpContext db, CancellationToken ct) =>
        {
            var json = await db.Database.SqlQueryRaw<string>(Referentiels + " AS \"Value\"").FirstAsync(ct);
            return Results.Content(json, "application/json");
        });
        g.MapPut("/documents/{id:long}/rattachement", async (long id, RattachementDocument r, LogiBtpContext db, CancellationToken ct) =>
        {
            var doc = await db.Documents.FirstOrDefaultAsync(d => d.EntId == id, ct) ?? throw ExceptionMetier.Introuvable($"Document {id}");
            var chantier = r.EntChantierId;
            var affaire = r.EntAffaireId;
            var projet = r.EntProjetId;
            if (r.EntMarcheId is int m)
            {
                chantier = await db.Database.SqlQuery<int>($"SELECT mar_cha_id AS \"Value\" FROM marche WHERE mar_id = {m}").FirstOrDefaultAsync(ct);
                if (chantier == 0) throw ExceptionMetier.Introuvable($"Marché {m}");
            }
            if (chantier is int c)
            {
                var aff = await db.Database.SqlQuery<int?>($"SELECT cha_aff_id AS \"Value\" FROM chantier WHERE cha_id = {c}").ToListAsync(ct);
                if (aff.Count == 0) throw ExceptionMetier.Introuvable($"Chantier {c}");
                affaire = aff[0] ?? affaire;
                projet = (await db.Database.SqlQuery<int?>($"SELECT cha_prj_id AS \"Value\" FROM chantier WHERE cha_id = {c}").ToListAsync(ct))[0] ?? projet;
            }
            doc.EntProjetId = projet;
            doc.EntAffaireId = affaire;
            doc.EntChantierId = chantier;
            doc.EntMarcheId = r.EntMarcheId;
            await db.SaveChangesAsync(ct);
            // Commande validée rattachée (ou détachée) après coup : base ou avenant du marché, montants recalculés.
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT f_marche_commande({id})", ct);
            return Results.Ok(new { ent_projet_id = doc.EntProjetId, ent_affaire_id = doc.EntAffaireId, ent_chantier_id = doc.EntChantierId, ent_marche_id = doc.EntMarcheId });
        });
        // Accusé de réception d'une commande fournisseur ou de sous-traitance (db/238), saisi même validée : la livraison
        // confirmée devient la date par défaut des lignes sans date propre (projection du stock).
        g.MapPut("/documents/{id:long}/arc", async (long id, ArcDocument a, HttpContext http, LogiBtpContext db, CancellationToken ct) =>
        {
            var doc = await db.Documents.FirstOrDefaultAsync(d => d.EntId == id, ct) ?? throw ExceptionMetier.Introuvable($"Document {id}");
            var code = await db.TypesDocument.AsNoTracking().Where(t => t.TydId == doc.EntTydId).Select(t => t.TydCode).FirstAsync(ct);
            if (!TypesArc.Contains(code)) throw ExceptionMetier.Invalide("ARC_TYPE", "L'accusé de réception ne concerne que les commandes fournisseur et de sous-traitance");
            var numero = string.IsNullOrWhiteSpace(a.EntArcNumero) ? null : a.EntArcNumero.Trim();
            if (numero?.Length > 50) throw ExceptionMetier.Invalide("ARC_NUMERO", "Numéro d'accusé de réception : 50 caractères au plus");
            var motif = MotifArc(doc.EntArcNumero, doc.EntArcDate, doc.EntArcLivraison, numero, a.EntArcDate, a.EntArcLivraison);
            if (motif is not null)
                db.Historiques.Add(new DocumentHistorique
                {
                    HisEntId = id,
                    HisVersion = doc.EntVersion,
                    HisAction = "MODIFICATION",
                    HisDate = DateTimeOffset.UtcNow,
                    HisUtilisateur = Utilisateur.Depuis(http).Code,
                    HisMotif = motif,
                    HisInstantane = JsonDocument.Parse(JsonSerializer.Serialize(new
                    {
                        ancien = new { numero = doc.EntArcNumero, date = doc.EntArcDate, livraison = doc.EntArcLivraison },
                        nouveau = new { numero, date = a.EntArcDate, livraison = a.EntArcLivraison },
                    })),
                });
            doc.EntArcNumero = numero;
            doc.EntArcDate = a.EntArcDate;
            doc.EntArcLivraison = a.EntArcLivraison;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { ent_arc_numero = doc.EntArcNumero, ent_arc_date = doc.EntArcDate, ent_arc_livraison = doc.EntArcLivraison });
        });
        // Date de livraison d'une ligne de commande validée : même chemin que l'ARC, hors verrou (seule la colonne change),
        // tracée dans l'historique ; f_date_livraison_ligne la reprend pour les prévisions d'approvisionnement.
        g.MapPut("/documents/{id:long}/lignes/{ligId:long}/livraison", async (long id, long ligId, LivraisonLigne l, HttpContext http, LogiBtpContext db, CancellationToken ct) =>
        {
            var doc = await db.Documents.FirstOrDefaultAsync(d => d.EntId == id, ct) ?? throw ExceptionMetier.Introuvable($"Document {id}");
            var code = await db.TypesDocument.AsNoTracking().Where(t => t.TydId == doc.EntTydId).Select(t => t.TydCode).FirstAsync(ct);
            ControlerLivraisonLigne(code, doc.EntVerrouille);
            var ligne = await db.Lignes.FirstOrDefaultAsync(x => x.LigId == ligId && x.LigEntId == id, ct) ?? throw ExceptionMetier.Introuvable($"Ligne {ligId}");
            var ancienne = ligne.LigDateLivraison;
            if (ancienne == l.LigDateLivraison) return Results.Ok(new { lig_id = ligId, lig_date_livraison = ancienne });
            ligne.LigDateLivraison = l.LigDateLivraison;
            db.Historiques.Add(new DocumentHistorique
            {
                HisEntId = id,
                HisVersion = doc.EntVersion,
                HisAction = "MODIFICATION",
                HisDate = DateTimeOffset.UtcNow,
                HisUtilisateur = Utilisateur.Depuis(http).Code,
                HisMotif = $"LIVRAISON_LIGNE {ligId} : {ancienne:yyyy-MM-dd} -> {l.LigDateLivraison:yyyy-MM-dd}",
                HisInstantane = JsonDocument.Parse(JsonSerializer.Serialize(new { lig_id = ligId, ancienne, nouvelle = l.LigDateLivraison })),
            });
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { lig_id = ligId, lig_date_livraison = ligne.LigDateLivraison });
        });
        // Document créé depuis un marché (BL…) : toutes les commandes validées du marché, dans l'ordre (base puis avenants),
        // une section et un bloc de pied par commande (CONCEPTION-ACHATS-MARCHES.md, Q18, Q23).
        g.MapPost("/marches/{id:int}/documents", async (int id, DocumentMarche d, HttpContext http, LogiBtpContext db,
            TransformationService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> transformations,
            DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents, CancellationToken ct) =>
        {
            var tyd = await db.TypesDocument.AsNoTracking().Where(t => t.TydCode == d.Type).Select(t => (int?)t.TydId).FirstOrDefaultAsync(ct)
                ?? throw ExceptionMetier.Introuvable($"Type {d.Type}");
            var commandes = await db.Database.SqlQuery<long>($"""
                SELECT x.mdo_ent_id AS "Value" FROM marche_document x JOIN document c ON c.ent_id = x.mdo_ent_id
                WHERE x.mdo_mar_id = {id} AND c.ent_verrouille ORDER BY x.mdo_rang
                """).ToListAsync(ct);
            if (commandes.Count == 0) throw ExceptionMetier.Invalide("MARCHE_SANS_COMMANDE", "Le marché n'a pas de commande validée");
            var date = d.Mois is { } mois ? MarchesAFacturer.DatePiece(mois, DateOnly.FromDateTime(DateTime.Today)) : (DateOnly?)null;
            var cree = await transformations.TransformerPlusieurs(new DemandeTransformationMultiple { CibleTydId = tyd, Sources = commandes }, Utilisateur.Depuis(http), ct);
            if (date is { } jour)
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE document SET ent_date = {jour} WHERE ent_id = {cree.Document.EntId}", ct);
                cree.Document.EntDate = jour;
            }
            // Avancement : l'option du marché permet (ou non) de dépasser son montant (Q27).
            var entId = cree.Document.EntId;
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE document SET ent_avt_depassement = (SELECT mar_depassement_autorise FROM marche WHERE mar_id = {id}) WHERE ent_id = {entId} AND ent_avt_presentation IS NOT NULL", ct);
            cree.Document.EntAvtDepassement = await db.Database.SqlQuery<bool>($"SELECT ent_avt_depassement AS \"Value\" FROM document WHERE ent_id = {entId}").FirstAsync(ct);
            var type = await db.TypesDocument.AsNoTracking().FirstAsync(t => t.TydId == tyd, ct);
            // Facture d'avancement : numéro suivant dès la création (Q29). Situation (S, D) : numéro donné à la validation
            // seulement, deux brouillons ne prennent plus le même numéro (campagne T1223a, lot 6).
            if (!TypesAvancement.EstSituation(type.TydAvancement))
            {
                await SpecialisationBtp.NumeroterAvancement(db, entId, ct);
                cree.Document.EntRangAvancement = await db.Database.SqlQuery<int?>($"SELECT ent_rang_avancement AS \"Value\" FROM document WHERE ent_id = {entId}").FirstAsync(ct);
            }
            // Facture : retenue de garantie et postes TTC du marché posés dans le pied global (Q5, 11.4), visibles dès la saisie.
            var complet = await documents.Charger(entId, ct);
            var postes = await PostesMarche.Portee(db, type, complet.Document, ct) is string portee && await PostesMarche.Appliquer(db, complet, portee, ct);
            // Révision des prix du marché (lot G1) : poste de la période et régularisation, visibles dès la saisie.
            if (await RevisionPrix.Appliquer(db, complet, type, ct) | postes)
            {
                return (await documents.Enregistrer(entId, complet, Utilisateur.Depuis(http), ct)).Document ?? cree;
            }
            return cree;
        });
        // Avenant du marché (T1223d) : commande client en brouillon, même client, à valider pour s'inscrire au marché.
        g.MapPost("/marches/{id:int}/avenants", (int id, HttpContext http, LogiBtpContext db,
            DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents, CancellationToken ct) =>
            AvenantsMarche.CreerAsync(db, documents, id, Utilisateur.Depuis(http), ct));
        // Marchés à facturer d'un mois (13.9, lot E) et « pas d'avancement » d'un marché pour un mois.
        g.MapGet("/marches/a-facturer", (DateOnly mois, LogiBtpContext db, CancellationToken ct) => MarchesAFacturer.ListeAsync(db, mois, ct));
        g.MapPut("/marches/{id:int}/sans-avancement", (int id, SansAvancement s, HttpContext http, LogiBtpContext db, CancellationToken ct) =>
            MarchesAFacturer.EnregistrerSansAvancementAsync(db, id, s, Utilisateur.Depuis(http), ct));
        // Adresse des travaux ou de livraison : chantier, dépôts de notre société, comptoirs du fournisseur (lot F).
        g.MapGet("/adresses-livraison", async (int? chantier, long? fournisseur, LogiBtpContext db, CancellationToken ct) =>
            await AdressesDocument.Proposees(db, chantier, fournisseur, ct));
        // Coordonnées figées d'un document : instantané d'une personne et de son contact (bouton ⟳ de l'entête).
        g.MapGet("/contact", async (long per_id, long? ind_id, LogiBtpContext db, CancellationToken ct) =>
            await ContactsDocument.Instantane(db, per_id, ind_id, ct) is { } c ? Results.Ok(c) : Results.NotFound());
        // Postes de pied du marché (Q5 à Q9, 11.3) : lecture ; écriture (droit MODIFIER de la fiche marché vérifié par la fiche).
        // Acomptes (Q10 à Q13) : mode de la société (écriture : administrateur, tant qu'aucun acompte n'existe), acomptes du
        // marché, nouvelle demande, émission de la facture ou du reçu.
        g.MapGet("/acomptes/mode", (LogiBtpContext db, CancellationToken ct) => Acomptes.Mode(db, ct));
        g.MapPut("/acomptes/mode", (ModeAcomptes m, HttpContext http, LogiBtpContext db, CancellationToken ct) => Acomptes.EnregistrerMode(db, m, Utilisateur.Depuis(http), ct));
        g.MapGet("/marches/{id:int}/acomptes", (int id, LogiBtpContext db, CancellationToken ct) => Acomptes.Lire(db, id, ct));
        g.MapGet("/marches/{id:int}/acompte-prevu", async (int id, LogiBtpContext db, CancellationToken ct) => new { prevu = await Acomptes.PrevuMarche(db, id, ct) });
        g.MapPost("/marches/{id:int}/acomptes", async (int id, DemandeAcompte d, HttpContext http, LogiBtpContext db,
            DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents, CancellationToken ct) =>
            // Création et enregistrement de la demande ont chacun leur transaction (pas de transaction englobante).
            await Acomptes.Creer(db, documents, id, d, Utilisateur.Depuis(http), ct));
        g.MapPost("/acomptes/{id:int}/emettre", async (int id, HttpContext http, LogiBtpContext db, DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents,
            TransformationService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> transformations, CancellationToken ct) =>
            await Acomptes.Emettre(db, documents, transformations, id, Utilisateur.Depuis(http), ct));
        // Aperçu des déductions d'acompte d'une facture d'avancement (onglet Règlements) : avant validation, celles que la
        // validation posera ; validée, celles qui sont écrites.
        g.MapGet("/documents/{id:long}/acomptes", (long id, LogiBtpContext db, DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents, CancellationToken ct) =>
            Acomptes.ApercuAsync(db, documents, id, ct));
        // Révision des prix (CONCEPTION-REVISION-PRIX.md, lot G1) : paramètres et périodes du marché, facture simple de
        // régularisation ; catalogue des index, valeurs (saisie, import CSV avec simulation) et modèles de formules
        // (écritures du catalogue et des modèles : administrateur).
        g.MapGet("/marches/{id:int}/revision", (int id, LogiBtpContext db, CancellationToken ct) => RevisionPrix.LireAsync(db, id, ct));
        g.MapPut("/marches/{id:int}/revision", (int id, RevisionMarche r, HttpContext http, LogiBtpContext db, CancellationToken ct) =>
            RevisionPrix.EnregistrerAsync(db, id, r, Utilisateur.Depuis(http), ct));
        g.MapPost("/marches/{id:int}/revision/facture", async (int id, HttpContext http, LogiBtpContext db,
            DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents, CancellationToken ct) =>
            await RevisionPrix.CreerFactureAsync(db, documents, id, Utilisateur.Depuis(http), ct));
        g.MapGet("/revision/index", (LogiBtpContext db, CancellationToken ct) => RevisionPrix.IndexAsync(db, ct));
        g.MapPut("/revision/index", (List<IndexPrix> index, HttpContext http, LogiBtpContext db, CancellationToken ct) =>
            RevisionPrix.EnregistrerIndexAsync(db, index, Utilisateur.Depuis(http), ct));
        g.MapGet("/revision/valeurs", (string? du, string? au, LogiBtpContext db, CancellationToken ct) => RevisionPrix.ValeursAsync(db, du, au, ct));
        g.MapPut("/revision/valeurs", (ValeursIndex v, HttpContext http, LogiBtpContext db, CancellationToken ct) =>
            RevisionPrix.EnregistrerValeursAsync(db, v, Utilisateur.Depuis(http), ct));
        g.MapGet("/revision/formules", (LogiBtpContext db, CancellationToken ct) => RevisionPrix.FormulesAsync(db, ct));
        g.MapPut("/revision/formules", (List<FormuleModele> f, HttpContext http, LogiBtpContext db, CancellationToken ct) =>
            RevisionPrix.EnregistrerFormulesAsync(db, f, Utilisateur.Depuis(http), ct));
        g.MapGet("/marches/{id:int}/postes", (int id, LogiBtpContext db, CancellationToken ct) => PostesMarche.Lire(db, id, ct));
        g.MapPut("/marches/{id:int}/postes", (int id, List<PosteMarche> postes, LogiBtpContext db, CancellationToken ct) => PostesMarche.Enregistrer(db, id, postes, ct));
        // Onglet Gestion de la fiche marché (CONCEPTION-MARCHES-REGLEMENTS.md, Q1 à Q3) : commandes (marché, TS) avec prévu,
        // situé (dernière situation de référence), facturé (factures et avoirs d'avancement non annulés) et reste ;
        // situations (références), pièces d'avancement (annulées comprises, marquées), factures des sous-traitants en paiement
        // direct (facture du marché liée), totaux.
        g.MapGet("/marches/{id:int}/gestion", async (int id, LogiBtpContext db, CancellationToken ct) =>
            Results.Content(await db.Database.SqlQueryRaw<string>(SqlGestionMarche, new NpgsqlParameter("id", id)).FirstAsync(ct), "application/json"));
        // Commandes du marché validées pas encore reprises dans un document (avenant à charger dans un brouillon, Q18).
        g.MapGet("/documents/{id:long}/commandes-marche", async (long id, LogiBtpContext db, CancellationToken ct) =>
            await db.Database.SqlQuery<long>($"""
                SELECT x.mdo_ent_id AS "Value" FROM document d
                JOIN marche_document x ON x.mdo_mar_id = d.ent_marche_id
                JOIN document c ON c.ent_id = x.mdo_ent_id
                WHERE d.ent_id = {id} AND c.ent_verrouille
                  AND NOT EXISTS (SELECT 1 FROM document_lien l WHERE l.lie_source_ent_id = x.mdo_ent_id AND l.lie_cible_ent_id = d.ent_id)
                ORDER BY x.mdo_rang
                """).ToListAsync(ct));
        // Tiers d'une pièce d'achat ou de sous-traitance : TVA autoliquidée et pièces en défaut du sous-traitant, dès le choix
        // du tiers et sans droit sur la comptabilité (B1226B, M30 et M31).
        g.MapGet("/tiers-achat/{id:long}/regles", async (long id, LogiBtpContext db, HttpContext http, CancellationToken ct) =>
        {
            var r = await db.Database.SqlQuery<ReglesTiersSql>($"""
                SELECT coalesce(per_fou_tva_intracom, FALSE) AS tva_intracom, coalesce(per_st_autoliquidation, FALSE) AS st_autoliquidation,
                       per_casquettes ? 'SOUS_TRAITANT' AS sous_traitant
                FROM personne WHERE per_id = {id}
                """).FirstOrDefaultAsync(ct) ?? throw ExceptionMetier.Introuvable($"Tiers {id}");
            var pieces = r.SousTraitant ? await SpecialisationSousTraitanceBtp.PiecesEnDefautAsync(http.RequestServices, id, ct) : [];
            return new { r.TvaIntracom, r.StAutoliquidation, pieces };
        });
        // Bloc de déduction d'un document d'avancement (13.7) : numéro de situation, documents précédents du marché (figés
        // à la validation d'une facture, sinon lus), à déduire du cumul ; montants des travaux, avant déduction HT des acomptes
        // (B1226B-M44 : deux « déjà facturé » différents sur la même situation).
        g.MapGet("/documents/{id:long}/avancement", async (long id, LogiBtpContext db, CancellationToken ct) =>
        {
            var json = await db.Database.SqlQuery<string>($"""
                SELECT json_build_object(
                  'rang', d.ent_rang_avancement,
                  'precedents', CASE WHEN EXISTS (SELECT 1 FROM document_deduction WHERE ded_ent_id = d.ent_id)
                    THEN (SELECT json_agg(json_build_object('ent_id', x.ent_id, 'numero', x.ent_numero, 'type', t.tyd_libelle, 'rang', k.ded_rang,
                            'date', x.ent_date, 'total_ht', b.ht, 'total_ttc', b.ttc) ORDER BY k.ded_rang NULLS FIRST, x.ent_id)
                          FROM document_deduction k JOIN document x ON x.ent_id = k.ded_deduit_ent_id JOIN type_document t ON t.tyd_id = x.ent_tyd_id
                          CROSS JOIN LATERAL f_document_avant_acompte(x.ent_id) b
                          WHERE k.ded_ent_id = d.ent_id)
                    ELSE (SELECT coalesce(json_agg(json_build_object('ent_id', x.ent_id, 'numero', x.ent_numero, 'type', tx.tyd_libelle, 'rang', x.ent_rang_avancement,
                            'date', x.ent_date, 'total_ht', b.ht, 'total_ttc', b.ttc) ORDER BY x.ent_rang_avancement NULLS FIRST, x.ent_id), '[]')
                          FROM document x JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id CROSS JOIN LATERAL f_document_avant_acompte(x.ent_id) b
                          WHERE x.ent_marche_id = d.ent_marche_id AND x.ent_id <> d.ent_id AND f_document_valable(x.ent_id, FALSE)
                            AND (x.ent_avt_presentation = 'P' OR tx.tyd_avancement = 'R')
                            AND (x.ent_rang_avancement IS NULL OR d.ent_rang_avancement IS NULL OR x.ent_rang_avancement < d.ent_rang_avancement))
                  END,
                  -- Situation : retenue de garantie du marché (appliquée à la facture) et autres situations du même type
                  -- encore en brouillon (la saisie part de la dernière validée ; campagne T1223a, lot 6). Facture
                  -- d'avancement, client ou sous-traitant : celles créées avant elle, pas encore déduites (deux brouillons portent le même numéro) (T1223d, S9-5).
                  'retenue_pct', (SELECT m.mar_retenue_pct FROM marche m WHERE m.mar_id = d.ent_marche_id),
                  -- Acomptes émis du marché encore à déduire : annoncés sur la situation, déduits sur la facture (B1226B).
                  'acompte_reste', (SELECT coalesce(sum(a.mac_montant - coalesce((SELECT sum(k.acd_montant) FROM acompte_deduction k JOIN document f ON f.ent_id = k.acd_ent_id
                        JOIN statut_document s ON s.std_id = f.ent_std_id WHERE k.acd_mac_id = a.mac_id AND s.std_code <> {StatutsDocument.Annule}), 0)), 0)
                      FROM marche_acompte a WHERE a.mac_mar_id = d.ent_marche_id AND f_document_valable(a.mac_piece_ent_id, FALSE)),
                  'brouillons', (SELECT coalesce(json_agg(json_build_object('ent_id', x.ent_id, 'numero', x.ent_numero) ORDER BY x.ent_id), '[]')
                      FROM document x JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id JOIN statut_document s ON s.std_id = x.ent_std_id
                      JOIN type_document td ON td.tyd_id = d.ent_tyd_id
                      WHERE x.ent_marche_id = d.ent_marche_id AND x.ent_id <> d.ent_id AND x.ent_is_reference AND NOT x.ent_verrouille
                        AND x.ent_groupe_id IS DISTINCT FROM d.ent_groupe_id
                        AND tx.tyd_avancement = td.tyd_avancement
                        -- Brouillons sans numéro de situation : rang nul, la comparaison par rang les écartait (T1225a, B4).
                        AND (td.tyd_avancement IN ('S', 'D') OR td.tyd_avancement = 'F' AND NOT d.ent_verrouille AND x.ent_id < d.ent_id)
                        AND s.std_code <> {StatutsDocument.Annule}),
                  -- Avenants du marché encore en brouillon : pas comptés dans l'avancement tant qu'ils ne sont pas validés (T1225a, N4).
                  'avenants', (SELECT coalesce(json_agg(json_build_object('ent_id', x.ent_id, 'numero', x.ent_numero, 'total_ht', x.ent_total_ht) ORDER BY x.ent_id), '[]')
                      FROM document x JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id JOIN statut_document s ON s.std_id = x.ent_std_id
                      WHERE x.ent_marche_id = d.ent_marche_id AND tx.tyd_code = {TypesDocument.VCommande} AND x.ent_is_reference
                        AND NOT x.ent_verrouille AND NOT x.ent_intermediaire AND s.std_code <> {StatutsDocument.Annule}),
                  -- Pièces d'avancement annulées du marché (masquées de l'avancement, réaffichables pour contrôle).
                  'annules', (SELECT coalesce(json_agg(json_build_object('ent_id', x.ent_id, 'numero', x.ent_numero, 'type', tx.tyd_libelle,
                        'rang', x.ent_rang_avancement, 'total_ht', x.ent_total_ht, 'nature', x.ent_nature_avoir) ORDER BY x.ent_rang_avancement NULLS FIRST, x.ent_id), '[]')
                      FROM document x JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id JOIN statut_document s ON s.std_id = x.ent_std_id
                      WHERE x.ent_marche_id = d.ent_marche_id AND s.std_code = {StatutsDocument.Annule} AND x.ent_avt_presentation = 'P')) AS "Value"
                FROM document d WHERE d.ent_id = {id}
                """).FirstAsync(ct);
            return Results.Content(json, "application/json");
        });
        // Situations de travaux et de production (§ 4.12, R8) : l'autre situation du marché de la même période (mois de la
        // date ; référence non annulée, la validée d'abord), pour les colonnes croisées et le préchargement ; repli : sans
        // autre situation du mois, la dernière valable datée au plus tard du mois (préchargement seulement).
        g.MapGet("/documents/{id:long}/croisees", async (long id, bool? repli, LogiBtpContext db, CancellationToken ct) =>
            Results.Content(await db.Database.SqlQueryRaw<string>(SqlCroisees, new NpgsqlParameter("id", id), new NpgsqlParameter("repli", repli ?? false))
                .FirstAsync(ct), "application/json"));
        // Annulation d'une pièce d'avancement (Q30, 13.12 bis) : elle et toutes les pièces d'avancement suivantes du marché
        // (factures, avoirs d'avancement) sont annulées par avoir, en une transaction ; la dernière situation qui les a
        // servies est remise en cours (nouvel indice, avancements conservés). Hors avancement : la pièce seule.
        g.MapGet("/documents/{id:long}/annulation", async (long id, LogiBtpContext db, CancellationToken ct) =>
            Results.Content(await db.Database.SqlQueryRaw<string>(SqlListeCascade, new NpgsqlParameter("id", id)).FirstAsync(ct), "application/json"));
        g.MapPost("/documents/{id:long}/annulation", async (long id, HttpContext http, LogiBtpContext db,
            TransformationService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> transformations,
            DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents, CancellationToken ct) =>
        {
            var u = Utilisateur.Depuis(http);
            var avoirs = new List<long>();
            long? situation;
            await using (var tx = await db.Unite().CommencerAsync(ct))
            {
                var pieces = await db.Database.SqlQueryRaw<long>("SELECT x.ent_id AS \"Value\" FROM " + SqlCascade + " ORDER BY x.ent_rang_avancement DESC NULLS LAST, x.ent_id DESC",
                    new NpgsqlParameter("id", id)).ToListAsync(ct);
                if (pieces.Count == 0) throw ExceptionMetier.Invalide("ANNULATION_IMPOSSIBLE", "Pièce déjà annulée ou non validée");
                foreach (var p in pieces) avoirs.Add(await transformations.AnnulerParAvoirDans(p, u, ct));
                situation = await SituationServieAsync(db, pieces, ct);
                await tx.CommitAsync(ct);
            }
            long? revision = situation is long sid ? (await documents.CreerIndice(sid, u, ct)).Document.EntId : null;
            return Results.Ok(new { avoirs, situation = revision });
        });
        // Intervenants d'un projet, d'une affaire, d'un chantier ou d'un marché (reprise dans l'annuaire d'un document).
        g.MapGet("/intervenants/{type}/{id:long}", async (string type, long id, LogiBtpContext db, CancellationToken ct) =>
            Intervenants.Gere(type) ? Results.Json(await Intervenants.Lire(db, type, id, ct)) : throw ExceptionMetier.Introuvable($"Type {type}"));
        // Documents rattachés aux éléments demandés (graphe d'une fiche) et liens de transformation entre eux.
        g.MapPost("/documents", async (PerimetreStructure p, LogiBtpContext db, CancellationToken ct) =>
        {
            static NpgsqlParameter T(string nom, List<int>? ids) => new(nom, NpgsqlDbType.Array | NpgsqlDbType.Integer) { Value = (ids ?? []).ToArray() };
            var json = await db.Database.SqlQueryRaw<string>(DocumentsPerimetre, T("prj", p.Projets), T("aff", p.Affaires), T("cha", p.Chantiers), T("mar", p.Marches)).FirstAsync(ct);
            return Results.Content(json, "application/json");
        });
        // Document et ses documents enfants (transformations et copies, à toute profondeur) : arborescence de la GED d'un document.
        g.MapGet("/documents/{id:long}/descendants", async (long id, LogiBtpContext db, CancellationToken ct) =>
        {
            var json = await db.Database.SqlQueryRaw<string>(DocumentsDescendants, new NpgsqlParameter("id", id)).FirstAsync(ct);
            return Results.Content(json, "application/json");
        });
        return api;
    }

    /// <summary>
    /// Autre situation du marché (travaux ↔ production) pour un document d'avancement en cumul : même mois de date,
    /// référence non annulée ni remplacée (la validée d'abord, puis la plus récente) ; @repli : à défaut, la dernière
    /// valable datée au plus tard de la fin du mois. Lignes : %, quantité et montant cumulés, mode et valeur saisis, par
    /// ligne du marché (lig_avt_source_lig_id).
    /// </summary>
    private const string SqlCroisees = $"""
        WITH d AS (
            SELECT d.ent_id, d.ent_marche_id, date_trunc('month', d.ent_date)::date AS mois,
                   CASE t.tyd_avancement WHEN 'S' THEN 'D' WHEN 'D' THEN 'S' END AS autre
            FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id
            WHERE d.ent_id = @id AND d.ent_marche_id IS NOT NULL),
        candidats AS (
            SELECT x.ent_id, x.ent_numero, x.ent_date, x.ent_verrouille, tx.tyd_code, tx.tyd_libelle,
                   x.ent_date >= d.mois AND x.ent_date < (d.mois + INTERVAL '1 month')::date AS meme_mois
            FROM d
            JOIN document x ON x.ent_marche_id = d.ent_marche_id AND x.ent_id <> d.ent_id AND x.ent_is_reference
            JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id AND tx.tyd_avancement = d.autre
            JOIN statut_document sx ON sx.std_id = x.ent_std_id AND sx.std_code NOT IN ({SqlBtp.HorsVigueur})
            WHERE (x.ent_date >= d.mois AND x.ent_date < (d.mois + INTERVAL '1 month')::date)
               OR (@repli AND x.ent_date < (d.mois + INTERVAL '1 month')::date AND f_document_valable(x.ent_id, FALSE))),
        choisi AS (SELECT * FROM candidats ORDER BY meme_mois DESC, ent_verrouille DESC, ent_date DESC, ent_id DESC LIMIT 1)
        SELECT json_build_object(
            'document', (SELECT json_build_object('ent_id', c.ent_id, 'numero', c.ent_numero, 'type', c.tyd_code, 'libelle_type', c.tyd_libelle,
                            'date', c.ent_date, 'valide', c.ent_verrouille, 'meme_mois', c.meme_mois) FROM choisi c),
            'lignes', coalesce((SELECT json_agg(json_build_object('source_lig_id', l.lig_avt_source_lig_id, 'pct', l.lig_avt_pct,
                            'qte', l.lig_avt_qte_cumul, 'montant', l.lig_avt_montant_cumul, 'mode', l.lig_avt_mode, 'valeur', l.lig_avt_valeur))
                        FROM choisi c JOIN document_ligne l ON l.lig_ent_id = c.ent_id
                        WHERE l.lig_avt_source_lig_id IS NOT NULL AND l.lig_avt_mode IS NOT NULL), '[]'::json)) AS "Value"
        """;

    /// <summary>
    /// Pièces annulées avec la pièce {id} (alias x) : elle-même, et dans un marché les pièces d'avancement validées non
    /// annulées qui la suivent (numéro de situation, puis ordre de création).
    /// </summary>
    private const string SqlGestionMarche = $"""
        WITH cmd AS (
            SELECT x.mdo_ent_id AS ent_id, x.mdo_role, x.mdo_rang, c.ent_numero, c.ent_date, c.ent_objet, c.ent_total_ht, c.ent_total_ttc
            FROM marche_document x JOIN document c ON c.ent_id = x.mdo_ent_id
            WHERE x.mdo_mar_id = @id AND c.ent_verrouille),
        lignes AS (SELECT l.lig_ent_id AS cmd_id, l.lig_id FROM document_ligne l WHERE l.lig_ent_id IN (SELECT ent_id FROM cmd)),
        travaux AS (
            SELECT l.lig_ent_id AS cmd_id, sum(l.lig_montant_ht) AS mt
            FROM document_ligne l LEFT JOIN document_ligne p ON p.lig_id = l.lig_parent_id
            WHERE l.lig_ent_id IN (SELECT ent_id FROM cmd) AND l.lig_tyl_id IN (2, 3) AND coalesce(p.lig_tyl_id, 0) <> 2 AND l.lig_type_prix = 'V'
            GROUP BY l.lig_ent_id),
        doc AS (
            SELECT d.*, t.tyd_code, t.tyd_libelle, t.tyd_avancement, s.std_code, s.std_libelle
            FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id JOIN statut_document s ON s.std_id = d.ent_std_id
            WHERE d.ent_marche_id = @id),
        sit AS (
            SELECT ent_id FROM doc WHERE tyd_avancement = 'S' AND f_document_valable(ent_id, FALSE)
            ORDER BY ent_rang_avancement DESC NULLS LAST, ent_id DESC LIMIT 1),
        facture AS (
            SELECT li.cmd_id, sum(l.lig_montant_ht) AS mt
            FROM document_ligne l JOIN lignes li ON li.lig_id = l.lig_avt_source_lig_id JOIN doc d ON d.ent_id = l.lig_ent_id
            WHERE f_document_valable(d.ent_id, FALSE) AND d.ent_avt_presentation = 'P'
            GROUP BY li.cmd_id),
        situe AS (
            SELECT li.cmd_id, sum(l.lig_avt_montant_cumul) AS mt
            FROM document_ligne l JOIN lignes li ON li.lig_id = l.lig_avt_source_lig_id
            WHERE l.lig_ent_id = (SELECT ent_id FROM sit)
            GROUP BY li.cmd_id),
        -- Sous-traitants en paiement direct : tiers des postes PAIEMENT_DIRECT du marché, intervenants du marché ou de
        -- son chantier marqués « paiement direct ».
        st AS (
            SELECT mpo_per_id AS per_id FROM marche_poste WHERE mpo_mar_id = @id AND mpo_type = 'PAIEMENT_DIRECT' AND mpo_per_id IS NOT NULL
            UNION
            SELECT i.itv_per_id FROM intervenant i
            WHERE i.itv_paiement_direct AND i.itv_per_id IS NOT NULL
              AND (i.itv_mar_id = @id OR i.itv_cha_id = (SELECT mar_cha_id FROM marche WHERE mar_id = @id))),
        -- Lignes de paiement direct des factures du marché (postes du marché, par sous-traitant).
        pd AS (
            SELECT d.ent_id, d.ent_numero, d.ent_date, d.std_code, p.mpo_per_id AS per_id, l.lig_montant_ht AS mt
            FROM doc d JOIN document_ligne l ON l.lig_ent_id = d.ent_id
            JOIN marche_poste p ON p.mpo_id::text = l.lig_proprietes->>'poste_marche' AND p.mpo_type = 'PAIEMENT_DIRECT'
            WHERE d.ent_avt_presentation = 'P' AND d.std_code <> '{StatutsDocument.Annule}' AND coalesce(l.lig_montant_ht, 0) <> 0)
        SELECT json_build_object(
          'montant_ht', (SELECT mar_montant_ht FROM marche WHERE mar_id = @id),
          -- Marché de sous-traitance (T1223d, S9-4) : factures du sous-traitant, au net des commandes comme les lignes ; la vue
          -- v_facturation_document ne compte que les ventes.
          'facture_ht', CASE WHEN (SELECT mar_sens FROM marche WHERE mar_id = @id) = 'ST'
              THEN (SELECT coalesce(sum(round(f.mt * CASE WHEN coalesce(w.mt, 0) = 0 THEN 1 ELSE c.ent_total_ht / w.mt END, 2)), 0)
                    FROM cmd c JOIN facture f ON f.cmd_id = c.ent_id LEFT JOIN travaux w ON w.cmd_id = c.ent_id)
              ELSE (SELECT coalesce(sum(f.facture_ht), 0) FROM v_facturation_document f WHERE f.ent_marche_id = @id) END,
          'derniere_situation', (SELECT ent_id FROM sit),
          -- Réalisé (B1226B-M57) : cumul de la dernière situation de production valable, à part du situé et du facturé.
          'realise', (SELECT json_build_object('ent_id', d.ent_id, 'numero', d.ent_numero, 'date', d.ent_date, 'total_ht', d.ent_total_ht)
              FROM doc d WHERE d.tyd_code = '{TypesDocument.VProduction}' AND f_document_valable(d.ent_id, FALSE)
              ORDER BY d.ent_rang_avancement DESC NULLS LAST, d.ent_id DESC LIMIT 1),
          'commandes', (SELECT coalesce(json_agg(json_build_object('ent_id', c.ent_id, 'role', c.mdo_role, 'rang', c.mdo_rang,
                'numero', c.ent_numero, 'date', c.ent_date, 'objet', c.ent_objet, 'prevu_ht', c.ent_total_ht, 'prevu_ttc', c.ent_total_ttc, 'travaux_ht', w.mt,
                'situe_ht', s.mt, 'facture_ht', coalesce(f.mt, 0),
                -- Au net de la commande (remise de pied comprise), comme les situations et le total du marché (T1223d, C-N2).
                'situe_net_ht', round(s.mt * n.net, 2), 'facture_net_ht', round(coalesce(f.mt, 0) * n.net, 2)) ORDER BY c.mdo_rang), '[]')
              FROM cmd c LEFT JOIN travaux w ON w.cmd_id = c.ent_id LEFT JOIN facture f ON f.cmd_id = c.ent_id LEFT JOIN situe s ON s.cmd_id = c.ent_id
              CROSS JOIN LATERAL (SELECT CASE WHEN coalesce(w.mt, 0) = 0 THEN 1 ELSE c.ent_total_ht / w.mt END AS net) n),
          -- Avenants en brouillon : pas encore inscrits au marché, comptés à leur validation (T1223d).
          'avenants_brouillon', (SELECT coalesce(json_agg(json_build_object('ent_id', d.ent_id, 'numero', d.ent_numero, 'objet', d.ent_objet, 'total_ht', d.ent_total_ht)
                ORDER BY d.ent_id), '[]')
              FROM doc d WHERE d.tyd_code = '{TypesDocument.VCommande}' AND d.ent_is_reference AND NOT d.ent_verrouille AND NOT d.ent_intermediaire
                AND d.std_code <> '{StatutsDocument.Annule}'),
          'situations', (SELECT coalesce(json_agg(json_build_object('ent_id', d.ent_id, 'numero', d.ent_numero, 'indice', d.ent_indice,
                'rang', d.ent_rang_avancement, 'date', d.ent_date, 'statut', d.std_libelle, 'valide', d.ent_verrouille, 'total_ht', d.ent_total_ht,
                -- Facture liée non annulée : validée (facturee) ou encore en brouillon (facture_brouillon, T1231a, M7) ;
                -- l'une ou l'autre masque « Facturer ».
                'facturee', EXISTS (SELECT 1 FROM document_lien k JOIN doc f ON f.ent_id = k.lie_cible_ent_id
                                    WHERE k.lie_source_ent_id = d.ent_id AND k.lie_type = 'TRANSFORMATION' AND f.ent_verrouille
                                      AND f.std_code <> '{StatutsDocument.Annule}'),
                'facture_brouillon', (SELECT json_build_object('ent_id', f.ent_id, 'numero', f.ent_numero)
                                    FROM document_lien k JOIN doc f ON f.ent_id = k.lie_cible_ent_id
                                    WHERE k.lie_source_ent_id = d.ent_id AND k.lie_type = 'TRANSFORMATION' AND NOT f.ent_verrouille
                                      AND f.std_code <> '{StatutsDocument.Annule}'
                                    ORDER BY f.ent_id DESC LIMIT 1),
                'indices', (SELECT count(*) FROM document g WHERE g.ent_groupe_id = d.ent_groupe_id),
                'liste_indices', (SELECT coalesce(json_agg(json_build_object('ent_id', g.ent_id, 'numero', g.ent_numero, 'indice', g.ent_indice,
                      'date', g.ent_date, 'statut', g.std_libelle, 'valide', g.ent_verrouille, 'total_ht', g.ent_total_ht,
                      'annule', g.std_code = '{StatutsDocument.Annule}', 'remplace', g.std_code = '{StatutsDocument.Remplace}') ORDER BY g.ent_id), '[]')
                  FROM doc g WHERE g.ent_groupe_id = d.ent_groupe_id AND g.ent_id <> d.ent_id AND g.tyd_avancement = 'S'))
                ORDER BY d.ent_rang_avancement NULLS LAST, d.ent_id), '[]')
              FROM doc d WHERE d.tyd_avancement = 'S' AND d.ent_is_reference),
          'factures', (SELECT coalesce(json_agg(json_build_object('ent_id', d.ent_id, 'type', d.tyd_libelle, 'code', d.tyd_code, 'numero', d.ent_numero,
                'rang', d.ent_rang_avancement, 'date', d.ent_date, 'statut', d.std_libelle, 'valide', d.ent_verrouille,
                'indice', d.ent_indice, 'reference', d.ent_is_reference,
                'annule', d.std_code = '{StatutsDocument.Annule}', 'remplace', d.std_code = '{StatutsDocument.Remplace}',
                'nature', d.ent_nature_avoir, 'total_ht', d.ent_total_ht, 'total_ttc', d.ent_total_ttc,
                'net_a_payer', d.ent_net_a_payer) ORDER BY d.ent_rang_avancement NULLS LAST, d.ent_id), '[]')
              FROM doc d WHERE d.ent_avt_presentation = 'P'),
          -- Factures et avoirs des sous-traitants en paiement direct ; facture liée : facture du marché portant le
          -- paiement direct du sous-traitant (montant égal au TTC de la pièce d'abord, puis la première à sa date ou après).
          'sous_traitants', (SELECT coalesce(json_agg(json_build_object('ent_id', d.ent_id, 'type', d.tyd_libelle, 'numero', d.ent_numero,
                'reference', d.ent_reference_externe, 'tiers', per.per_raison_sociale, 'date', d.ent_date, 'statut', d.std_libelle,
                'valide', d.ent_verrouille, 'annule', d.std_code = '{StatutsDocument.Annule}', 'total_ht', d.ent_total_ht, 'total_ttc', d.ent_total_ttc,
                'liee', (SELECT json_build_object('ent_id', x.ent_id, 'numero', x.ent_numero) FROM pd x
                         WHERE x.per_id = d.ent_tiers_id
                         ORDER BY abs(x.mt) = abs(d.ent_total_ttc) DESC, x.ent_date >= d.ent_date DESC, x.ent_date, x.ent_id LIMIT 1))
                ORDER BY d.ent_date, d.ent_id), '[]')
              FROM doc d LEFT JOIN personne per ON per.per_id = d.ent_tiers_id
              WHERE d.tyd_code IN ('A_FACTURE', 'A_AVOIR', 'A_FACTURE_AVT') AND d.ent_tiers_id IN (SELECT per_id FROM st))
        ) AS "Value"
        """;

    private const string SqlListeCascade = """
        SELECT coalesce(json_agg(json_build_object('ent_id', x.ent_id, 'numero', x.ent_numero, 'type', t.tyd_libelle,
            'rang', x.ent_rang_avancement, 'total_ht', x.ent_total_ht) ORDER BY x.ent_rang_avancement NULLS FIRST, x.ent_id), '[]') AS "Value"
        FROM
        """ + " " + SqlCascade;

    /// <summary>Dernière situation (de référence) dont une des pièces d'avancement annulées est issue, sinon null.</summary>
    internal static Task<long?> SituationServieAsync(LogiBtpContext db, IReadOnlyCollection<long> pieces, CancellationToken ct) =>
        db.Database.SqlQuery<long?>($"""
            SELECT s.ent_id AS "Value" FROM document s
            JOIN type_document t ON t.tyd_id = s.ent_tyd_id AND t.tyd_avancement = 'S'
            JOIN document_lien l ON l.lie_source_ent_id = s.ent_id AND l.lie_type = 'TRANSFORMATION'
            WHERE l.lie_cible_ent_id = ANY({pieces.ToArray()}) AND s.ent_is_reference AND s.ent_verrouille
            ORDER BY s.ent_rang_avancement DESC NULLS LAST, s.ent_id DESC LIMIT 1
            """).FirstOrDefaultAsync(ct);

    /// <summary>
    /// Pièces annulées avec une pièce (alias x) : elle-même et, pour une pièce d'avancement d'un marché, toutes les pièces
    /// d'avancement valables suivantes ; paramètre @id.
    /// </summary>
    internal const string SqlCascade = """
        document d
        JOIN document x ON f_document_valable(x.ent_id, FALSE) AND (x.ent_id = d.ent_id OR (d.ent_marche_id IS NOT NULL AND d.ent_avt_presentation = 'P'
            AND x.ent_marche_id = d.ent_marche_id AND x.ent_avt_presentation = 'P'
            AND (coalesce(x.ent_rang_avancement, 0) > coalesce(d.ent_rang_avancement, 0)
                 OR (coalesce(x.ent_rang_avancement, 0) = coalesce(d.ent_rang_avancement, 0) AND x.ent_id > d.ent_id))))
        JOIN type_document t ON t.tyd_id = x.ent_tyd_id
        WHERE d.ent_id = @id
        """;

    // Colonnes d'un document (CTE docs) : groupe d'indices (rattachement des pièces de la GED), indice de référence.
    private const string ColonnesDocument = """
          SELECT d.ent_id, d.ent_numero, t.tyd_code, t.tyd_libelle, t.tyd_famille, s.std_libelle, d.ent_objet, d.ent_total_ht * f_signe_reglement(d.ent_id) AS ent_total_ht,
                 d.ent_projet_id, d.ent_affaire_id, d.ent_chantier_id, d.ent_marche_id, coalesce(d.ent_groupe_id, d.ent_id) AS groupe_id,
                 d.ent_is_reference, d.ent_date,
                 CASE WHEN t.tyd_code IN ('A_COMMANDE', 'V_COMMANDE', 'T_COMMANDE') THEN f_document_solde_ht(d.ent_id) ELSE 0 END AS solde_ht
          FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id JOIN statut_document s ON s.std_id = d.ent_std_id
        """;

    private const string ResultatDocuments = """
        SELECT json_build_object(
          'documents', (SELECT coalesce(json_agg(json_build_object('id', ent_id, 'numero', ent_numero, 'type', tyd_code, 'type_libelle', tyd_libelle,
                          'famille', tyd_famille, 'statut', std_libelle, 'objet', ent_objet, 'total_ht', ent_total_ht, 'solde_ht', solde_ht, 'projet_id', ent_projet_id,
                          'affaire_id', ent_affaire_id, 'chantier_id', ent_chantier_id, 'marche_id', ent_marche_id, 'groupe_id', groupe_id,
                          'reference', ent_is_reference, 'date', ent_date) ORDER BY ent_id), '[]') FROM docs),
          'liens', (SELECT coalesce(json_agg(json_build_object('source', l.lie_source_ent_id, 'cible', l.lie_cible_ent_id, 'type', l.lie_type)), '[]')
                    FROM document_lien l WHERE l.lie_source_ent_id IN (SELECT ent_id FROM docs) AND l.lie_cible_ent_id IN (SELECT ent_id FROM docs)))::text AS "Value"
        """;

    private const string DocumentsPerimetre = "WITH docs AS (" + ColonnesDocument + """
          WHERE d.ent_projet_id = ANY(@prj) OR d.ent_affaire_id = ANY(@aff) OR d.ent_chantier_id = ANY(@cha) OR d.ent_marche_id = ANY(@mar))
        """ + ResultatDocuments;

    private const string DocumentsDescendants = """
        WITH RECURSIVE descendants(ent_id, profondeur) AS (
          SELECT @id::BIGINT, 0
          UNION SELECT l.lie_cible_ent_id, x.profondeur + 1 FROM document_lien l JOIN descendants x ON l.lie_source_ent_id = x.ent_id WHERE x.profondeur < 50),
        docs AS (
        """ + ColonnesDocument + """
          WHERE d.ent_id IN (SELECT ent_id FROM descendants))
        """ + ResultatDocuments;
}
