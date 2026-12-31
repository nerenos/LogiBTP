using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Calcul;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Editions;
using LogiBTP.Editions.Web;
using LogiBTP.Fiches;
using LogiBTP.Fiches.Web;
using LogiBTP.Ged.Web;
using LogiBTP.Listes;
using LogiBTP.Listes.Web;
using Microsoft.AspNetCore.Http;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Spécialisation du module Édition par le cœur : sources « document » (pièces commerciales), « fiche » et « liste »
/// (lot 6) ; données agrégées côté serveur en un appel (§ 3.10) ; dernier modèle imprimé gardé sur le document (Q13).
/// Source « relance » (plans/relances.md, lot 7) : lettre d'une relance groupée (identifiant : relances du journal).
/// </summary>
internal sealed record ZoneEdition(string Colonne, string Type, string Libelle);
internal sealed record VariableEdition(string Nom, string Type);

public sealed class SpecialisationEditionBtp : SpecialisationEdition
{
    public override IReadOnlyList<SourceEdition> Sources { get; } =
        [new("document", "Documents", "DOCUMENT"), new("fiche", "Fiches", "FICHE"), new("liste", "Listes", "LISTE"),
         new(SourceRelanceEdition.Source, "Relances", "DOCUMENT")];

    public override async Task<ElementEdite?> ElementAsync(IServiceProvider services, string source, string id, Utilisateur u, CancellationToken ct)
    {
        if (source == "fiche") return await SourcesFicheListeEdition.ElementFiche(services, id, u, ct);
        if (source == "liste") return await SourcesFicheListeEdition.ElementListe(services, id, u, ct);
        if (source == SourceRelanceEdition.Source) return await SourceRelanceEdition.Element(services, id, u, ct);
        if (source != "document" || !long.TryParse(id, out var entId)) return null;
        var db = services.GetRequiredService<LogiBtpContext>();
        var d = await (from e in db.Documents.AsNoTracking() join t in db.TypesDocument.AsNoTracking() on e.EntTydId equals t.TydId
                       where e.EntId == entId select new { t.TydCode, t.TydLibelle, e.EntNumero, e.EntIndice }).FirstOrDefaultAsync(ct);
        if (d is null) return null;
        var dernier = await SourceDocumentEdition.DernierModele(db, entId, ct);
        var libelle = $"{d.TydLibelle} {d.EntNumero ?? "brouillon"}" + (d.EntIndice is not null and not "A" ? $" indice {d.EntIndice}" : "");
        return new ElementEdite(d.TydCode, libelle, dernier?.Modele, dernier?.Presentation);
    }

    public override async Task<JsonObject?> DonneesAsync(IServiceProvider services, DemandeEdition demande, Utilisateur u, CancellationToken ct)
    {
        var donnees = demande.Source switch
        {
            "document" when long.TryParse(demande.Id, out var id) => await SourceDocumentEdition.Lire(services, id, ct),
            "fiche" => await SourcesFicheListeEdition.DonneesFiche(services, demande.Id, u, ct),
            "liste" => await SourcesFicheListeEdition.DonneesListe(services, demande.Id,
                demande.Parametres?.GetValueOrDefault("recherche") is { ValueKind: JsonValueKind.String } r ? r.GetString() : null, u, ct),
            SourceRelanceEdition.Source => await SourceRelanceEdition.Lire(services, demande, ct),
            _ => null,
        };
        // Sans le droit « montants de vente » : édition d'une vente refusée, montants de vente vides sur un ordre, un retour client ou une
        // fiche ; les listes ont leurs restrictions (B1228A-M3). Hors requête (édition produite après la validation) : complète.
        if (donnees is not null && demande.Source is "document" or "fiche" && SpecialisationBtp.Http?.HttpContext is not null && !await MontantsVente.VisiblesAsync(services, u, ct))
        {
            var type = donnees?["document"]?["type"] as JsonObject;
            var (code, famille) = (type?["code"]?.ToString() ?? "", type?["famille"]?.ToString() ?? "");
            if (demande.Source == "document" && MontantsVente.TypeMasque(famille, code))
                throw new ExceptionMetier(StatusCodes.Status403Forbidden, MontantsVente.Refus, "Votre profil ne donne pas accès aux montants de vente : édition refusée");
            if (demande.Source == "fiche" || famille is FamillesDocument.Vente or FamillesDocument.Execution) MontantsVente.Masquer(donnees);
        }
        // Fiches et listes : société (entête, pied) comme pour les documents.
        if (donnees is not null && demande.Source is not ("document" or SourceRelanceEdition.Source)) donnees["societe"] = await SourceDocumentEdition.Societe(services, ct);
        // Paramètres de la demande, lus par les sources annexes d'une fiche (période de la fiche de dotation).
        if (donnees is not null && demande.Source == "fiche" && demande.Parametres is { Count: > 0 } p)
            donnees["_parametres"] = new JsonObject(p.Select(x => KeyValuePair.Create(x.Key, JsonNode.Parse(x.Value.GetRawText()))));
        return donnees;
    }

    /// <summary>Source « document » : zones d'entête du registre ajoutées au groupe « Zones d'entête » (chemin document.x_…, libellé de la zone).</summary>
    public override async Task<JsonArray> DictionnaireAsync(IServiceProvider services, string source, CancellationToken ct)
    {
        var dico = Dictionnaire(source);
        if (source != "document") return dico;
        var db = services.GetRequiredService<LogiBtpContext>();
        var zones = await db.Database.SqlQueryRaw<ZoneEdition>("SELECT zed_colonne AS \"Colonne\", zed_type AS \"Type\", zed_libelle AS \"Libelle\" FROM document_zone_entete ORDER BY zed_groupe NULLS FIRST, zed_ordre, zed_colonne").ToListAsync(ct);
        foreach (var z in zones)
            dico.Add(new JsonObject { ["groupe"] = "Zones d'entête", ["chemin"] = "document." + z.Colonne, ["libelle"] = z.Libelle, ["type"] = SourceDocumentEdition.TypeDictionnaire(z.Type) });
        // Variables du document ($$) connues de la base (plan metres-tranches-document, lot 6) : variables.Nom.
        var variables = await db.Database.SqlQueryRaw<VariableEdition>(
            "SELECT DISTINCT var_nom AS \"Nom\", var_type AS \"Type\" FROM variable_definition WHERE var_portee = '$$' ORDER BY var_nom LIMIT 200").ToListAsync(ct);
        foreach (var v in variables.DistinctBy(v => v.Nom))
            dico.Add(new JsonObject { ["groupe"] = "Variables du document ($$)", ["chemin"] = "variables." + v.Nom, ["libelle"] = "$$" + v.Nom, ["type"] = v.Type == "N" ? "nombre" : "texte" });
        return dico;
    }

    public override JsonArray Dictionnaire(string source) => source switch
    {
        "document" => SourceDocumentEdition.Dictionnaire(),
        "fiche" => SourcesFicheListeEdition.DictionnaireFiche(),
        "liste" => SourcesFicheListeEdition.DictionnaireListe(),
        SourceRelanceEdition.Source => SourceRelanceEdition.Dictionnaire(),
        _ => [],
    };

    /// <summary>
    /// Dépôt en GED d'un PDF produit par le serveur : document lié au type et au groupe d'indices de la pièce
    /// (comme l'onglet Pièces), catégorie « edition », confidentialité du modèle (Q18) ; l'édition précédente du même
    /// élément est reliée par une dérivation VERSION (§ 15.1 : une pièce dévalidée puis revalidée garde l'historique
    /// de ses éditions, le coffre-fort refusant toute nouvelle version) ; coffre-fort pour une pièce comptable.
    /// </summary>
    public override async Task<long?> DeposerAsync(IServiceProvider services, TacheEdition tache, PdfEdition pdf, PreparationEdition preparation,
        Utilisateur u, CancellationToken ct)
    {
        if (tache.EttSource != "document" || !long.TryParse(tache.EttIdElement, out var id)) return null;
        var db = services.GetRequiredService<LogiBtpContext>();
        var d = await (from e in db.Documents.AsNoTracking() join t in db.TypesDocument.AsNoTracking() on e.EntTydId equals t.TydId
                       where e.EntId == id select new { t.TydCode, e.EntGroupeId, e.EntDate, e.EntNumero }).FirstAsync(ct);
        var element = (d.EntGroupeId ?? id).ToString();
        var precedente = await DerniereEditionGed(services, d.TydCode, element, ct);
        var ged = services.GetRequiredService<ServiceGed>();
        await using var flux = new MemoryStream(pdf.Octets);
        var fichier = new FormFile(flux, 0, pdf.Octets.Length, "fichier", ServiceEdition.NomFichier(preparation.Element))
        {
            Headers = new HeaderDictionary(), ContentType = "application/pdf",
        };
        var modele = preparation.Modele["code"]?.GetValue<string>() ?? "";
        var depot = await ged.DeposerFichier(fichier, new MetaDepot
        {
            Titre = preparation.Element, Categorie = CategoriesGed.Edition, TypeElement = d.TydCode, IdElement = element, Auteur = u.Code,
            DateDocument = d.EntDate.ToString("yyyy-MM-dd"), Confidentialite = preparation.Modele["niveau_acces"]?.GetValue<string>() ?? NiveauConfidentialite.Interne,
            Resume = $"Édition « {preparation.Modele["libelle"]?.GetValue<string>()} » ({tache.EttMotif.ToLowerInvariant()}), {pdf.Pages} page(s)",
            MotsCles = ["edition", modele.ToLowerInvariant()],
        }, u, ct);
        if (precedente is not null)
            await ged.AjouterDerivation(precedente.DocumentId, new DemandeDerivation { CibleId = depot.Id, Type = "VERSION", Commentaire = "Nouvelle édition de la pièce" }, u, ct);
        if (tache.EttCoffre) await ged.MettreAuCoffre(depot.Id, new DemandeCoffre { Motif = $"Pièce {d.EntNumero} validée" }, u, ct);
        return depot.Id;
    }

    public override async Task<EditionRangee?> DerniereEditionAsync(IServiceProvider services, string source, string id, Utilisateur u, CancellationToken ct)
    {
        if (source != "document" || !long.TryParse(id, out var entId)) return null;
        var db = services.GetRequiredService<LogiBtpContext>();
        var d = await (from e in db.Documents.AsNoTracking() join t in db.TypesDocument.AsNoTracking() on e.EntTydId equals t.TydId
                       where e.EntId == entId select new { t.TydCode, t.TydFamille, e.EntGroupeId }).FirstOrDefaultAsync(ct);
        return d is null || MontantsVente.TypeMasque(d.TydFamille, d.TydCode) && !await MontantsVente.VisiblesAsync(services, u, ct) ? null : await DerniereEditionGed(services, d.TydCode, (d.EntGroupeId ?? entId).ToString(), ct);
    }

    /// <summary>
    /// Images des modèles (§ 3.13) : document GED de catégorie « ressource_edition » portant le code en mot-clé (le plus
    /// récent), PNG ou JPEG contrôlé par le moteur ; une image refusée (SVG…) est ignorée (alerte du moteur).
    /// </summary>
    public override async Task<Dictionary<string, RessourceEdition>> RessourcesAsync(IServiceProvider services, IReadOnlyCollection<string> codes,
        JsonObject donnees, Utilisateur u, CancellationToken ct)
    {
        var res = new Dictionary<string, RessourceEdition>();
        var gedDb = services.GetRequiredService<GedDbContext>();
        var candidats = await gedDb.Documents.AsNoTracking().Where(x => x.DgeCategorie == CategoriesGed.RessourceEdition && !x.DgeSupprime)
            .OrderByDescending(x => x.DgeCreeLe).ThenByDescending(x => x.DgeId).ToListAsync(ct);
        var ged = services.GetRequiredService<ServiceGed>();
        var pool = services.GetRequiredService<PoolMoteursEdition>();
        foreach (var code in codes)
        {
            // Signature de la réception de pose : image de la table signature, pas une ressource de la GED.
            if (code is CodeSignatureReception or CodeSignatureSav or CodeSignatureLevee or DotationFicheBtp.CodeSignature)
            {
                var annexe = code switch
                {
                    CodeSignatureSav => "intervention_sav", CodeSignatureLevee => SourceLevee, DotationFicheBtp.CodeSignature => DotationFicheBtp.SourceAnnexe, _ => "reception_pose",
                };
                if (donnees["sources"]?[annexe]?["signature_id"] is JsonValue sv && sv.TryGetValue<long>(out var sigId)
                    && await SignatureAsync(services.GetRequiredService<LogiBtpContext>(), pool, sigId, ct) is { } sig) res[code] = sig;
                continue;
            }
            var doc = candidats.FirstOrDefault(x => x.DgeMotsCles.Any(m => string.Equals(m, code, StringComparison.OrdinalIgnoreCase))
                || string.Equals(x.DgeTitre, code, StringComparison.OrdinalIgnoreCase));
            if (doc is null) continue;
            var contenu = await ged.LireContenu(doc.DgeId, u, ct);
            if (contenu is null) continue;
            var octets = contenu.Value.Octets;
            var info = JsonNode.Parse(await pool.ExecuterAsync(m => m.LireImage(octets), ct))!;
            if (info["erreur"] is not null) continue;
            res[code] = new RessourceEdition(info["type"]!.GetValue<string>(), Convert.ToBase64String(octets), info["largeur"]!.GetValue<int>(),
                info["hauteur"]!.GetValue<int>(), info["dpi"]?.GetValue<int?>(), info["orientation"]?.GetValue<int?>());
        }
        return res;
    }

    /// <summary>
    /// Source annexe reception_pose (application de terrain, lot 5) : dernière réception de l'ordre, réserves, signataire ;
    /// heure de réception par le serveur (signe_le, recu_le) et, pour une réception gardée hors ligne, heure de signature
    /// sur l'appareil (signe_appareil_le, terrain-suites lot 13).
    /// </summary>
    public const string SqlSourceReception = """
        SELECT json_build_object('id', r.rec_id, 'date', r.rec_le, 'etat', r.rec_etat, 'reserves', r.rec_reserves, 'motif', r.rec_motif,
                 'signataire', s.sig_nom, 'qualite', s.sig_qualite, 'signe_le', to_char(s.sig_le AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI'),
                 'recu_le', to_char(coalesce(s.sig_le, r.rec_cree_le) AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI'),
                 'signe_appareil_le', to_char(r.rec_signee_appareil_le AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI'),
                 'signe', s.sig_image IS NOT NULL, 'signature_id', s.sig_id, 'par', r.rec_cree_par)::text AS "Value"
        FROM reception_pose r LEFT JOIN signature s ON s.sig_id = r.rec_sig_id
        WHERE r.rec_ent_id = @id ORDER BY r.rec_id DESC LIMIT 1
        """;

    /// <summary>Code de la ressource image de la signature d'une réception de pose (modèle PV_RECEPTION).</summary>
    public const string CodeSignatureReception = "SIGNATURE_RECEPTION";
    /// <summary>Code de la ressource image de la signature d'un PV de levée des réserves (modèle PV_LEVEE_RESERVES).</summary>
    public const string CodeSignatureLevee = "SIGNATURE_LEVEE";
    /// <summary>Source annexe du PV de levée des réserves (terrain-suites lot 16).</summary>
    public const string SourceLevee = "levee_reserves";

    /// <summary>
    /// Source annexe levee_reserves : dernier PV de levée de l'ordre, signataire, heures (reçu par le serveur, signé sur
    /// l'appareil), date de la réception, réserves couvertes (libellé, levée le — heure de l'appareil s'il y en a une —,
    /// par qui, commentaire).
    /// </summary>
    public const string SqlSourceLevee = """
        SELECT json_build_object('id', l.rlv_id, 'date', (l.rlv_cree_le AT TIME ZONE 'Europe/Paris')::date, 'signataire', s.sig_nom, 'qualite', s.sig_qualite,
                 'recu_le', to_char(coalesce(s.sig_le, l.rlv_cree_le) AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI'),
                 'signe_appareil_le', to_char(l.rlv_signee_appareil_le AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI'),
                 'signe', s.sig_image IS NOT NULL, 'signature_id', s.sig_id, 'par', l.rlv_cree_par,
                 'reception_le', (SELECT min(r.rec_le) FROM reception_reserve x JOIN reception_pose r ON r.rec_id = x.rre_rec_id WHERE x.rre_rlv_id = l.rlv_id),
                 'reserves', (SELECT coalesce(json_agg(json_build_object('libelle', x.rre_libelle,
                                'levee_le', to_char(coalesce(x.rre_levee_appareil_le, x.rre_levee_le) AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY'),
                                'par', x.rre_levee_par, 'commentaire', x.rre_levee_commentaire) ORDER BY x.rre_rec_id, x.rre_ordre), '[]')
                              FROM reception_reserve x WHERE x.rre_rlv_id = l.rlv_id))::text AS "Value"
        FROM reception_levee l LEFT JOIN signature s ON s.sig_id = l.rlv_sig_id
        WHERE l.rlv_ent_id = @id ORDER BY l.rlv_id DESC LIMIT 1
        """;

    /// <summary>Code de la ressource image de la signature d'un bon d'intervention SAV (modèle BON_SAV).</summary>
    public const string CodeSignatureSav = "SIGNATURE_SAV";

    private static async Task<RessourceEdition?> SignatureAsync(LogiBtpContext db, PoolMoteursEdition pool, long id, CancellationToken ct)
    {
        var octets = await db.Database.SqlQueryRaw<byte[]>("SELECT sig_image AS \"Value\" FROM signature WHERE sig_id = @s", new NpgsqlParameter("s", id)).FirstOrDefaultAsync(ct);
        if (octets is null || octets.Length == 0) return null;
        var info = JsonNode.Parse(await pool.ExecuterAsync(m => m.LireImage(octets), ct))!;
        if (info["erreur"] is not null) return null;
        return new RessourceEdition(info["type"]!.GetValue<string>(), Convert.ToBase64String(octets), info["largeur"]!.GetValue<int>(),
            info["hauteur"]!.GetValue<int>(), info["dpi"]?.GetValue<int?>(), info["orientation"]?.GetValue<int?>());
    }

    /// <summary>Image importée avec un modèle : déposée en GED (catégorie ressource_edition, code en mot-clé, sans élément).</summary>
    public override async Task<bool> CreerRessourceAsync(IServiceProvider services, string code, RessourceEdition ressource, Utilisateur u, CancellationToken ct)
    {
        if (ressource.Type is not ("png" or "jpeg")) return false;
        var octets = Convert.FromBase64String(ressource.Base64);
        await using var flux = new MemoryStream(octets);
        var fichier = new FormFile(flux, 0, octets.Length, "fichier", $"{code.ToLowerInvariant()}.{(ressource.Type == "png" ? "png" : "jpg")}")
        {
            Headers = new HeaderDictionary(), ContentType = ressource.Type == "png" ? "image/png" : "image/jpeg",
        };
        await services.GetRequiredService<ServiceGed>().DeposerFichier(fichier, new MetaDepot
        {
            Titre = code, Categorie = CategoriesGed.RessourceEdition, MotsCles = [code], Resume = "Image des éditions importée avec un modèle", Auteur = u.Code,
        }, u, ct);
        return true;
    }

    /// <summary>
    /// Sources annexes des sous-rapports (§ 15.2), lues dans le même appel : marche_documents (commande de base et
    /// avenants du marché du document, avec le facturé cumulé de chacun, ce document compris, et le pourcentage facturé),
    /// avancements_precedents (situations et factures d'avancement validées du marché avant ce document : HT, TTC et,
    /// pour les factures, reste exigible et retenue de garantie encore due d'après l'échéancier et le pointage du module
    /// Règlements s'il est installé).
    /// </summary>
    public override async Task<JsonNode?> SourceAnnexeAsync(IServiceProvider services, string nom, JsonObject donnees, Utilisateur u, CancellationToken ct)
    {
        if (nom == "marche_sous_traitance") return await MarcheSousTraitanceAsync(services.GetRequiredService<LogiBtpContext>(), donnees, ct);
        if (nom == DotationFicheBtp.SourceAnnexe) return await DotationFicheBtp.SourceAnnexeAsync(services.GetRequiredService<LogiBtpContext>(), donnees, ct);
        if (donnees["document"]?["id"] is not JsonValue v || !v.TryGetValue<long>(out var id)) return null;
        var db = services.GetRequiredService<LogiBtpContext>();
        var reglements = nom == "avancements_precedents" && await ReglementsInstalles(db, ct);
        var sql = nom switch
        {
            "marche_documents" => $"""
                WITH cmd AS (
                    SELECT md.mdo_rang, md.mdo_role, d.ent_id, d.ent_numero, d.ent_date, d.ent_objet, d.ent_total_ht
                    FROM document cur JOIN marche_document md ON md.mdo_mar_id = cur.ent_marche_id JOIN document d ON d.ent_id = md.mdo_ent_id
                    WHERE cur.ent_id = @id),
                facture AS (
                    SELECT c.lig_ent_id AS cmd_id, sum(l.lig_montant_ht) AS mt
                    FROM document_ligne l JOIN document_ligne c ON c.lig_id = l.lig_avt_source_lig_id
                    JOIN document f ON f.ent_id = l.lig_ent_id JOIN statut_document s ON s.std_id = f.ent_std_id
                    WHERE c.lig_ent_id IN (SELECT ent_id FROM cmd) AND f.ent_avt_presentation = 'P' AND s.std_code <> '{StatutsDocument.Annule}'
                      AND (f_document_valable(f.ent_id, FALSE) OR f.ent_id = @id)
                    GROUP BY c.lig_ent_id)
                SELECT coalesce(json_agg(json_build_object('rang', c.mdo_rang, 'role', c.mdo_role, 'numero', c.ent_numero, 'date', c.ent_date,
                         'objet', c.ent_objet, 'montant_ht', c.ent_total_ht, 'facture_ht', coalesce(f.mt, 0),
                         'pct_facture', CASE WHEN c.ent_total_ht <> 0 THEN round(coalesce(f.mt, 0) * 100 / c.ent_total_ht, 2) END) ORDER BY c.mdo_rang), '[]')::text AS "Value"
                FROM cmd c LEFT JOIN facture f ON f.cmd_id = c.ent_id
                """,
            "avancements_precedents" => $"""
                SELECT coalesce(json_agg(json_build_object('numero', d.ent_numero, 'type', t.tyd_libelle, 'date', d.ent_date,
                         'rang', d.ent_rang_avancement, 'facture', d.ent_avt_presentation = 'P', 'montant_ht', d.ent_total_ht,
                         'montant_tva', d.ent_total_tva, 'montant_ttc', d.ent_total_ttc, 'net', d.ent_net_a_payer,
                         'reste', CASE WHEN d.ent_avt_presentation = 'P' THEN {(reglements ? ResteExigible : "NULL::numeric")} END,
                         'retenue', CASE WHEN d.ent_avt_presentation = 'P' THEN {(reglements ? RetenueDue : "NULL::numeric")} END)
                         ORDER BY d.ent_date, d.ent_id), '[]')::text AS "Value"
                FROM document cur JOIN document d ON d.ent_marche_id = cur.ent_marche_id AND d.ent_id <> cur.ent_id
                JOIN type_document t ON t.tyd_id = d.ent_tyd_id JOIN statut_document s ON s.std_id = d.ent_std_id
                WHERE cur.ent_id = @id AND t.tyd_avancement IN ('S', 'F') AND f_document_valable(d.ent_id, FALSE)
                  AND (d.ent_date, d.ent_id) < (cur.ent_date, cur.ent_id)
                """,
            // Réception de pose (application de terrain, lot 5) : dernière réception de l'ordre, réserves, signataire.
            "reception_pose" => SqlSourceReception,
            // PV de levée des réserves (terrain-suites lot 16) : dernier PV de levée de l'ordre, réserves couvertes.
            SourceLevee => SqlSourceLevee,
            // Intervention SAV (application de terrain, lot 6) : dernier compte rendu de l'ordre, signataire.
            "intervention_sav" => """
                SELECT json_build_object('id', i.isv_id, 'date', i.isv_le, 'constat', i.isv_constat, 'travaux', i.isv_travaux, 'heures', i.isv_heures,
                         'fournitures', coalesce((SELECT jsonb_agg(concat_ws(' ', trim(to_char(p.isp_quantite, 'FM999999990D###'), '.,'), e.ele_unt_stock, coalesce(e.ele_libelle, e.ele_code)) ORDER BY p.isp_ordre)
                                                  FROM intervention_sav_piece p JOIN element e ON e.ele_id = p.isp_ele_id WHERE p.isp_isv_id = i.isv_id), '[]'::jsonb) || i.isv_fournitures,
                         'terminee', i.isv_terminee, 'absent', i.isv_absent, 'signataire', s.sig_nom, 'qualite', s.sig_qualite,
                         'signe_le', to_char(s.sig_le AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI'),
                         'signe', s.sig_image IS NOT NULL, 'signature_id', s.sig_id, 'par', i.isv_cree_par)::text AS "Value"
                FROM intervention_sav i LEFT JOIN signature s ON s.sig_id = i.isv_sig_id
                WHERE i.isv_ent_id = @id ORDER BY i.isv_id DESC LIMIT 1
                """,
            _ => null,
        };
        if (sql is null) return null;
        var json = await db.Database.SqlQueryRaw<string>(sql, new NpgsqlParameter("id", id)).FirstAsync(ct);
        return JsonNode.Parse(json);
    }

    private sealed record LigneMarcheEdition(int Id, string Code, string? Libelle, string Sens, string Nature, decimal? MontantHt, decimal? MontantAgree, string? Garantie,
        bool Autoliquidation, decimal? RetenuePct, DateOnly? Date, DateOnly? Debut, DateOnly? Fin, long? TiersId, long? ClientId, string? Chantier, string? ChantierLibelle,
        string? ChantierAdresse, string? VenteCode, string? VenteLibelle, decimal? VenteMontant);
    private sealed record CommandeEdition(string? Numero, DateOnly? Date, string? Objet, string Role, int Rang, decimal MontantHt);

    /// <summary>
    /// Source annexe des éditions d'un marché de sous-traitance (fiche marché : DC4, acte spécial, contrat, ordre de
    /// service ; ANALYSE-MODULE-SOUS-TRAITANCE.md ST17, ST29) : marché, sous-traitant et maître d'ouvrage (client du marché
    /// de vente lié, sinon du chantier) en coordonnées de l'annuaire, chantier, marché de vente, commandes validées.
    /// </summary>
    private static async Task<JsonNode?> MarcheSousTraitanceAsync(LogiBtpContext db, JsonObject donnees, CancellationToken ct)
    {
        if (donnees["fiche"]?["type"]?.GetValue<string>() != TypesFiche.Marche || !int.TryParse(donnees["fiche"]?["id"]?.ToString(), out var id)) return null;
        var m = await db.Database.SqlQueryRaw<LigneMarcheEdition>("""
            SELECT m.mar_id AS id, m.mar_code AS code, m.mar_libelle AS libelle, m.mar_sens AS sens, m.mar_nature AS nature, m.mar_montant_ht AS montant_ht,
                   m.mar_montant_agree AS montant_agree, m.mar_garantie AS garantie, m.mar_autoliquidation AS autoliquidation, m.mar_retenue_pct AS retenue_pct,
                   m.mar_date AS date, m.mar_debut_contractuel AS debut, m.mar_fin_contractuelle AS fin, m.mar_tiers_id AS tiers_id,
                   coalesce(v.mar_tiers_id, c.cha_tiers_id) AS client_id, c.cha_code AS chantier, c.cha_libelle AS chantier_libelle,
                   nullif(concat_ws(' ', c.cha_adresse, c.cha_code_postal, c.cha_ville), '') AS chantier_adresse,
                   v.mar_code AS vente_code, v.mar_libelle AS vente_libelle, v.mar_montant_ht AS vente_montant
            FROM marche m LEFT JOIN chantier c ON c.cha_id = m.mar_cha_id LEFT JOIN marche v ON v.mar_id = m.mar_marche_vente_id
            WHERE m.mar_id = @id
            """, new NpgsqlParameter("id", id)).FirstOrDefaultAsync(ct);
        if (m is null) return null;
        var commandes = await db.Database.SqlQueryRaw<CommandeEdition>("""
            SELECT d.ent_numero AS numero, d.ent_date AS date, d.ent_objet AS objet, x.mdo_role AS role, x.mdo_rang AS rang, coalesce(d.ent_total_ht, 0) AS montant_ht
            FROM marche_document x JOIN document d ON d.ent_id = x.mdo_ent_id WHERE x.mdo_mar_id = @id AND d.ent_verrouille ORDER BY x.mdo_rang
            """, new NpgsqlParameter("id", id)).ToListAsync(ct);
        async Task<JsonObject?> Tiers(long? per)
        {
            if (per is not long p || await ContactsDocument.Instantane(db, p, null, ct) is not { } j) return null;
            var o = JsonNode.Parse(j.RootElement.GetRawText())!.AsObject();
            o["adresse"] = SourceDocumentEdition.LignesAdresse(o["adresse"]);
            return o;
        }
        var garanties = new Dictionary<string, string>
        {
            ["PAIEMENT_DIRECT"] = "Paiement direct par le maître d'ouvrage", ["DELEGATION"] = "Délégation de paiement", ["CAUTION"] = "Caution personnelle et solidaire", ["AUCUNE"] = "Aucune",
        };
        return new JsonObject
        {
            ["marche"] = new JsonObject
            {
                ["code"] = m.Code, ["libelle"] = m.Libelle, ["public"] = m.Nature == "U", ["nature"] = m.Nature == "U" ? "Marché public" : "Marché privé",
                ["montant_ht"] = m.MontantHt, ["montant_agree"] = m.MontantAgree, ["garantie"] = m.Garantie, ["garantie_libelle"] = m.Garantie is { } g && garanties.TryGetValue(g, out var gl) ? gl : null,
                ["paiement_direct"] = m.Garantie == "PAIEMENT_DIRECT", ["autoliquidation"] = m.Autoliquidation, ["retenue_pct"] = m.RetenuePct,
                ["date"] = m.Date?.ToString("yyyy-MM-dd"), ["debut"] = m.Debut?.ToString("yyyy-MM-dd"), ["fin"] = m.Fin?.ToString("yyyy-MM-dd"),
            },
            ["sous_traitant"] = await Tiers(m.TiersId),
            ["maitre_ouvrage"] = await Tiers(m.ClientId),
            ["chantier"] = new JsonObject { ["code"] = m.Chantier, ["libelle"] = m.ChantierLibelle, ["adresse"] = m.ChantierAdresse },
            ["marche_vente"] = m.VenteCode is null ? null : new JsonObject { ["code"] = m.VenteCode, ["libelle"] = m.VenteLibelle, ["montant_ht"] = m.VenteMontant },
            ["commandes"] = new JsonArray(commandes.Select(c => (JsonNode?)new JsonObject
            {
                ["numero"] = c.Numero, ["date"] = c.Date?.ToString("yyyy-MM-dd"), ["objet"] = c.Objet, ["role"] = c.Role, ["rang"] = c.Rang, ["montant_ht"] = c.MontantHt,
            }).ToArray()),
        };
    }

    /// <summary>
    /// Reste exigible d'une pièce d (alias) : échéances hors retenue de garantie (sans échéancier : net à payer) moins leurs
    /// pointages (module Règlements), au signe de la pièce (pointages négatifs d'un avoir : f_signe_reglement, db/306).
    /// </summary>
    private const string ResteExigible =
        "CASE WHEN EXISTS (SELECT 1 FROM document_echeance e WHERE e.ech_ent_id = d.ent_id) " +
        "THEN coalesce((SELECT sum(e.ech_montant) FROM document_echeance e WHERE e.ech_ent_id = d.ent_id AND e.ech_nature <> 'RETENUE'), 0) " +
        "ELSE d.ent_net_a_payer END - f_signe_reglement(d.ent_id) * coalesce((SELECT sum(p.poi_montant) FROM document_echeance e " +
        "JOIN pointage p ON p.poi_echeance_id = e.ech_id WHERE e.ech_ent_id = d.ent_id AND e.ech_nature <> 'RETENUE'), 0)";

    /// <summary>Retenue de garantie encore due d'une pièce d : échéances RETENUE moins leurs pointages, au signe de la pièce.</summary>
    private const string RetenueDue =
        "coalesce((SELECT sum(e.ech_montant) FROM document_echeance e WHERE e.ech_ent_id = d.ent_id AND e.ech_nature = 'RETENUE'), 0) " +
        "- f_signe_reglement(d.ent_id) * coalesce((SELECT sum(p.poi_montant) FROM document_echeance e " +
        "JOIN pointage p ON p.poi_echeance_id = e.ech_id WHERE e.ech_ent_id = d.ent_id AND e.ech_nature = 'RETENUE'), 0)";

    /// <summary>Module Règlements installé dans la base courante (table pointage) : il est facultatif.</summary>
    private static async Task<bool> ReglementsInstalles(LogiBtpContext db, CancellationToken ct) =>
        await db.Database.SqlQueryRaw<bool>("SELECT to_regclass('pointage') IS NOT NULL AS \"Value\"").FirstAsync(ct);

    /// <summary>Dernière édition rangée d'un élément de la GED (catégorie edition, non supprimée) et sa version courante.</summary>
    private static async Task<EditionRangee?> DerniereEditionGed(IServiceProvider services, string type, string element, CancellationToken ct)
    {
        var ged = services.GetRequiredService<GedDbContext>();
        var doc = await ged.Documents.AsNoTracking()
            .Where(x => x.DgeCategorie == CategoriesGed.Edition && x.DgeTypeElement == type && x.DgeIdElement == element && !x.DgeSupprime)
            .OrderByDescending(x => x.DgeCreeLe).ThenByDescending(x => x.DgeId).FirstOrDefaultAsync(ct);
        if (doc is null) return null;
        var version = await ged.Versions.AsNoTracking().Where(v => v.VgeDocument == doc.DgeId).OrderByDescending(v => v.VgeNumero).FirstAsync(ct);
        return new EditionRangee(doc.DgeId, version.VgeId, doc.DgeCreeLe, doc.DgeTitre);
    }

    public override async Task ApresImpressionAsync(IServiceProvider services, DemandeEdition demande, string modele, string? presentation, Utilisateur u, CancellationToken ct)
    {
        // Rapport interne (ventilation des frais annexes) : le modèle de la pièce reste le dernier modèle imprimé.
        if (demande.Source != "document" || modele == ModelesEdition.FraisAnnexes || !long.TryParse(demande.Id, out var id)) return;
        var db = services.GetRequiredService<LogiBtpContext>();
        var json = new JsonObject { ["modele"] = modele, ["presentation"] = presentation }.ToJsonString();
        await db.Database.ExecuteSqlRawAsync("UPDATE document SET ent_modele_edition = @m::jsonb WHERE ent_id = @id",
            [new NpgsqlParameter("m", json), new NpgsqlParameter("id", id)], ct);
    }
}

/// <summary>
/// Source d'édition « document » : pièce calculée par le moteur du serveur (structure du pied, TVA, libellés affichés
/// ou figés), lignes imprimées (sans les lignes « ne pas imprimer » ni les tranches de frais annexes, Q4 / § 15.3 :
/// une ligne non imprimée reste comptée dans les totaux), coordonnées figées du document, société et mentions.
/// </summary>
public static class SourceDocumentEdition
{
    private static readonly Dictionary<string, string> LibellesPied = new()
    {
        ["TOTAL_HT"] = "Total HT", ["HT_NET"] = "Total HT net", ["TOTAL_TTC"] = "Total TTC", ["SOUS_TOTAL"] = "Sous-total", ["NET"] = "Net à payer",
    };

    // Catégories juridiques INSEE les plus courantes (libellé imprimé de la forme juridique).
    private static readonly Dictionary<string, string> FormesJuridiques = new()
    {
        ["1000"] = "Entrepreneur individuel", ["5499"] = "SARL", ["5498"] = "EURL", ["5710"] = "SAS", ["5720"] = "SASU",
        ["5599"] = "SA", ["5505"] = "SA à directoire", ["5308"] = "SNC", ["6540"] = "SCI", ["9220"] = "Association",
    };

    private const string Complements = """
        SELECT json_build_object(
          'societe', (SELECT json_build_object('per_id', per_id, 'raison_sociale', per_raison_sociale, 'forme_juridique', per_forme_juridique,
                        'capital', per_capital, 'rcs', per_rcs, 'naf', per_naf, 'siret', per_siret, 'tva', per_tva_intra)
                      FROM personne WHERE per_societe_base),
          'redacteur', (SELECT json_build_object('nom', concat_ws(' ', ind_prenom, ind_nom), 'civilite', ind_civilite) FROM individu WHERE ind_id = @red),
          'projet', (SELECT json_build_object('code', prj_code, 'libelle', prj_libelle) FROM projet WHERE prj_id = @prj),
          'affaire', (SELECT json_build_object('code', aff_code, 'libelle', aff_libelle) FROM affaire WHERE aff_id = @aff),
          'chantier', (SELECT json_build_object('code', cha_code, 'libelle', cha_libelle) FROM chantier WHERE cha_id = @cha),
          'marche', (SELECT json_build_object('code', mar_code, 'libelle', mar_libelle, 'montant_ht', mar_montant_ht) FROM marche WHERE mar_id = @mar),
          'condition', (SELECT json_build_object('code', cpa_code, 'libelle', cpa_libelle) FROM condition_paiement WHERE cpa_code = @cpa),
          'echeances', (SELECT coalesce(json_agg(json_build_object('rang', ech_rang, 'date', ech_date, 'montant', ech_montant, 'mode', ech_mode,
                          'nature', ech_nature) ORDER BY ech_rang), '[]') FROM document_echeance WHERE ech_ent_id = @ent),
          'mentions', (SELECT pae_valeur FROM parametre_edition WHERE pae_cle = 'mentions'),
          'statut', (SELECT json_build_object('code', std_code, 'libelle', std_libelle) FROM statut_document WHERE std_id = @std),
          'type', (SELECT json_build_object('code', tyd_code, 'libelle', tyd_libelle, 'famille', tyd_famille, 'avancement', tyd_avancement)
                   FROM type_document WHERE tyd_id = @tyd)
        )::text AS "Value"
        """;

    /// <summary>Société de la base (identité, coordonnées, mentions) pour les sources fiche et liste.</summary>
    public static async Task<JsonObject> Societe(IServiceProvider services, CancellationToken ct)
    {
        var db = services.GetRequiredService<LogiBtpContext>();
        var json = await db.Database.SqlQueryRaw<string>("""
            SELECT coalesce((SELECT json_build_object('per_id', per_id, 'raison_sociale', per_raison_sociale, 'siret', per_siret, 'tva', per_tva_intra)::text
            FROM personne WHERE per_societe_base), '{{}}') AS "Value"
            """).FirstAsync(ct);
        var societe = JsonNode.Parse(json)!.AsObject();
        if (societe["per_id"] is JsonValue p && await ContactsDocument.Instantane(db, p.GetValue<long>(), null, ct) is { } inst)
        {
            var co = JsonNode.Parse(inst.RootElement.GetRawText());
            societe["adresse"] = co?["adresse"] is JsonObject a ? LignesAdresse(a) : new JsonArray();
            societe["telephone"] = co?["telephone"]?.DeepClone();
            societe["courriel"] = co?["email"]?.DeepClone();
        }
        return societe;
    }

    public static async Task<(string? Modele, string? Presentation)?> DernierModele(LogiBtpContext db, long entId, CancellationToken ct)
    {
        var json = await db.Database.SqlQueryRaw<string>("SELECT coalesce(ent_modele_edition::text, '') AS \"Value\" FROM document WHERE ent_id = @id",
            new NpgsqlParameter("id", entId)).FirstOrDefaultAsync(ct);
        if (string.IsNullOrEmpty(json)) return null;
        var o = JsonNode.Parse(json);
        return (o?["modele"]?.GetValue<string>(), o?["presentation"]?.GetValue<string>());
    }

    public static async Task<JsonObject?> Lire(IServiceProvider services, long id, CancellationToken ct)
    {
        var db = services.GetRequiredService<LogiBtpContext>();
        var service = services.GetRequiredService<DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>>();
        if (!await db.Documents.AnyAsync(d => d.EntId == id, ct)) return null;
        var complet = await service.Charger(id, ct);
        var r = await service.Resultat(complet, ct);
        var d = r.Document;

        var p = new Func<string, object?, NpgsqlParameter>((n, v) => new NpgsqlParameter(n, v ?? DBNull.Value));
        var json = await db.Database.SqlQueryRaw<string>(Complements,
            SqlBtp.P("red", d.EntRedacteurId, NpgsqlDbType.Bigint),
            SqlBtp.P("prj", d.EntProjetId, NpgsqlDbType.Integer),
            SqlBtp.P("aff", d.EntAffaireId, NpgsqlDbType.Integer),
            SqlBtp.P("cha", d.EntChantierId, NpgsqlDbType.Integer),
            SqlBtp.P("mar", d.EntMarcheId, NpgsqlDbType.Integer),
            SqlBtp.P("cpa", d.EntCpaCode, NpgsqlDbType.Varchar),
            new NpgsqlParameter("ent", NpgsqlDbType.Bigint) { Value = id },
            new NpgsqlParameter("std", NpgsqlDbType.Integer) { Value = d.EntStdId },
            new NpgsqlParameter("tyd", NpgsqlDbType.Integer) { Value = d.EntTydId }).FirstAsync(ct);
        var c = JsonNode.Parse(json)!.AsObject();
        var type = c["type"]?.AsObject() ?? new JsonObject();
        var famille = type["famille"]?.GetValue<string>() ?? "V";

        // Société : identité, coordonnées (instantané de l'annuaire), mentions.
        var societe = c["societe"]?.DeepClone() as JsonObject ?? new JsonObject();
        if (societe["per_id"] is JsonValue perSociete)
        {
            var instantane = await ContactsDocument.Instantane(db, perSociete.GetValue<long>(), null, ct);
            if (instantane is not null)
            {
                var co = Coordonnees(JsonNode.Parse(instantane.RootElement.GetRawText()));
                societe["adresse"] = co?["adresse"]?.DeepClone();
                societe["telephone"] = co?["telephone"]?.DeepClone();
                societe["courriel"] = co?["courriel"]?.DeepClone();
            }
        }
        var forme = societe["forme_juridique"]?.GetValue<string>();
        if (forme is not null) societe["forme_juridique"] = FormesJuridiques.GetValueOrDefault(forme, forme);
        societe["capital"] = societe["capital"] is JsonValue cap && cap.TryGetValue<decimal>(out var capital)
            ? $"{Milliers(capital)} €" : null;
        societe["mentions"] = c["mentions"]?.DeepClone() ?? new JsonObject();

        // Coordonnées figées du document, sinon l'annuaire (comme l'entête, lot F).
        var client = d.EntContactClient is not null ? JsonNode.Parse(d.EntContactClient.RootElement.GetRawText()) : null;
        if (client is null && ContactsDocument.Source(d, "CLIENT", famille) is var (perId, indId))
        {
            var inst = await ContactsDocument.Instantane(db, perId, indId, ct);
            client = inst is null ? null : JsonNode.Parse(inst.RootElement.GetRawText());
        }
        var payeur = d.EntContactPayeur is not null ? JsonNode.Parse(d.EntContactPayeur.RootElement.GetRawText()) : null;
        var adresseTravaux = d.EntAdresseLivraison is not null ? JsonNode.Parse(d.EntAdresseLivraison.RootElement.GetRawText())?.AsObject() : null;
        if (adresseTravaux is not null) adresseTravaux["adresse"] = LignesAdresse(adresseTravaux["adresse"]);

        var document = Objet(d);
        var lignes = r.Lignes.ToDictionary(l => l.LigId);
        // Styles des lignes (plan fiches-lignes-documents, lot 7) : style résolu de chaque ligne, comme à l'écran.
        var typeDoc = await db.TypesDocument.AsNoTracking().FirstAsync(t => t.TydId == d.EntTydId, ct);
        var contexteStyles = await new AffichageDocumentService<DocumentBtp, DocumentLigneBtp>(db).ContexteStyles(typeDoc, d.EntStylesLignes, ct);
        var styles = StylesLignes.Resolus(r.Lignes, contexteStyles);
        // Description technique des éléments de bibliothèque appelés par les lignes (lot 7, A18f).
        var elements = r.Lignes.Where(l => l.LigArtId is not null).Select(l => l.LigArtId!.Value).Distinct().ToArray();
        var descriptions = elements.Length == 0 ? new Dictionary<long, string>()
            : (await db.Database.SqlQuery<DescriptionSql>($"SELECT ele_id AS id, ele_description_html AS html FROM element WHERE ele_id = ANY({elements}) AND ele_description_html IS NOT NULL")
                .ToListAsync(ct)).ToDictionary(x => x.Id, x => x.Html);
        var resultat = new JsonObject
        {
            ["societe"] = societe,
            ["document"] = new JsonObject
            {
                ["id"] = d.EntId, ["numero"] = d.EntNumero, ["date"] = d.EntDate.ToString("yyyy-MM-dd"), ["objet"] = d.EntObjet,
                ["notre_reference"] = d.EntNotreReference, ["reference_externe"] = d.EntReferenceExterne, ["date_externe"] = document["ent_date_externe"]?.DeepClone(),
                ["validite_jours"] = d.EntValiditeJours, ["date_validite"] = d.EntDateValidite?.ToString("yyyy-MM-dd"),
                ["type"] = type.DeepClone(), ["statut"] = c["statut"]?.DeepClone(), ["verrouille"] = d.EntVerrouille, ["indice"] = d.EntIndice,
                ["devise"] = d.EntDevise, ["nature_avoir"] = d.EntNatureAvoir, ["mode_reglement"] = d.EntModeReglement,
                ["condition"] = c["condition"]?.DeepClone(),
                ["acompte_prevu"] = Acomptes.MontantPrevu(d.EntAcompteSaisie, d.EntAcompteValeur, d.EntTotalHt) is not decimal acompte ? null : new JsonObject
                {
                    ["pourcentage"] = d.EntAcompteSaisie == Acomptes.Pourcentage ? d.EntAcompteValeur : null, ["montant"] = acompte,
                },
                ["avancement"] = d.EntAvtPresentation is null ? null : new JsonObject
                {
                    ["presentation"] = d.EntAvtPresentation, ["rang"] = d.EntRangAvancement,
                    ["pied"] = await PiedAvancement(db, d, c["marche"]?["montant_ht"]?.GetValue<decimal?>(), ct),
                },
                ["situation"] = r.Situation is null ? null : new JsonObject { ["precedent"] = r.Situation.Precedent, ["periode"] = r.Situation.Periode },
                ["entete"] = document,
            },
            ["client"] = Coordonnees(client),
            ["payeur"] = Coordonnees(payeur),
            ["adresse_travaux"] = adresseTravaux,
            ["redacteur"] = c["redacteur"]?.DeepClone(),
            ["rattachement"] = new JsonObject { ["projet"] = c["projet"]?.DeepClone(), ["affaire"] = c["affaire"]?.DeepClone(), ["chantier"] = c["chantier"]?.DeepClone(), ["marche"] = c["marche"]?.DeepClone() },
            ["intervenants"] = d.EntIntervenants is null ? new JsonArray() : JsonNode.Parse(d.EntIntervenants.RootElement.GetRawText()),
            ["lignes"] = LignesImprimees(r, lignes, descriptions,
                await LotsStockBtp.LotsLignesAsync(db, d.EntId, r.Lignes.Select(l => (l.LigId, l.LigProprietes)), ct), styles),
            ["pied"] = Pied(r.Pied, r, lignes),
            ["variables"] = VariablesDocument(r),
            ["tva"] = new JsonArray(r.Tva.Select(t => (JsonNode?)new JsonObject
            {
                ["code"] = t.TvaCode, ["taux"] = t.TvaTaux, ["base"] = t.TvaBaseHt, ["montant"] = t.TvaMontantNet, ["mention"] = t.TvaMention, ["categorie"] = t.TvaCategorie,
            }).ToArray()),
            ["totaux"] = new JsonObject { ["ht"] = d.EntTotalHt, ["tva"] = d.EntTotalTva, ["ttc"] = d.EntTotalTtc, ["net"] = d.EntNetAPayer },
            ["echeances"] = c["echeances"]?.DeepClone() ?? new JsonArray(),
            ["textes"] = new JsonObject { ["intro"] = document["ent_texte_intro"]?.DeepClone(), ["fin"] = document["ent_texte_fin"]?.DeepClone() },
        };
        // Zones supplémentaires d'entête (plan fiches-lignes-documents, lot 12) : document.x_…
        await AjouterZonesAsync(db, services.GetRequiredService<ZonesEnteteDocument<DocumentBtp, DocumentLigneBtp>>(), (JsonObject)resultat["document"]!, d.EntId, typeDoc.TydFamille, typeDoc.TydCode, ct);
        // Imputations d'avoirs (module Règlements, facultatif ; décision du 31/10/2026) : sur une facture, les avoirs imputés ;
        // sur un avoir, les factures sur lesquelles il est imputé ; montant pointé sur l'échéance de ce document, au signe de la
        // pièce (positif sur un avoir : f_signe_reglement, db/306).
        resultat["imputations"] = new JsonArray();
        if (await db.Database.SqlQueryRaw<bool>("SELECT to_regclass('pointage') IS NOT NULL AS \"Value\"").FirstAsync(ct))
        {
            var imputations = JsonNode.Parse(await db.Database.SqlQueryRaw<string>("""
                SELECT coalesce(json_agg(json_build_object('piece', o.ent_numero, 'type', t.tyd_libelle, 'date', r.reg_date, 'montant', p.poi_montant * f_signe_reglement(e.ech_ent_id))
                         ORDER BY r.reg_date, p.poi_id), '[]')::text AS "Value"
                FROM document_echeance e
                JOIN pointage p ON p.poi_echeance_id = e.ech_id
                JOIN reglement r ON r.reg_id = p.poi_reg_id AND r.reg_mode = 'IMPUTATION'
                JOIN LATERAL (SELECT q.poi_echeance_id FROM pointage q JOIN document_echeance x ON x.ech_id = q.poi_echeance_id
                              WHERE q.poi_reg_id = r.reg_id AND x.ech_ent_id <> e.ech_ent_id ORDER BY q.poi_id LIMIT 1) q ON true
                JOIN document_echeance eo ON eo.ech_id = q.poi_echeance_id
                JOIN document o ON o.ent_id = eo.ech_ent_id JOIN type_document t ON t.tyd_id = o.ent_tyd_id
                WHERE e.ech_ent_id = @id
                """, new NpgsqlParameter("id", d.EntId)).FirstAsync(ct))!.AsArray();
            resultat["imputations"] = imputations;
            var impute = imputations.Sum(x => x!["montant"]!.GetValue<decimal>());
            ((JsonObject)resultat["totaux"]!)["reste_imputation"] = imputations.Count == 0 ? null : JsonValue.Create(d.EntNetAPayer - impute);
        }
        // Reçu d'acompte : règlements pointés, un reçu constate l'encaissement à sa date (B1226B-M53).
        resultat["encaissements"] = typeDoc.TydCode == TypesDocument.VRecuAcompte && await db.Database.SqlQueryRaw<bool>("SELECT to_regclass('pointage') IS NOT NULL AS \"Value\"").FirstAsync(ct)
            ? JsonNode.Parse(await db.Database.SqlQueryRaw<string>("""
                SELECT coalesce(json_agg(json_build_object('date', r.reg_date, 'mode', r.reg_mode, 'montant', p.poi_montant) ORDER BY r.reg_date, p.poi_id), '[]')::text AS "Value"
                FROM document_echeance e JOIN pointage p ON p.poi_echeance_id = e.ech_id JOIN reglement r ON r.reg_id = p.poi_reg_id WHERE e.ech_ent_id = @id
                """, new NpgsqlParameter("id", d.EntId)).FirstAsync(ct))
            : new JsonArray();
        // Demande d'acompte : échéance proposée selon la condition de paiement, sans échéancier à régler (la pièce de
        // l'acompte porte le sien) (B1226B-M50).
        if (typeDoc.TydCode == TypesDocument.VDemandeAcompte && resultat["echeances"]!.AsArray().Count == 0)
        {
            resultat["echeances"] = new JsonArray((await services.GetRequiredService<EcheancierDocument<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>>().Proposer(d, typeDoc, ct))
                .Select(e => (JsonNode?)new JsonObject { ["rang"] = e.Rang, ["date"] = e.Date?.ToString("yyyy-MM-dd"), ["montant"] = e.Montant, ["mode"] = e.Mode, ["nature"] = e.Nature }).ToArray());
        }
        // Rapport de ventilation des frais annexes (modèle interne FRAIS_ANNEXES) : vide sans tranche de frais.
        resultat["frais_annexes"] = r is ResultatCalcul rc && rc.FraisAnnexes.Count > 0 ? await FraisAnnexesAsync(db, rc, lignes, ct) : null;
        // Révision des prix du marché (lots G1, G3) : détail figé à la validation ; vide sans révision.
        resultat["revision"] = d.EntMarcheId is int marcheRevision ? await RevisionPrix.EditionAsync(db, d.EntId, marcheRevision, ct) : null;
        // Ordre (module Exécution, E47) : étapes dans l'ordre (dates prévisionnelles, validation, contrôle, ressource).
        if (famille == FamillesDocument.Execution)
        {
            resultat["etapes"] = JsonNode.Parse(await db.Database.SqlQueryRaw<string>("""
                SELECT coalesce(json_agg(json_build_object('code', e.ore_code, 'libelle', e.ore_libelle, 'nature', e.ore_nature,
                         'date_obligatoire', e.ore_date_obligatoire, 'prevu_le', e.ore_prevu_le, 'valide_le', e.ore_valide_le, 'valide_par', e.ore_valide_par,
                         'controle', e.ore_controle, 'controle_le', e.ore_controle_le, 'controle_par', e.ore_controle_par,
                         'ressource', coalesce(e.ore_ressource, d.ent_ressource) ->> 'libelle', 'commentaire', e.ore_commentaire) ORDER BY e.ore_ordre), '[]')::text AS "Value"
                FROM exe_ordre_etape e JOIN document d ON d.ent_id = e.ore_ordre_id WHERE e.ore_ordre_id = @id
                """, new NpgsqlParameter("id", d.EntId)).FirstAsync(ct));
        }
        return resultat;
    }

    /// <summary>
    /// Pièces d'avancement déjà facturées avant le document (comme le bloc de déduction de l'entête) : figées à la
    /// validation (document_deduction), sinon factures et avoirs d'avancement validés non annulés du marché et reprises
    /// d'avancement, de numéro de situation inférieur.
    /// </summary>
    private const string SqlPiedAvancement = """
        WITH cur AS (SELECT * FROM document WHERE ent_id = @id),
        prec AS (
            SELECT k.ded_deduit_ent_id AS ent_id FROM document_deduction k WHERE k.ded_ent_id = @id
            UNION
            SELECT x.ent_id FROM cur d JOIN document x ON x.ent_marche_id = d.ent_marche_id AND x.ent_id <> d.ent_id
            JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id
            WHERE NOT EXISTS (SELECT 1 FROM document_deduction WHERE ded_ent_id = @id) AND f_document_valable(x.ent_id, FALSE)
              AND (x.ent_avt_presentation = 'P' OR tx.tyd_avancement = 'R')
              AND (x.ent_rang_avancement IS NULL OR d.ent_rang_avancement IS NULL OR x.ent_rang_avancement < d.ent_rang_avancement))
        SELECT json_build_object('ht', coalesce(sum(b.ht), 0), 'tva', coalesce(sum(b.tva), 0), 'ttc', coalesce(sum(b.ttc), 0),
                 'acompte', coalesce(sum(x.ent_total_ttc - b.ttc), 0), 'net', coalesce(sum(x.ent_net_a_payer), 0), 'nombre', count(*),
                 'piece', (SELECT json_build_object('ht', c.ht, 'tva', c.tva, 'ttc', c.ttc) FROM f_document_avant_acompte(@id) c))::text AS "Value"
        FROM prec p JOIN document x ON x.ent_id = p.ent_id CROSS JOIN LATERAL f_document_avant_acompte(x.ent_id) b
        """;

    /// <summary>
    /// Pied d'avancement (factures et situations) : pour le total HT, la TVA, le total TTC et le net à payer, cumul
    /// précédent (pièces déjà facturées), période et cumul. Facture d'avancement (présentation P) : période = la pièce,
    /// cumul = précédent + période ; situation (C) : cumul = la pièce, période = cumul − précédent (reste à facturer).
    /// Pourcentage facturé : cumul HT / montant HT du marché. HT, TVA et TTC sont ceux des travaux, avant la déduction HT des
    /// acomptes (B1226B-B3 : la période d'une situation retirait un facturé net d'acompte) ; l'acompte déduit d'une facture a
    /// sa ligne ; une situation n'a ni net à payer ni retenue (Q9).
    /// </summary>
    private static async Task<JsonObject?> PiedAvancement(LogiBtpContext db, DocumentBtp d, decimal? montantMarche, CancellationToken ct)
    {
        if (d.EntAvtPresentation is not ("P" or "C") || d.EntMarcheId is null) return null;
        var json = await db.Database.SqlQueryRaw<string>(SqlPiedAvancement, new NpgsqlParameter("id", d.EntId)).FirstAsync(ct);
        var prec = JsonNode.Parse(json)!.AsObject();
        decimal P(string k) => prec[k]?.GetValue<decimal>() ?? 0;
        var facture = d.EntAvtPresentation == "P";
        var lignes = new JsonArray();
        decimal cumulHt = 0;
        decimal Piece(string k) => prec["piece"]?[k]?.GetValue<decimal>() ?? 0;
        var acompte = d.EntTotalTtc - Piece("ttc");
        foreach (var (cle, libelle, piece) in new[] { ("ht", "Total HT", Piece("ht")), ("tva", "TVA", Piece("tva")), ("ttc", "Total TTC", Piece("ttc")),
                     ("acompte", "Acompte déduit (TTC)", acompte), ("net", "Net à payer", d.EntNetAPayer) })
        {
            var precedent = P(cle);
            if ((cle == "net" && !facture) || (cle == "acompte" && (!facture || (piece == 0 && precedent == 0)))) continue;
            var periode = facture ? piece : piece - precedent;
            var cumul = facture ? precedent + piece : piece;
            if (cle == "ht") cumulHt = cumul;
            lignes.Add(new JsonObject { ["cle"] = cle, ["libelle"] = libelle, ["precedent"] = precedent, ["periode"] = periode, ["cumul"] = cumul });
        }
        return new JsonObject
        {
            ["lignes"] = lignes, ["nombre_precedents"] = prec["nombre"]?.DeepClone(), ["marche_ht"] = montantMarche,
            ["pct_facture"] = montantMarche is decimal m && m != 0 ? Math.Round(cumulHt * 100 / m, 2, MidpointRounding.AwayFromZero) : null,
        };
    }

    /// <summary>Montant avec séparateur de milliers (espace insécable fine) et décimales utiles (sans globalisation).</summary>
    private static string Milliers(decimal v)
    {
        var s = ArrondiCalcul.FormatNombre(v);
        var signe = s.StartsWith('-') ? "-" : "";
        var parties = s.TrimStart('-').Split(',', '.');
        var ent = parties[0];
        var groupes = new List<string>();
        for (var i = ent.Length; i > 0; i -= 3) groupes.Insert(0, ent[Math.Max(0, i - 3)..i]);
        return signe + string.Join(' ', groupes) + (parties.Length > 1 ? "," + parties[1] : "");
    }

    /// <summary>Entête sérialisé avec les noms du DDL (ent_*), pour les champs non repris ailleurs.</summary>
    private static JsonObject Objet(DocumentBtp d)
    {
        var o = JsonSerializer.SerializeToNode(d, JsonCalcul.Options)!.AsObject();
        foreach (var cle in new[] { "ent_intervenants", "ent_contact_client", "ent_contact_payeur", "ent_num_format" }) o.Remove(cle);
        return o;
    }

    private const string SqlSociete = """
        SELECT coalesce((SELECT json_build_object('per_id', per_id, 'raison_sociale', per_raison_sociale, 'forme_juridique', per_forme_juridique,
                 'capital', per_capital, 'rcs', per_rcs, 'naf', per_naf, 'siret', per_siret, 'tva', per_tva_intra,
                 'mentions', (SELECT pae_valeur FROM parametre_edition WHERE pae_cle = 'mentions'))::text
               FROM personne WHERE per_societe_base), '{{}}') AS "Value"
        """;

    /// <summary>
    /// Société au format de la source « document » (identité, forme juridique et capital imprimables, coordonnées de
    /// l'annuaire, mentions de Paramètres › Éditions) : pour les sources qui citent les mentions (lettres de relance).
    /// </summary>
    public static async Task<JsonObject> SocieteComplete(DbContext db, CancellationToken ct)
    {
        var societe = JsonNode.Parse(await db.Database.SqlQueryRaw<string>(SqlSociete).FirstAsync(ct))!.AsObject();
        if (societe["per_id"] is JsonValue p && await ContactsDocument.Instantane(db, p.GetValue<long>(), null, ct) is { } inst)
        {
            var co = Coordonnees(JsonNode.Parse(inst.RootElement.GetRawText()));
            societe["adresse"] = co?["adresse"]?.DeepClone();
            societe["telephone"] = co?["telephone"]?.DeepClone();
            societe["courriel"] = co?["courriel"]?.DeepClone();
        }
        if (societe["forme_juridique"]?.GetValue<string>() is { } forme) societe["forme_juridique"] = FormesJuridiques.GetValueOrDefault(forme, forme);
        societe["capital"] = societe["capital"] is JsonValue cap && cap.TryGetValue<decimal>(out var capital) ? $"{Milliers(capital)} €" : null;
        if (societe["mentions"] is not JsonObject) societe["mentions"] = new JsonObject();
        return societe;
    }

    /// <summary>Coordonnées d'un tiers (et d'un contact) relevées dans l'annuaire, au format des éditions ; null si inconnu.</summary>
    public static async Task<JsonObject?> CoordonneesAnnuaire(DbContext db, long perId, long? indId, CancellationToken ct)
    {
        using var inst = await ContactsDocument.Instantane(db, perId, indId, ct);
        return inst is null ? null : Coordonnees(JsonNode.Parse(inst.RootElement.GetRawText()));
    }

    /// <summary>Coordonnées d'un instantané (ContactsDocument) au format des éditions : nom, contact, lignes d'adresse.</summary>
    private static JsonObject? Coordonnees(JsonNode? i)
    {
        if (i is not JsonObject o) return null;
        return new JsonObject
        {
            ["nom"] = o["raison_sociale"]?.DeepClone(), ["code"] = o["code"]?.DeepClone(), ["contact"] = o["contact"]?["nom"]?.DeepClone(),
            ["adresse"] = LignesAdresse(o["adresse"]), ["courriel"] = (o["email"] ?? o["courriel"])?.DeepClone(), ["telephone"] = o["telephone"]?.DeepClone(),
            ["siret"] = o["siret"]?.DeepClone(), ["tva"] = (o["tva_intra"] ?? o["tva"])?.DeepClone(),
        };
    }

    /// <summary>Adresse en lignes imprimables (vides retirées ; code postal et ville sur une ligne ; pays hors France).</summary>
    public static JsonArray LignesAdresse(JsonNode? a)
    {
        var res = new JsonArray();
        if (a is JsonArray dejaLignes) { foreach (var x in dejaLignes) if (x is not null) res.Add(x.DeepClone()); return res; }
        if (a is JsonValue v && v.TryGetValue<string>(out var texte)) { foreach (var l in texte.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)) res.Add(l); return res; }
        if (a is not JsonObject o) return res;
        string? S(string k) => o[k] is JsonValue x && x.TryGetValue<string>(out var s) && !string.IsNullOrWhiteSpace(s) ? s.Trim() : null;
        foreach (var k in new[] { "ligne1", "ligne2", "ligne3" }) if (S(k) is { } l) res.Add(l);
        var ville = string.Join(' ', new[] { S("code_postal"), S("ville") }.Where(x => x is not null));
        if (ville.Length > 0) res.Add(ville);
        if (S("pays") is { } pays && pays is not "FR" and not "France") res.Add(pays);
        return res;
    }

    private static string TypeLigne(short tyl) => tyl switch
    {
        TL.Titre => "TITRE", TL.Ouvrage => "OUVRAGE", TL.Element => "ELEMENT", TL.Texte => "TEXTE", TL.SousTotal => "SOUS_TOTAL",
        TL.Image => "IMAGE", TL.SautPage => "SAUT_PAGE", TL.PiedHt => "PIED_HT", TL.PiedTtc => "PIED_TTC", TL.Tva => "TVA", TL.Section => "SECTION", _ => tyl.ToString(),
    };

    /// <summary>
    /// Lignes imprimées dans l'ordre d'affichage (arbre parcouru en profondeur) avec niveau, type, numéro et indicateurs
    /// (composante, option, pour mémoire, comptée dans le total) ; pied d'une section (lot 4) inséré à la fin de la section.
    /// </summary>
    private sealed record DescriptionSql(long Id, string Html);

    internal static JsonArray LignesImprimees(ResultatDocument<DocumentBtp, DocumentLigneBtp> r, Dictionary<long, DocumentLigneBtp> parId,
        IReadOnlyDictionary<long, string>? descriptions = null, IReadOnlyDictionary<long, JsonArray>? lots = null,
        IReadOnlyDictionary<long, StyleLigne>? styles = null)
    {
        var enfants = r.Lignes.GroupBy(l => l.LigParentId ?? 0).ToDictionary(g => g.Key, g => g.OrderBy(l => l.LigOrdre).ToList());
        var piedsSections = r.PiedsSections.ToDictionary(p => p.LigId, p => p.Pied);
        var res = new JsonArray();
        // Situations et factures d'avancement : marché, cumul, précédent et période des titres, sections et sous-totaux.
        var presentation = r.Document.EntAvtPresentation;
        var avancement = presentation is "P" or "C";
        var totalisees = avancement ? LignesTotalisees(r.Lignes) : [];
        void Visiter(long parent, int niveau, string typePrixHerite, bool composante)
        {
            foreach (var l in enfants.GetValueOrDefault(parent) ?? [])
            {
                if (TL.EstPied(l)) continue;
                var typePrix = l.LigTypePrix is { Length: > 0 } tp && tp != "V" ? tp : typePrixHerite;
                if (typePrix == "F") continue; // tranche de frais annexes : jamais imprimée, ni sa descendance
                var type = TypeLigne(l.LigTylId);
                // Tranche à quantité (plan metres-tranches-document, lot 6) : quantité et PU pour une unité imprimés quand
                // la quantité n'est pas 1.
                var qteTranche = l.LigTylId == TL.Titre && l.LigQteVendue is decimal qt && qt != 1 ? qt : (decimal?)null;
                if (!l.LigIsNonEditee)
                {
                    var avt = MontantsLigne(l, presentation);
                    var o = new JsonObject
                    {
                        ["lig_id"] = l.LigId, ["type"] = type, ["niveau"] = niveau, ["numero"] = l.LigNumerotation, ["code"] = l.LigCode,
                        ["libelle_html"] = l.LigLibelleAffiche ?? l.LigLibelleHtml, ["libelle"] = l.LigLibelleBrut,
                        ["libelle_style_html"] = l.LigLibelleAffiche ?? l.LigLibelleHtml,
                        // Quantité vendue (calculée : métré, formule, perte) et non la saisie, à 1 ou vide sur une ligne au métré (B1226A-B2).
                        ["qte"] = l.LigTylId == TL.Titre ? qteTranche : l.LigQteVendue ?? l.LigQte, ["unite"] = l.LigUntCode,
                        ["pu"] = l.LigTylId == TL.Titre ? (qteTranche is null ? null : l.LigPv) : l.LigPvRemise ?? l.LigPv,
                        ["pu_brut"] = l.LigTylId == TL.Titre ? (qteTranche is null ? null : l.LigPv) : l.LigPv,
                        ["qte_tranche"] = qteTranche,
                        ["remise_pct"] = l.LigCoefRemise is decimal cr && cr != 1 ? (1 - cr) * 100 : null,
                        ["montant"] = l.LigMontantHt, ["taux_tva"] = l.LigTauxTva, ["type_prix"] = typePrix,
                        ["option"] = typePrix == "O", ["pour_memoire"] = typePrix == "M", ["variante"] = l.LigVarianteDeId is not null,
                        ["composante"] = composante, ["tranche"] = TL.EstTranche(l),
                        ["compte_total"] = !composante && TL.EstChiffree(l) && typePrix == "V",
                        ["avt_pct"] = l.LigAvtPct, ["avt_qte_cumul"] = l.LigAvtQteCumul, ["avt_montant_cumul"] = l.LigAvtMontantCumul,
                        ["avt_montant_precedent"] = l.LigAvtMontantPrecedent, ["avt_pct_precedent"] = l.LigAvtPctPrecedent,
                        ["avt_montant_periode"] = avt.Periode,
                        ["avt_qte_marche"] = l.LigAvtQteMarche, ["avt_montant_marche"] = l.LigAvtMontantMarche,
                        ["description_html"] = l.LigArtId is long art && descriptions?.GetValueOrDefault(art) is { } desc ? desc : null,
                        ["lots"] = lots?.GetValueOrDefault(l.LigId)?.DeepClone(),
                        ["lots_texte"] = LotsStockBtp.TexteLots(lots?.GetValueOrDefault(l.LigId)),
                    };
                    if (styles?.GetValueOrDefault(l.LigId) is { } style) AppliquerStyle(o, style);
                    if (avancement && totalisees.TryGetValue(l.LigId, out var comptees))
                        AppliquerMontants(o, Somme(comptees, presentation));
                    // Sous-total de pied : son montant est le cumul du pied (situation) ou de la période (facture).
                    else if (avancement && l.LigTylId == TL.SousTotal) AppliquerMontantPied(o, presentation);
                    res.Add(o);
                }
                Visiter(l.LigId, niveau + 1, typePrix, composante || l.LigTylId == TL.Ouvrage);
                if (piedsSections.TryGetValue(l.LigId, out var pied))
                    foreach (var e in Pied(pied, r, parId))
                    {
                        var o = e!.AsObject();
                        o["type"] = "PIED";
                        o["niveau"] = niveau + 1;
                        o["libelle_html"] = Html(o["libelle"]?.GetValue<string>());
                        if (avancement)
                        {
                            // Total HT de la section : ses lignes comptées. Les autres postes n'ont qu'un montant.
                            if (o["cle"]?.GetValue<string>() == "TOTAL_HT" && totalisees.TryGetValue(l.LigId, out var duPied))
                                AppliquerMontants(o, Somme(duPied, presentation));
                            else AppliquerMontantPied(o, presentation);
                        }
                        res.Add(o.DeepClone());
                    }
            }
        }
        Visiter(0, 0, "V", false);
        return res;
    }

    /// <summary>Montants d'avancement d'une ligne imprimée.</summary>
    internal sealed record MontantsAvancement(decimal? Marche, decimal? Cumul, decimal? Precedent, decimal? Periode);

    /// <summary>
    /// Montants d'avancement d'une ligne (B1226A-B3) ; période : montant de la ligne sur une facture d'avancement
    /// (présentation P), cumul − précédent sur une situation (présentation C, ligne au cumul).
    /// </summary>
    private static MontantsAvancement MontantsLigne(DocumentLigneBtp l, string? presentation) => new(
        l.LigAvtMontantMarche, l.LigAvtMontantCumul, l.LigAvtMontantPrecedent,
        presentation == "P" ? l.LigMontantHt
            : l.LigAvtMontantCumul is decimal cu ? cu - (l.LigAvtMontantPrecedent ?? 0) : l.LigMontantHt);

    /// <summary>Somme des montants d'avancement des lignes comptées sous un titre, une section ou un sous-total.</summary>
    internal static MontantsAvancement Somme(IReadOnlyCollection<DocumentLigneBtp> lignes, string? presentation)
    {
        var m = lignes.Select(l => MontantsLigne(l, presentation)).ToList();
        return new(m.Sum(x => x.Marche ?? 0), m.Sum(x => x.Cumul ?? 0), m.Sum(x => x.Precedent ?? 0), m.Sum(x => x.Periode ?? 0));
    }

    /// <summary>
    /// Lignes comptées sous chaque titre, section et sous-total (hors sous-total de pied), par identifiant de la ligne de
    /// total ; règles de PasseTotaux du moteur : lignes de prix hors composantes, avec un montant ; hors total (option,
    /// pour mémoire, variante, frais annexes) jusqu'à la tranche exclue pour un titre ou une section, sur toute la
    /// filiation pour un sous-total, qui part du début du corps ou du sous-total désigné. Les lignes non imprimées comptent.
    /// </summary>
    internal static Dictionary<long, List<DocumentLigneBtp>> LignesTotalisees(IReadOnlyList<DocumentLigneBtp> lignes)
    {
        var parId = lignes.ToDictionary(l => l.LigId);
        var enfants = lignes.GroupBy(l => l.LigParentId ?? 0).ToDictionary(g => g.Key, g => g.OrderBy(l => l.LigOrdre).ToList());
        DocumentLigneBtp? Parent(DocumentLigneBtp l) => l.LigParentId is long p ? parId.GetValueOrDefault(p) : null;
        IEnumerable<DocumentLigneBtp> Ancetres(DocumentLigneBtp l) { for (var x = Parent(l); x is not null; x = Parent(x)) yield return x; }
        bool HorsTotal(DocumentLigneBtp l, DocumentLigneBtp? jusqua = null) =>
            Ancetres(l).Prepend(l).TakeWhile(x => x != jusqua).Any(x => x.LigTypePrix != "V");
        bool Comptee(DocumentLigneBtp l) => TL.EstChiffree(l) && l.LigMontantHt is not null && !Ancetres(l).Any(a => a.LigTylId == TL.Ouvrage);
        bool SousTotalPied(DocumentLigneBtp l) =>
            l.LigTylId == TL.SousTotal && (Parent(l) is not { } p || p.LigTylId == TL.Section && Parent(p) is null)
            && (enfants.GetValueOrDefault(l.LigParentId ?? 0) ?? []).TakeWhile(x => x != l).Any(x => TL.EstPied(x));

        var corps = new List<DocumentLigneBtp>();
        void Parcourir(long parent)
        {
            foreach (var l in enfants.GetValueOrDefault(parent) ?? [])
            {
                if (!TL.EstPied(l) && !SousTotalPied(l)) corps.Add(l);
                Parcourir(l.LigId);
            }
        }
        Parcourir(0);

        var res = new Dictionary<long, List<DocumentLigneBtp>>();
        for (var i = 0; i < corps.Count; i++)
        {
            var l = corps[i];
            if (TL.EstTranche(l))
                res[l.LigId] = corps.Skip(i + 1).TakeWhile(x => Ancetres(x).Contains(l)).Where(x => Comptee(x) && !HorsTotal(x, l)).ToList();
            else if (l.LigTylId == TL.SousTotal)
            {
                var debut = 0;
                if (l.LigStDepuisId is long st)
                {
                    var j = corps.FindIndex(x => x.LigId == st);
                    // Sous-total désigné invalide (erreur du moteur) : rien à additionner.
                    debut = j >= 0 && j < i && corps[j].LigTylId == TL.SousTotal ? j + 1 : i;
                }
                res[l.LigId] = corps.Skip(debut).Take(i - debut).Where(x => Comptee(x) && !HorsTotal(x)).ToList();
            }
        }
        return res;
    }

    private static void AppliquerMontants(JsonObject o, MontantsAvancement m)
    {
        o["avt_montant_marche"] = m.Marche;
        o["avt_montant_cumul"] = m.Cumul;
        o["avt_montant_precedent"] = m.Precedent;
        o["avt_montant_periode"] = m.Periode;
    }

    /// <summary>Poste ou sous-total de pied d'une pièce d'avancement : son montant, dans la colonne de sa présentation.</summary>
    private static void AppliquerMontantPied(JsonObject o, string? presentation)
    {
        o["avt_montant_cumul"] = presentation == "C" ? o["montant"]?.DeepClone() : null;
        o["avt_montant_periode"] = presentation == "P" ? o["montant"]?.DeepClone() : null;
    }

    private static readonly System.Text.RegularExpressions.Regex CouleurHexa = new("^#[0-9a-f]{6}\\z", System.Text.RegularExpressions.RegexOptions.Compiled);

    /// <summary>
    /// Style résolu d'une ligne pour les modèles : « style » (couleur, fond, gras, italique, souligne, barre, taille ; les couleurs
    /// du thème --nom, sans valeur dans une édition, sont omises) et « libelle_style_html » (libellé enveloppé de la couleur et de
    /// la mise en forme : celle saisie dans le libellé reste au-dessus). Sans style : « style » vide, libellé inchangé.
    /// </summary>
    private static void AppliquerStyle(JsonObject o, StyleLigne s)
    {
        var couleur = s.Couleur is { } c && CouleurHexa.IsMatch(c) ? c : null;
        var fond = s.Fond is { } f && CouleurHexa.IsMatch(f) ? f : null;
        var st = new JsonObject();
        if (couleur is not null) st["couleur"] = couleur;
        if (fond is not null) st["fond"] = fond;
        if (s.Gras is not null) st["gras"] = s.Gras;
        if (s.Italique is not null) st["italique"] = s.Italique;
        if (s.Souligne is not null) st["souligne"] = s.Souligne;
        if (s.Barre is not null) st["barre"] = s.Barre;
        if (s.Taille is not null) st["taille"] = s.Taille;
        if (st.Count == 0) return;
        o["style"] = st;
        var css = new List<string>();
        if (couleur is not null) css.Add($"color:{couleur}");
        if (s.Gras is not null) css.Add($"font-weight:{(s.Gras == true ? "bold" : "normal")}");
        if (s.Italique is not null) css.Add($"font-style:{(s.Italique == true ? "italic" : "normal")}");
        var deco = string.Join(' ', new[] { s.Souligne == true ? "underline" : null, s.Barre == true ? "line-through" : null }.Where(x => x is not null));
        if (deco.Length > 0) css.Add($"text-decoration:{deco}");
        if (css.Count > 0 && o["libelle_html"]?.GetValue<string>() is { Length: > 0 } html) o["libelle_style_html"] = $"<span style=\"{string.Join(';', css)}\">{html}</span>";
    }

    private static string Html(string? texte) => System.Net.WebUtility.HtmlEncode(texte ?? "");

    /// <summary>
    /// Variables du document ($$ : définitions de la grille et métré du document) à leur dernière valeur calculée :
    /// variables.Nom (nombre, ou texte pour une variable chaîne ou booléenne d'un script). Une définition « += » ne crée pas
    /// de nom : la dernière valeur calculée d'un nom l'emporte.
    /// </summary>
    internal static JsonObject VariablesDocument(ResultatDocument<DocumentBtp, DocumentLigneBtp> r)
    {
        var o = new JsonObject();
        if (r is not ResultatCalcul rc) return o;
        foreach (var v in rc.Variables.Where(v => v.VarPortee == "$$").OrderBy(v => v.VarMtrId is null ? 1 : 0).ThenBy(v => v.VarOrdre).ThenBy(v => v.VarId))
        {
            JsonNode? valeur = v.VarType == "N" ? (v.VarValeur is decimal d ? JsonValue.Create(d) : null) : v.VarValeurTexte is { } t ? JsonValue.Create(t) : null;
            if (valeur is not null) o[v.VarNom] = valeur;
        }
        return o;
    }

    private sealed record NatureSql(int Id, string Code, string Libelle);

    /// <summary>
    /// Rapport de ventilation des frais annexes (CONCEPTION-VENTILATION-FRAIS.md ; vue « Frais annexes » de l'onglet
    /// Analyse) : par tranche de frais, bilan (prévu, ventilé, ventilé réel après arrondi, écart, clés ou prorata), lignes de
    /// prix qui reçoivent une part (hors frais = Σ quantité totale × PV des feuilles, part, coefficient de frais) et parts par
    /// nature (part d'une ligne attribuée à ses feuilles au prorata de leur montant hors frais, comme l'onglet Analyse).
    /// Les tranches de frais ne sont jamais imprimées dans les lignes du document (LignesImprimees).
    /// </summary>
    private static async Task<JsonObject> FraisAnnexesAsync(LogiBtpContext db, ResultatCalcul r, Dictionary<long, DocumentLigneBtp> parId, CancellationToken ct)
    {
        var enfants = r.Lignes.Where(l => l.LigParentId is not null).GroupBy(l => l.LigParentId!.Value).ToDictionary(g => g.Key, g => g.ToList());
        List<DocumentLigneBtp> Feuilles(DocumentLigneBtp l)
        {
            var c = (enfants.GetValueOrDefault(l.LigId) ?? []).Where(TL.EstChiffree).ToList();
            return c.Count == 0 ? [l] : c.SelectMany(Feuilles).ToList();
        }
        static decimal Poids(DocumentLigneBtp x) => (x.LigQteTotale ?? 0) * (x.LigPv ?? 0);
        var idsNatures = r.Lignes.Where(l => l.LigNatId is not null).Select(l => l.LigNatId!.Value).Distinct().ToArray();
        var natures = idsNatures.Length == 0 ? new Dictionary<int, NatureSql>()
            : (await db.Database.SqlQuery<NatureSql>($"SELECT nat_id AS id, nat_code AS code, nat_libelle AS libelle FROM nature_element WHERE nat_id = ANY({idsNatures})")
                .ToListAsync(ct)).ToDictionary(n => n.Id);
        string? Libelle(long? id) => id is long i && parId.TryGetValue(i, out var l) ? l.LigLibelleBrut : null;

        var tranches = new JsonArray();
        foreach (var b in r.FraisAnnexes)
        {
            var lignes = new JsonArray();
            var parNature = new Dictionary<int, (decimal Poids, decimal Part)>();
            foreach (var g in r.VentilationsLignes.Where(v => v.VflSourceLigId == b.LigId).GroupBy(v => v.VflLigId))
            {
                if (!parId.TryGetValue(g.Key, out var l)) continue;
                var part = g.Sum(v => v.VflMontant);
                var feuilles = Feuilles(l);
                var total = feuilles.Sum(Poids);
                foreach (var f in feuilles)
                {
                    if (f.LigNatId is not int nat) continue;
                    var partFeuille = total == 0 ? (f == feuilles[0] ? part : 0) : part * Poids(f) / total;
                    var (p, q) = parNature.GetValueOrDefault(nat);
                    parNature[nat] = (p + Poids(f), q + partFeuille);
                }
                lignes.Add(new JsonObject
                {
                    ["numero"] = l.LigNumerotation, ["code"] = l.LigCode, ["libelle"] = l.LigLibelleBrut,
                    ["nature"] = l.LigNatId is int n && natures.TryGetValue(n, out var nl) ? nl.Code : null,
                    ["hors_frais"] = total, ["part"] = part, ["coef_fa"] = l.LigCoefFa, ["montant_ht"] = l.LigMontantHt,
                });
            }
            tranches.Add(new JsonObject
            {
                ["libelle"] = Libelle(b.LigId), ["portee"] = Libelle(b.PorteeId), ["cles"] = b.Cles,
                ["prevu"] = b.Prevu, ["ventile"] = b.Ventile, ["ventile_reel"] = b.VentileReel, ["ecart"] = b.Ecart,
                ["pct_ventile"] = b.Prevu == 0 ? null : Math.Round(b.Ventile * 100 / b.Prevu, 1, MidpointRounding.AwayFromZero),
                ["lignes"] = lignes,
                ["natures"] = new JsonArray(parNature.OrderByDescending(x => x.Value.Poids).Select(x => (JsonNode?)new JsonObject
                {
                    ["code"] = natures.TryGetValue(x.Key, out var nn) ? nn.Code : x.Key.ToString(), ["libelle"] = nn?.Libelle,
                    ["hors_frais"] = x.Value.Poids, ["part"] = x.Value.Part,
                }).ToArray()),
            });
        }
        return new JsonObject
        {
            ["tranches"] = tranches,
            ["prevu"] = r.FraisAnnexes.Sum(b => b.Prevu), ["ventile"] = r.FraisAnnexes.Sum(b => b.Ventile), ["ecart"] = r.FraisAnnexes.Sum(b => b.Ecart),
            ["lignes_hors_vente"] = r.Document.EntFaLignes, ["mode_options"] = r.Document.EntFaMode,
        };
    }

    /// <summary>
    /// Pied imprimable : totaux calculés non masqués, postes HT / TTC (libellé, base, taux, montant), TVA par taux,
    /// sous-totaux de pied saisis, lignes consolidées du pied global.
    /// </summary>
    private static JsonArray Pied(List<EntreePied> pied, ResultatDocument<DocumentBtp, DocumentLigneBtp> r, Dictionary<long, DocumentLigneBtp> lignes)
    {
        var res = new JsonArray();
        foreach (var e in pied)
        {
            switch (e.Genre)
            {
                case "total":
                    if (!e.Masque) res.Add(new JsonObject { ["genre"] = "total", ["cle"] = e.Cle, ["libelle"] = LibellesPied.GetValueOrDefault(e.Cle, e.Cle), ["montant"] = e.Montant });
                    break;
                case "ligne":
                    if (e.LigId is long id && lignes.TryGetValue(id, out var st) && !st.LigIsNonEditee)
                        res.Add(new JsonObject { ["genre"] = "sous_total", ["cle"] = e.Cle, ["libelle"] = st.LigLibelleBrut ?? "Sous-total", ["montant"] = st.LigMontantHt });
                    break;
                case "consolide":
                    res.Add(new JsonObject
                    {
                        ["genre"] = "poste", ["cle"] = e.Cle, ["libelle"] = e.Libelle, ["mode"] = e.Mode, ["taux"] = e.Mode == "M" ? null : e.Taux,
                        ["base"] = e.Mode == "M" ? null : e.Base, ["montant"] = e.Montant,
                    });
                    break;
                case "groupe" when e.Cle == "TVA":
                    foreach (var t in r.Tva)
                        res.Add(new JsonObject
                        {
                            ["genre"] = "tva", ["cle"] = "TVA", ["libelle"] = $"TVA {ArrondiCalcul.FormatNombre(t.TvaTaux).Replace('.', ',')} %", ["code"] = t.TvaCode,
                            ["taux"] = t.TvaTaux, ["base"] = t.TvaBaseHt, ["montant"] = t.TvaMontantNet, ["mention"] = t.TvaMention,
                        });
                    break;
                case "groupe":
                    foreach (var lid in e.Lignes ?? [])
                    {
                        if (!lignes.TryGetValue(lid, out var l) || l.LigIsNonEditee) continue;
                        res.Add(new JsonObject
                        {
                            ["genre"] = "poste", ["cle"] = e.Cle, ["libelle"] = l.LigLibelleBrut, ["mode"] = l.LigPiedMode,
                            ["taux"] = l.LigPiedMode is "P" or "C" ? l.LigPiedValeur : null, ["base"] = l.LigPiedMode is "P" or "C" ? l.LigBaseCalcul : null,
                            ["montant"] = l.LigMontantHt, ["sens"] = l.LigPiedSens,
                        });
                    }
                    break;
            }
        }
        return res;
    }

    /// <summary>
    /// Dictionnaire des données de la source « document » (éditeur du modèle, guide des éditions) : groupe, chemin,
    /// libellé, type. Champs d'une collection : chemin « collection[].champ », lus par « ligne.champ » (ou « element.champ »)
    /// dans un tableau, une bande ou un composant répété sur la collection.
    /// </summary>
    /// <summary>Type du dictionnaire d'une zone d'entête (une zone « liste » s'imprime comme un texte : son libellé).</summary>
    public static string TypeDictionnaire(string typeZone) => typeZone == TypesZoneEntete.Liste ? "texte" : typeZone;

    /// <summary>
    /// Zones d'entête du registre dans <c>document.x_…</c> : valeur saisie (null si vide) ; une zone « liste » donne le libellé
    /// de l'option choisie, une zone qui ne s'applique pas au type du document reste vide.
    /// </summary>
    internal static async Task AjouterZonesAsync(LogiBtpContext db, ZonesEnteteDocument<DocumentBtp, DocumentLigneBtp> zonesService, JsonObject document, long entId, string? famille, string? typeDocument, CancellationToken ct)
    {
        var registre = await zonesService.Zones(ct);
        if (registre.Count == 0) return;
        var valeurs = await ValeursZonesEntete<DocumentBtp, DocumentLigneBtp>.Lire(db, entId, ct);
        var duType = ZonesEntete.DuType(registre.Where(z => ZonesEntete.NomValide(z.Colonne)), famille, typeDocument).Select(z => z.Colonne).ToHashSet(StringComparer.Ordinal);
        foreach (var z in registre.Where(z => ZonesEntete.NomValide(z.Colonne)))
        {
            JsonNode? v = duType.Contains(z.Colonne) && valeurs.TryGetValue(z.Colonne, out var brute) ? brute?.DeepClone() : null;
            if (v is not null && z.Type == TypesZoneEntete.Liste && v.GetValueKind() == JsonValueKind.String)
            {
                var brut = v.GetValue<string>();
                v = z.Valeurs?.FirstOrDefault(o => o.Valeur == brut)?.Libelle ?? brut;
            }
            document[z.Colonne] = v;
        }
    }

    public static JsonArray Dictionnaire()
    {
        var d = new List<(string Groupe, string Chemin, string Libelle, string Type)>();
        void G(string groupe, params (string Chemin, string Libelle, string Type)[] champs) => d.AddRange(champs.Select(c => (groupe, c.Chemin, c.Libelle, c.Type)));
        G("Société",
            ("societe.raison_sociale", "Raison sociale", "texte"), ("societe.forme_juridique", "Forme juridique (libellé)", "texte"),
            ("societe.capital", "Capital (« 250 000 € »)", "texte"), ("societe.rcs", "RCS", "texte"), ("societe.siret", "SIRET", "texte"),
            ("societe.tva", "TVA intracommunautaire", "texte"), ("societe.naf", "Code NAF", "texte"), ("societe.adresse", "Adresse (lignes)", "liste"),
            ("societe.telephone", "Téléphone", "texte"), ("societe.courriel", "Courriel", "texte"));
        G("Mentions de la société (Paramètres › Éditions)",
            ("societe.mentions.decennale.assureur", "Assureur décennale", "texte"), ("societe.mentions.decennale.adresse", "Adresse de l'assureur", "texte"),
            ("societe.mentions.decennale.police", "N° de police décennale", "texte"), ("societe.mentions.decennale.couverture", "Couverture géographique", "texte"),
            ("societe.mentions.penalites", "Pénalités de retard", "texte"), ("societe.mentions.indemnite", "Indemnité forfaitaire de recouvrement", "texte"),
            ("societe.mentions.escompte", "Escompte", "texte"), ("societe.mentions.tva_debits", "Option TVA sur les débits", "booleen"),
            ("societe.mentions.mediateur.nom", "Médiateur de la consommation", "texte"), ("societe.mentions.mediateur.site", "Site du médiateur", "texte"),
            ("societe.mentions.retractation", "Droit de rétractation", "texte"), ("societe.mentions.accord", "Mention du bon pour accord", "texte"),
            ("societe.mentions.libre", "Mention libre", "texte"));
        G("Document",
            ("document.id", "Identifiant", "nombre"), ("document.numero", "Numéro", "texte"), ("document.date", "Date", "date"), ("document.objet", "Objet", "texte"),
            ("document.type.code", "Code du type (V_DEVIS…)", "texte"), ("document.type.libelle", "Type", "texte"), ("document.type.famille", "Famille (V ventes, A achats, S stock)", "texte"),
            ("document.type.avancement", "Avancement du type (S situation, F facture, R reprise)", "texte"),
            ("document.statut.code", "Code du statut (BROUILLON, VALIDE, ANNULE…)", "texte"), ("document.statut.libelle", "Statut", "texte"),
            ("document.verrouille", "Validé (verrouillé)", "booleen"), ("document.indice", "Indice", "texte"), ("document.devise", "Devise", "texte"),
            ("document.notre_reference", "Notre référence", "texte"), ("document.reference_externe", "Référence externe", "texte"), ("document.date_externe", "Date externe", "date"),
            ("document.validite_jours", "Validité (jours)", "nombre"), ("document.date_validite", "Fin de validité", "date"),
            ("document.condition.code", "Code de la condition de paiement", "texte"), ("document.condition.libelle", "Condition de paiement", "texte"),
            ("document.acompte_prevu.pourcentage", "Acompte prévu (devis, commande) : % du HT", "nombre"), ("document.acompte_prevu.montant", "Acompte prévu : montant HT", "nombre"),
            ("document.mode_reglement", "Mode de règlement", "texte"), ("document.nature_avoir", "Nature de l'avoir (ANNULATION, AVANCEMENT…)", "texte"),
            ("document.entete", "Entête complet (colonnes ent_* du document : document.entete.ent_…)", "objet"));
        G("Avancement (situations, factures d'avancement)",
            ("document.avancement", "Présent si le document est une pièce d'avancement (sinon vide)", "objet"),
            ("document.avancement.presentation", "Présentation (C cumul : situation, P période : facture)", "texte"),
            ("document.avancement.rang", "Numéro de situation", "nombre"),
            ("document.situation", "Présent pour une situation (présentation C) : le total reste le cumul", "objet"),
            ("document.situation.precedent", "Situation : précédent HT (information)", "montant"), ("document.situation.periode", "Situation : montant de la période HT = cumul − précédent (information)", "montant"),
            ("document.avancement.pied.marche_ht", "Montant HT du marché", "montant"), ("document.avancement.pied.pct_facture", "Pourcentage facturé (situation : réalisé) du marché", "nombre"),
            ("document.avancement.pied.nombre_precedents", "Nombre de pièces déjà facturées", "nombre"),
            ("document.avancement.pied.lignes", "Pied d'avancement : une ligne par total (HT, TVA, TTC, net)", "collection"),
            ("document.avancement.pied.lignes[].cle", "ht, tva, ttc ou net", "texte"), ("document.avancement.pied.lignes[].libelle", "Libellé du total", "texte"),
            ("document.avancement.pied.lignes[].precedent", "Cumul précédent", "montant"), ("document.avancement.pied.lignes[].periode", "Période", "montant"),
            ("document.avancement.pied.lignes[].cumul", "Cumul", "montant"));
        G("Client et payeur (coordonnées figées du document)",
            ("client.nom", "Client (raison sociale ou nom)", "texte"), ("client.code", "Code du client", "texte"), ("client.contact", "Contact", "texte"),
            ("client.adresse", "Adresse (lignes)", "liste"), ("client.courriel", "Courriel", "texte"), ("client.telephone", "Téléphone", "texte"),
            ("client.siret", "SIRET", "texte"), ("client.tva", "TVA intracommunautaire", "texte"),
            ("payeur.nom", "Payeur (vide s'il est le client)", "texte"), ("payeur.contact", "Contact du payeur", "texte"), ("payeur.adresse", "Adresse du payeur (lignes)", "liste"));
        G("Adresse des travaux ou de livraison",
            ("adresse_travaux.origine", "Origine (CHANTIER, DEPOT, COMPTOIR, LIBRE)", "texte"), ("adresse_travaux.libelle", "Libellé", "texte"),
            ("adresse_travaux.adresse", "Adresse (lignes)", "liste"), ("adresse_travaux.contact", "Contact sur place", "texte"),
            ("adresse_travaux.telephone", "Téléphone", "texte"), ("adresse_travaux.instructions", "Instructions", "texte"), ("adresse_travaux.mention", "Mention", "texte"));
        G("Rédacteur et rattachement",
            ("redacteur.nom", "Rédacteur (prénom nom)", "texte"), ("redacteur.civilite", "Civilité du rédacteur", "texte"),
            ("rattachement.projet.code", "Projet (code)", "texte"), ("rattachement.projet.libelle", "Projet", "texte"),
            ("rattachement.affaire.code", "Affaire (code)", "texte"), ("rattachement.affaire.libelle", "Affaire", "texte"),
            ("rattachement.chantier.code", "Chantier (code)", "texte"), ("rattachement.chantier.libelle", "Chantier", "texte"),
            ("rattachement.marche.code", "Marché (code)", "texte"), ("rattachement.marche.libelle", "Marché", "texte"), ("rattachement.marche.montant_ht", "Montant HT du marché", "montant"));
        G("Intervenants",
            ("intervenants", "Annuaire du document (première ligne : client ou fournisseur)", "collection"),
            ("intervenants[].fonction", "Fonction (CLIENT, PAYEUR, ARCHITECTE…)", "texte"), ("intervenants[].per_id", "Tiers (identifiant)", "nombre"),
            ("intervenants[].ind_id", "Contact (identifiant)", "nombre"), ("intervenants[].principal", "Principal", "booleen"),
            ("intervenants[].paiement_direct", "Paiement direct", "booleen"), ("intervenants[].commentaire", "Commentaire", "texte"));
        G("Lignes du document",
            ("lignes", "Lignes imprimées, dans l'ordre (sans les lignes « ne pas imprimer » ni les frais annexes)", "collection"),
            ("lignes[].type", "SECTION, TITRE, OUVRAGE, ELEMENT, TEXTE, SOUS_TOTAL, SAUT_PAGE, IMAGE, PIED (pied de section)", "texte"),
            ("lignes[].niveau", "Profondeur (0 = racine)", "nombre"), ("lignes[].numero", "Numérotation (1.2.3)", "texte"), ("lignes[].code", "Code", "texte"),
            ("lignes[].libelle_html", "Libellé affiché (HTML : html: true)", "html"), ("lignes[].libelle", "Libellé en texte brut", "texte"),
            ("lignes[].qte", "Quantité", "nombre"), ("lignes[].unite", "Unité", "texte"), ("lignes[].pu", "Prix unitaire HT remisé", "montant"),
            ("lignes[].pu_brut", "Prix unitaire HT avant remise", "montant"), ("lignes[].remise_pct", "Remise de la ligne (%)", "nombre"),
            ("lignes[].montant", "Montant HT (facture d'avancement : période ; situation : cumul)", "montant"), ("lignes[].taux_tva", "Taux de TVA", "nombre"),
            ("lignes[].type_prix", "V vendu, O option, M pour mémoire, F frais annexes", "texte"), ("lignes[].option", "Option", "booleen"),
            ("lignes[].pour_memoire", "Pour mémoire", "booleen"), ("lignes[].variante", "Variante", "booleen"), ("lignes[].composante", "Composante d'un ouvrage", "booleen"),
            ("lignes[].tranche", "Tranche (section, titre)", "booleen"),
            ("lignes[].qte_tranche", "Quantité de la tranche quand elle n'est pas 1 (qte et pu : quantité et prix pour une unité de la tranche)", "nombre"), ("lignes[].compte_total", "Comptée dans le total (pour les cumuls)", "booleen"),
            ("lignes[].avt_pct", "Avancement cumulé (%)", "nombre"), ("lignes[].avt_qte_cumul", "Quantité cumulée", "nombre"),
            ("lignes[].avt_montant_cumul", "Montant HT cumulé (titre, section, sous-total : somme des lignes comptées)", "montant"), ("lignes[].avt_montant_precedent", "Montant HT précédent", "montant"),
            ("lignes[].avt_montant_periode", "Montant HT de la période (cumul − précédent sur une situation)", "montant"),
            ("lignes[].avt_pct_precedent", "Avancement précédent (%)", "nombre"), ("lignes[].avt_qte_marche", "Quantité du marché", "nombre"),
            ("lignes[].avt_montant_marche", "Montant HT du marché", "montant"),
            ("lignes[].style", "Style résolu de la ligne (vide sans style) : couleur et fond en #rrggbb, gras, italique, souligne, barre, taille (PETITE, NORMALE, GRANDE)", "objet"),
            ("lignes[].libelle_style_html", "Libellé affiché enveloppé du style de la ligne (couleur, gras, italique, souligné, barré ; la mise en forme du libellé reste au-dessus), HTML : html: true", "html"),
            ("lignes[].description_html", "Description technique de l'élément de bibliothèque appelé (HTML : html: true)", "html"),
            ("lignes[].lots", "Lots et numéros de série de la ligne (pièces de stock : mouvements de la pièce validée, sinon répartition saisie)", "collection"),
            ("lignes[].lots[].numero", "Numéro du lot ou de série", "texte"), ("lignes[].lots[].quantite", "Quantité du lot", "nombre"),
            ("lignes[].lots[].limite", "Date limite", "date"), ("lignes[].lots[].coulee", "Numéro de coulée", "texte"),
            ("lignes[].lots_texte", "Lots de la ligne en une phrase (« Lots : A12 (4) ; B07 (6) », HTML échappé)", "texte"));
        G("Pied et totaux",
            ("pied", "Pied imprimable, dans l'ordre", "collection"), ("pied[].genre", "total, sous_total, poste, tva", "texte"),
            ("pied[].cle", "TOTAL_HT, HT_NET, TOTAL_TTC, NET, TVA…", "texte"), ("pied[].libelle", "Libellé", "texte"), ("pied[].mode", "Poste : P %, M montant, C coefficient", "texte"),
            ("pied[].taux", "Taux (poste en %, TVA)", "nombre"), ("pied[].base", "Base du calcul", "montant"), ("pied[].montant", "Montant", "montant"),
            ("pied[].mention", "Mention de TVA (autoliquidation…)", "texte"),
            ("tva", "TVA par taux", "collection"), ("tva[].code", "Code TVA", "texte"), ("tva[].taux", "Taux", "nombre"), ("tva[].base", "Base HT", "montant"),
            ("tva[].montant", "Montant de TVA", "montant"), ("tva[].mention", "Mention", "texte"),
            ("totaux.ht", "Total HT net", "montant"), ("totaux.tva", "Total TVA", "montant"), ("totaux.ttc", "Total TTC", "montant"), ("totaux.net", "Net à payer", "montant"),
            ("encaissements", "Reçu d'acompte : règlements pointés", "collection"), ("encaissements[].date", "Date d'encaissement", "date"),
            ("encaissements[].montant", "Montant encaissé", "montant"), ("encaissements[].mode", "Mode de règlement", "texte"),
            ("echeances", "Échéancier", "collection"), ("echeances[].rang", "Rang", "nombre"), ("echeances[].date", "Date (vide : à réception)", "date"),
            ("echeances[].montant", "Montant", "montant"), ("echeances[].mode", "Mode de règlement", "texte"), ("echeances[].nature", "Nature (RETENUE : retenue de garantie)", "texte"),
            ("imputations", "Imputations d'avoirs (module Règlements) : avoirs imputés sur une facture, factures d'un avoir", "collection"),
            ("imputations[].type", "Type de la pièce en contrepartie", "texte"), ("imputations[].piece", "Numéro de la pièce en contrepartie", "texte"),
            ("imputations[].date", "Date de l'imputation", "date"), ("imputations[].montant", "Montant imputé sur ce document (signe de son échéance)", "montant"),
            ("totaux.reste_imputation", "Reste après imputation (net à payer − imputations ; vide sans imputation)", "montant"));
        G("Révision des prix (marché)",
            ("revision", "Révision des prix de la pièce validée ou de la situation (vide : prix ferme, brouillon ou pièce hors marché)", "objet"),
            ("revision.type_prix", "FERME, ACTUALISABLE ou REVISABLE", "texte"), ("revision.mois_zero", "Mois zéro (AAAA-MM)", "texte"),
            ("revision.formule", "Formule : partie fixe + index × poids", "texte"), ("revision.decalage", "Décalage de l'index (mois)", "nombre"),
            ("revision.periodes", "Périodes révisées : celle de la pièce, puis les périodes régularisées", "collection"),
            ("revision.periodes[].piece", "Pièce de la période", "texte"), ("revision.periodes[].commande", "Commande du marché", "texte"),
            ("revision.periodes[].mois", "Mois des travaux (AAAA-MM)", "texte"), ("revision.periodes[].mois_index", "Mois de l'index (AAAA-MM)", "texte"),
            ("revision.periodes[].base", "Montant HT de la période", "montant"), ("revision.periodes[].coef", "Coefficient", "nombre"),
            ("revision.periodes[].provisoire", "Index provisoire ou dernier connu", "booleen"), ("revision.periodes[].revision", "Révision due", "montant"),
            ("revision.periodes[].montant", "Facturé par cette pièce", "montant"), ("revision.periodes[].regularisation", "Période précédente régularisée", "booleen"),
            ("revision.total", "Total de la révision facturée par la pièce (situation : révision due à ce jour)", "montant"), ("revision.provisoire", "Au moins un index provisoire", "booleen"),
            ("revision.information", "Situation : révision pour information, calculée à ce jour (montant = à facturer)", "booleen"));
        G("Étapes d'un ordre (module Exécution)",
            ("etapes", "Étapes de l'ordre (dans l'ordre)", "collection"), ("etapes[].libelle", "État", "texte"), ("etapes[].code", "Code de l'état", "texte"),
            ("etapes[].nature", "Nature (TACHE, JALON, ATTENTE)", "texte"), ("etapes[].date_obligatoire", "Date obligatoire (colonne du tableau)", "booleen"),
            ("etapes[].prevu_le", "Date prévisionnelle", "date"), ("etapes[].valide_le", "Date de validation", "date"), ("etapes[].valide_par", "Validée par", "texte"),
            ("etapes[].controle", "Contrôle du N+1 attendu", "booleen"), ("etapes[].controle_le", "Date du contrôle", "date"), ("etapes[].controle_par", "Contrôlée par", "texte"),
            ("etapes[].ressource", "Ressource principale (étape, sinon ordre)", "texte"), ("etapes[].commentaire", "Commentaire", "texte"));
        G("Ventilation des frais annexes (modèle FRAIS_ANNEXES)",
            ("frais_annexes", "Rapport de ventilation (vide sans tranche de frais annexes)", "objet"),
            ("frais_annexes.prevu", "Total prévu des tranches de frais", "montant"), ("frais_annexes.ventile", "Total ventilé", "montant"), ("frais_annexes.ecart", "Écart total", "montant"),
            ("frais_annexes.lignes_hors_vente", "Lignes hors vente qui reçoivent des frais (V, OA, OAM)", "texte"), ("frais_annexes.mode_options", "Mode des options (C coefficient, B base)", "texte"),
            ("frais_annexes.tranches", "Tranches de frais annexes", "collection"), ("frais_annexes.tranches[].libelle", "Tranche de frais", "texte"),
            ("frais_annexes.tranches[].portee", "Portée (tranche parente)", "texte"), ("frais_annexes.tranches[].cles", "Ventilée par des clés (sinon au prorata)", "booleen"),
            ("frais_annexes.tranches[].prevu", "Prévu", "montant"), ("frais_annexes.tranches[].ventile", "Ventilé", "montant"),
            ("frais_annexes.tranches[].pct_ventile", "% ventilé du prévu", "nombre"), ("frais_annexes.tranches[].ventile_reel", "Ventilé réel (après arrondi des PV)", "montant"),
            ("frais_annexes.tranches[].ecart", "Écart", "montant"),
            ("frais_annexes.tranches[].lignes", "Lignes de prix qui reçoivent une part", "collection"), ("frais_annexes.tranches[].lignes[].numero", "Numéro", "texte"),
            ("frais_annexes.tranches[].lignes[].code", "Code", "texte"), ("frais_annexes.tranches[].lignes[].libelle", "Libellé", "texte"),
            ("frais_annexes.tranches[].lignes[].nature", "Code de la nature", "texte"), ("frais_annexes.tranches[].lignes[].hors_frais", "Montant hors frais (quantité totale × PV des feuilles)", "montant"),
            ("frais_annexes.tranches[].lignes[].part", "Part reçue", "montant"), ("frais_annexes.tranches[].lignes[].coef_fa", "Coefficient de frais annexes", "nombre"),
            ("frais_annexes.tranches[].lignes[].montant_ht", "Montant HT de la ligne", "montant"),
            ("frais_annexes.tranches[].natures", "Parts par nature (feuilles des lignes)", "collection"), ("frais_annexes.tranches[].natures[].code", "Code de la nature", "texte"),
            ("frais_annexes.tranches[].natures[].libelle", "Nature", "texte"), ("frais_annexes.tranches[].natures[].hors_frais", "Montant hors frais", "montant"),
            ("frais_annexes.tranches[].natures[].part", "Part reçue", "montant"));
        G("Textes de l'édition",
            ("textes.intro", "Introduction (HTML, avant les lignes)", "html"), ("textes.fin", "Conclusion (HTML, après le pied)", "html"));
        G("Source annexe marche_documents (sources_annexes)",
            ("sources.marche_documents", "Commande de base et avenants du marché", "collection"), ("sources.marche_documents[].role", "BASE ou AVENANT", "texte"),
            ("sources.marche_documents[].rang", "Rang (0 base, 1, 2… avenants)", "nombre"), ("sources.marche_documents[].numero", "Numéro", "texte"),
            ("sources.marche_documents[].date", "Date", "date"), ("sources.marche_documents[].objet", "Objet", "texte"),
            ("sources.marche_documents[].montant_ht", "Montant HT net", "montant"), ("sources.marche_documents[].facture_ht", "Travaux facturés HT (ce document compris)", "montant"),
            ("sources.marche_documents[].pct_facture", "Pourcentage facturé", "nombre"));
        G("Source annexe avancements_precedents (sources_annexes)",
            ("sources.avancements_precedents", "Situations et factures d'avancement validées du marché avant ce document", "collection"),
            ("sources.avancements_precedents[].type", "Type", "texte"), ("sources.avancements_precedents[].numero", "Numéro", "texte"),
            ("sources.avancements_precedents[].date", "Date", "date"), ("sources.avancements_precedents[].rang", "Numéro de situation", "nombre"),
            ("sources.avancements_precedents[].facture", "Facture (vrai) ou situation", "booleen"), ("sources.avancements_precedents[].montant_ht", "Montant HT", "montant"),
            ("sources.avancements_precedents[].montant_tva", "TVA", "montant"), ("sources.avancements_precedents[].montant_ttc", "Montant TTC", "montant"),
            ("sources.avancements_precedents[].net", "Net à payer", "montant"), ("sources.avancements_precedents[].reste", "Reste exigible, hors retenue de garantie (module Règlements)", "montant"),
            ("sources.avancements_precedents[].retenue", "Retenue de garantie encore due (module Règlements)", "montant"));
        return VersJson(d);
    }

    /// <summary>Entrées du dictionnaire au format JSON : { groupe, chemin, libelle, type }.</summary>
    public static JsonArray VersJson(IEnumerable<(string Groupe, string Chemin, string Libelle, string Type)> d) =>
        new(d.Select(c => (JsonNode?)new JsonObject { ["groupe"] = c.Groupe, ["chemin"] = c.Chemin, ["libelle"] = c.Libelle, ["type"] = c.Type }).ToArray());
}

/// <summary>
/// Sources d'édition « fiche » (identifiant « type/id ») et « liste » (identifiant de la vue) : données lues par les
/// services des modules Fiche et Liste avec leurs droits (champs confidentiels jamais lus, colonnes de la vue
/// seulement), valeurs mises en forme pour l'impression (listes de choix, booléens, dates).
/// </summary>
public static class SourcesFicheListeEdition
{
    public const int LignesMax = 5000;

    /// <summary>Dictionnaire de la source « fiche » (données de toute fiche, quel que soit son type).</summary>
    public static JsonArray DictionnaireFiche()
    {
        (string, string, string, string)[] d =
        [
            ("Fiche", "fiche.type", "Type de fiche (projet, chantier, personne…)", "texte"), ("Fiche", "fiche.id", "Identifiant", "texte"),
            ("Fiche", "fiche.libelle", "Libellé du type de fiche", "texte"), ("Fiche", "fiche.titre", "Titre de la fiche", "texte"),
            ("Fiche", "fiche.sous_titre", "Sous-titre", "texte"),
            ("Valeurs", "valeurs", "Valeurs mises en forme par code de champ (valeurs.<code> ; champs supplémentaires sans le +)", "objet"),
            ("Sections", "sections", "Onglets de la fiche (champs lisibles, confidentiels exclus)", "collection"),
            ("Sections", "sections[].titre", "Titre de l'onglet", "texte"), ("Sections", "sections[].groupes", "Groupes de l'onglet", "collection"),
            ("Sections", "sections[].groupes[].titre", "Titre du groupe", "texte"), ("Sections", "sections[].groupes[].champs", "Champs du groupe", "collection"),
            ("Sections", "sections[].groupes[].champs[].code", "Code du champ", "texte"), ("Sections", "sections[].groupes[].champs[].libelle", "Libellé du champ", "texte"),
            ("Sections", "sections[].groupes[].champs[].valeur", "Valeur mise en forme", "texte"), ("Sections", "sections[].groupes[].champs[].html", "Valeur HTML", "booleen"),
            ("Société", "societe.raison_sociale", "Raison sociale", "texte"), ("Société", "societe.siret", "SIRET", "texte"), ("Société", "societe.tva", "TVA", "texte"),
            ("Société", "societe.adresse", "Adresse (lignes)", "liste"), ("Société", "societe.telephone", "Téléphone", "texte"), ("Société", "societe.courriel", "Courriel", "texte"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.code", "Code du marché", "texte"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.libelle", "Libellé", "texte"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.nature", "Marché public ou privé", "texte"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.montant_ht", "Montant HT", "montant"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.montant_agree", "Montant agréé", "montant"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.garantie_libelle", "Garantie de paiement", "texte"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.paiement_direct", "Paiement direct", "booleen"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.autoliquidation", "Autoliquidation de la TVA", "booleen"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.retenue_pct", "Retenue de garantie (%)", "nombre"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.date", "Date du marché", "date"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.debut", "Début contractuel", "date"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche.fin", "Fin contractuelle", "date"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.sous_traitant", "Sous-traitant (raison_sociale, siret, tva_intra, adresse, email, telephone)", "objet"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.maitre_ouvrage", "Maître d'ouvrage (mêmes champs)", "objet"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.chantier", "Chantier (code, libelle, adresse)", "objet"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.marche_vente", "Marché de vente lié (code, libelle, montant_ht)", "objet"),
            ("Marché de sous-traitance (sources_annexes : marche_sous_traitance)", "sources.marche_sous_traitance.commandes", "Commandes validées (numero, date, objet, role, rang, montant_ht)", "collection"),
        ];
        return SourceDocumentEdition.VersJson(d);
    }

    /// <summary>Dictionnaire de la source « liste » (vue enregistrée, recherche en cours).</summary>
    public static JsonArray DictionnaireListe()
    {
        (string, string, string, string)[] d =
        [
            ("Liste", "liste.nom", "Nom de la vue", "texte"), ("Liste", "liste.theme", "Thème", "texte"), ("Liste", "liste.recherche", "Recherche en cours", "texte"),
            ("Liste", "liste.nombre", "Nombre de lignes imprimées", "nombre"), ("Liste", "liste.tronquee", "Vrai si limitée à 5 000 lignes", "booleen"),
            ("Colonnes", "colonnes", "Colonnes de la vue (pour colonnes_source d'un tableau)", "collection"), ("Colonnes", "colonnes[].cle", "Code de la colonne", "texte"),
            ("Colonnes", "colonnes[].titre", "Titre", "texte"), ("Colonnes", "colonnes[].largeur", "Largeur", "texte"),
            ("Colonnes", "colonnes[].alignement", "Alignement", "texte"), ("Colonnes", "colonnes[].format", "Format d'impression", "texte"),
            ("Lignes", "lignes", "Lignes de la vue (valeurs mises en forme, par code de colonne : ligne.<code>)", "collection"),
            ("Lignes", "lignes[]._texte", "Valeurs de la ligne dans l'ordre des colonnes", "liste"), ("Lignes", "lignes[]._titre", "Première valeur (étiquettes)", "texte"),
            ("Lignes", "lignes[]._suite", "Valeurs suivantes (étiquettes)", "liste"),
            ("Société", "societe.raison_sociale", "Raison sociale", "texte"), ("Société", "societe.adresse", "Adresse (lignes)", "liste"),
        ];
        return SourceDocumentEdition.VersJson(d);
    }

    public static async Task<ElementEdite?> ElementFiche(IServiceProvider services, string id, Utilisateur u, CancellationToken ct)
    {
        var (type, cle) = Decouper(id);
        if (type is null) return null;
        var fiches = services.GetRequiredService<ServiceFiche>();
        var def = await fiches.Definition(type, u, ct);
        var fiche = await fiches.Charger(type, cle!, false, u, ct);
        return new ElementEdite(type, $"{def.Libelle} {Titre(def.Titre, fiche, def) ?? cle}".Trim());
    }

    /// <summary>Préfixe de l'identifiant « liste » de l'état du stock valorisé : <c>stock_etat|date ISO|lieu|zéros</c> (lot 8 du plan Stock).</summary>
    public const string PrefixeEtatStock = "stock_etat|";

    public static async Task<ElementEdite?> ElementListe(IServiceProvider services, string id, Utilisateur u, CancellationToken ct)
    {
        if (id.StartsWith(PrefixeEtatStock, StringComparison.Ordinal)) return new ElementEdite("stock_etat", "État du stock valorisé");
        if (!long.TryParse(id, out var vue)) return null;
        var v = await services.GetRequiredService<ServiceListe>().Vue(vue, u, ct);
        return new ElementEdite(v.VliTheme, v.VliNom);
    }

    private static (string? Type, string? Id) Decouper(string id)
    {
        var i = id.IndexOf('/');
        return i <= 0 || i == id.Length - 1 ? (null, null) : (id[..i], id[(i + 1)..]);
    }

    /// <summary>Titre d'une fiche : modèle « [civilite] [prenom] [nom] » de la définition, valeurs mises en forme.</summary>
    private static string? Titre(string? modele, FicheDto fiche, DefinitionFicheDto def)
    {
        if (string.IsNullOrWhiteSpace(modele)) return null;
        var s = System.Text.RegularExpressions.Regex.Replace(modele, @"\[([a-z0-9_]+)\]", m =>
        {
            var champ = def.Champs.FirstOrDefault(c => c.Code == m.Groups[1].Value);
            return champ is null ? "" : Texte(champ, fiche.Valeurs.GetValueOrDefault(champ.Code)) ?? "";
        });
        s = System.Text.RegularExpressions.Regex.Replace(s, @"\s+", " ").Trim();
        return s.Length == 0 ? null : s;
    }

    /// <summary>Valeur lisible d'un champ de fiche (null : vide ou non imprimable : json, mot de passe).</summary>
    private static string? Texte(ChampFiche c, object? v)
    {
        if (v is null) return null;
        if (v is JsonElement e)
        {
            if (e.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined) return null;
            if (e.ValueKind == JsonValueKind.True) return "Oui";
            if (e.ValueKind == JsonValueKind.False) return "Non";
            if (e.ValueKind == JsonValueKind.Array)
                return string.Join(", ", e.EnumerateArray().Select(x => x.ValueKind == JsonValueKind.String ? Option(c, x.GetString()) : null).Where(x => !string.IsNullOrEmpty(x)));
            if (e.ValueKind is JsonValueKind.Object) return null;
            v = e.ValueKind == JsonValueKind.String ? e.GetString() : e.GetRawText();
        }
        if (c.Type is "json" or "motdepasse" || c.Gere) return null;
        if (v is bool b) return b ? "Oui" : "Non";
        var s = Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture);
        if (string.IsNullOrWhiteSpace(s)) return null;
        if (c.Type == "date" && s.Length >= 10 && s[4] == '-') return $"{s[8..10]}/{s[5..7]}/{s[..4]}";
        if (c.Type == "booleen") return s is "true" or "True" ? "Oui" : "Non";
        if (c.Type == "nombre") return s.Replace('.', ',');
        if (c.Type == "html") return s;
        return Option(c, s);
    }

    private static string? Option(ChampFiche c, string? v) => c.Options?.FirstOrDefault(o => o.Valeur == v)?.Libelle ?? v;

    /// <summary>Fiche : { fiche, sections: [{ titre, groupes: [{ titre, champs: [{ code, libelle, valeur, html }] }] }], valeurs }.</summary>
    public static async Task<JsonObject?> DonneesFiche(IServiceProvider services, string id, Utilisateur u, CancellationToken ct)
    {
        var (type, cle) = Decouper(id);
        if (type is null) return null;
        var fiches = services.GetRequiredService<ServiceFiche>();
        var def = await fiches.Definition(type, u, ct);
        var fiche = await fiches.Charger(type, cle!, false, u, ct);
        var champs = def.Champs.Where(c => c.Actif).ToDictionary(c => c.Code);
        foreach (var c in def.Supplementaires.Where(c => c.Actif)) champs.TryAdd("+" + c.Code, c);
        object? Valeur(string code) => code.StartsWith('+') ? fiche.Proprietes.GetValueOrDefault(code[1..]) : fiche.Valeurs.GetValueOrDefault(code);
        JsonObject? Champ(string code)
        {
            if (!champs.TryGetValue(code, out var c) || fiche.Masques.Contains(code)) return null;
            var t = Texte(c, Valeur(code));
            return t is null ? null : new JsonObject { ["code"] = code, ["libelle"] = c.Libelle, ["valeur"] = t, ["html"] = c.Type == "html" };
        }
        var sections = new JsonArray();
        var places = new HashSet<string>();
        foreach (var s in def.Sections)
        {
            var groupes = new JsonArray();
            var liste = s.Groupes ?? (s.Champs is null ? [] : [new GroupeChamps { Champs = s.Champs }]);
            foreach (var g in liste)
            {
                var cs = new JsonArray(g.Champs.Select(Champ).Where(x => x is not null).Select(x => (JsonNode?)x).ToArray());
                places.UnionWith(g.Champs);
                if (cs.Count > 0) groupes.Add(new JsonObject { ["titre"] = g.Titre, ["champs"] = cs });
            }
            if (groupes.Count > 0) sections.Add(new JsonObject { ["titre"] = s.Titre, ["groupes"] = groupes });
        }
        // Champs supplémentaires sans place dans les sections : groupe « Compléments ».
        var autres = new JsonArray(champs.Keys.Where(k => k.StartsWith('+') && !places.Contains(k)).Select(Champ).Where(x => x is not null).Select(x => (JsonNode?)x).ToArray());
        if (autres.Count > 0) sections.Add(new JsonObject { ["titre"] = "Compléments", ["groupes"] = new JsonArray(new JsonObject { ["titre"] = null, ["champs"] = autres }) });
        var valeurs = new JsonObject();
        foreach (var (code, c) in champs) if (!fiche.Masques.Contains(code) && Texte(c, Valeur(code)) is { } t) valeurs[code.TrimStart('+')] = t;
        return new JsonObject
        {
            ["fiche"] = new JsonObject { ["type"] = type, ["id"] = cle, ["libelle"] = def.Libelle, ["titre"] = Titre(def.Titre, fiche, def) ?? cle, ["sous_titre"] = Titre(def.SousTitre, fiche, def) },
            ["sections"] = sections, ["valeurs"] = valeurs,
        };
    }

    /// <summary>
    /// Liste : { liste: { nom, theme, recherche, tronquee }, colonnes: [{ cle, titre, largeur, alignement, format }], lignes }
    /// (au plus 5 000 lignes, lues par lots ; valeurs des colonnes à choix remplacées par leur libellé ; `_texte` :
    /// valeurs affichables dans l'ordre des colonnes, pour les étiquettes).
    /// </summary>
    /// <summary>
    /// État du stock valorisé (même calcul que la page et le CSV : <c>ServiceStock.EtatValoriseAsync</c>) mis à la forme d'une liste
    /// imprimable (colonnes, lignes de texte formatées) ; un lieu (ou tous), une date, les articles à zéro ou non.
    /// </summary>
    public static async Task<JsonObject?> DonneesEtatStock(IServiceProvider services, string id, CancellationToken ct)
    {
        var p = id[PrefixeEtatStock.Length..].Split('|');
        DateTimeOffset? date = p.Length > 0 && DateTimeOffset.TryParse(p[0], System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.RoundtripKind, out var d) ? d : null;
        var lieux = p.Length > 1 && long.TryParse(p[1], out var l) ? new List<long> { l } : null;
        var zeros = p.Length > 2 && p[2] == "1";
        var etat = await services.GetRequiredService<LogiBTP.Stock.Web.ServiceStock>().EtatValoriseAsync(date, lieux, zeros, ct);
        var codes = etat.Lieux.ToDictionary(x => x.Lieu, x => x.Code);
        string N(decimal? v, int dec) => v is null ? "" : v.Value.ToString("N" + dec, System.Globalization.CultureInfo.GetCultureInfo("fr-FR"));
        JsonObject Col(string cle, string titre, string largeur, string? alignement = null) => new() { ["cle"] = cle, ["titre"] = titre, ["largeur"] = largeur, ["alignement"] = alignement };
        var colonnes = new JsonArray
        {
            Col("code", "Article", "22mm"), Col("libelle", "Libellé", "*"), Col("lieux", "Lieux", "30mm"), Col("quantite", "Quantité", "20mm", "droite"),
            Col("unite", "Unité", "12mm"), Col("valeur_unitaire", "Valeur unitaire", "22mm", "droite"), Col("valeur", "Valeur", "24mm", "droite"),
            Col("valeur_inventaire", "Valeur d'inventaire", "24mm", "droite"), Col("ecart", "Écart", "22mm", "droite"),
        };
        var lignes = new JsonArray();
        foreach (var x in etat.Lignes)
        {
            lignes.Add(new JsonObject
            {
                ["code"] = x.Code, ["libelle"] = x.Libelle,
                ["lieux"] = string.Join(", ", x.Lieux.Select(q => $"{codes.GetValueOrDefault(q.Lieu, q.Lieu.ToString())} : {N(q.Quantite, x.Precision)}")),
                ["quantite"] = N(x.Quantite, x.Precision), ["unite"] = x.Unite, ["valeur_unitaire"] = N(x.ValeurUnitaire, 4), ["valeur"] = N(x.Valeur, 2),
                ["valeur_inventaire"] = N(x.ValeurInventaire, 2), ["ecart"] = x.ValeurInventaire is null ? "" : N(Math.Round(x.ValeurInventaire.Value - (x.Valeur ?? 0), 2, MidpointRounding.AwayFromZero), 2),
            });
        }
        var titre = $"État du stock valorisé au {DateTimeOffset.Parse(etat.Date, System.Globalization.CultureInfo.InvariantCulture):dd/MM/yyyy HH:mm}";
        return new JsonObject
        {
            ["liste"] = new JsonObject
            {
                ["nom"] = titre, ["theme"] = "stock_etat", ["recherche"] = null, ["tronquee"] = false, ["nombre"] = lignes.Count,
                ["methode"] = etat.Methode, ["total"] = $"Valeur : {N(etat.Valeur, 2)} – valeur d'inventaire : {N(etat.ValeurInventaire, 2)}",
            },
            ["colonnes"] = colonnes, ["lignes"] = lignes,
        };
    }

    public static async Task<JsonObject?> DonneesListe(IServiceProvider services, string id, string? recherche, Utilisateur u, CancellationToken ct)
    {
        if (id.StartsWith(PrefixeEtatStock, StringComparison.Ordinal)) return await DonneesEtatStock(services, id, ct);
        if (!long.TryParse(id, out var vueId)) return null;
        var listes = services.GetRequiredService<ServiceListe>();
        var vue = await listes.Vue(vueId, u, ct);
        var colonnes = new JsonArray();
        var options = new Dictionary<string, Dictionary<string, string>>();
        var formats = new Dictionary<string, string?>();
        if (vue.Definition.TryGetProperty("colonnes", out var cols))
            foreach (var c in cols.EnumerateArray())
            {
                var code = c.GetProperty("code").GetString()!;
                var format = c.TryGetProperty("format", out var f) ? f.GetString() : null;
                if (format == "picto" && !(c.TryGetProperty("titre", out var tt) && tt.GetString() is { Length: > 0 })) continue; // pictogramme sans titre : non imprimé
                formats[code] = format;
                if (c.TryGetProperty("options", out var o) && o.ValueKind == JsonValueKind.Array)
                    options[code] = o.EnumerateArray().Where(x => x.TryGetProperty("valeur", out _))
                        .ToDictionary(x => x.GetProperty("valeur").ToString(), x => x.TryGetProperty("libelle", out var l) ? l.GetString() ?? "" : x.GetProperty("valeur").ToString());
                var largeur = "*";
                if (c.TryGetProperty("largeur", out var l2) && l2.ValueKind == JsonValueKind.Object)
                {
                    var mode = l2.TryGetProperty("mode", out var m) ? m.GetString() : null;
                    var val = l2.TryGetProperty("valeur", out var lv) && lv.ValueKind == JsonValueKind.Number ? lv.GetDouble() : 1;
                    largeur = mode == "fixe" ? $"{Math.Round(val * 0.26, 1).ToString(System.Globalization.CultureInfo.InvariantCulture)}mm" : $"{val.ToString(System.Globalization.CultureInfo.InvariantCulture)}*";
                }
                colonnes.Add(new JsonObject
                {
                    ["cle"] = code, ["titre"] = c.TryGetProperty("titre", out var t) ? t.GetString() : code, ["largeur"] = largeur,
                    ["alignement"] = c.TryGetProperty("alignement", out var a) ? a.GetString() : format == "nombre" ? "droite" : null,
                    ["format"] = format switch { "date" => "date", "nombre" => "nombre:2", _ => null },
                });
            }
        var lignes = new JsonArray();
        List<string?>? apres = null;
        var tronquee = false;
        while (true)
        {
            var lot = await listes.Lot(new DemandeListe { VueId = vueId, Recherche = recherche, Taille = 1000, Apres = apres }, u, ct);
            foreach (var l in lot.Lignes)
            {
                if (lignes.Count >= LignesMax) { tronquee = true; break; }
                var o = new JsonObject();
                var textes = new JsonArray();
                foreach (var col in colonnes)
                {
                    var code = col!["cle"]!.GetValue<string>();
                    var v = l.GetValueOrDefault(code);
                    var s = v switch
                    {
                        null => null,
                        bool b => b ? "Oui" : "Non",
                        DateTime d => d.ToString("yyyy-MM-dd"),
                        DateOnly d => d.ToString("yyyy-MM-dd"),
                        DateTimeOffset d => d.ToString("yyyy-MM-dd"),
                        string[] arr => string.Join(", ", arr.Select(x => options.GetValueOrDefault(code)?.GetValueOrDefault(x) ?? x)),
                        IFormattable f => f.ToString(null, System.Globalization.CultureInfo.InvariantCulture),
                        _ => v.ToString(),
                    };
                    if (s is not null && options.TryGetValue(code, out var opt) && opt.TryGetValue(s, out var lib)) s = lib;
                    if (s is not null && formats.GetValueOrDefault(code) == "coche") s = s is "true" or "True" or "Oui" ? "Oui" : "";
                    o[code] = s;
                    // Étiquettes : valeurs affichables, sans le code de l'élément (identifiant technique).
                    if (!string.IsNullOrWhiteSpace(s) && code != "code") textes.Add(formats.GetValueOrDefault(code) == "date" && s.Length >= 10 ? $"{s[8..10]}/{s[5..7]}/{s[..4]}" : s);
                }
                o["_texte"] = textes;
                o["_titre"] = textes.Count > 0 ? textes[0]!.DeepClone() : null;
                o["_suite"] = new JsonArray(textes.Skip(1).Select(x => x!.DeepClone()).ToArray());
                lignes.Add(o);
            }
            if (tronquee || lot.Suite is null) break;
            apres = lot.Suite;
        }
        return new JsonObject
        {
            ["liste"] = new JsonObject { ["nom"] = vue.VliNom, ["theme"] = vue.VliTheme, ["recherche"] = recherche, ["tronquee"] = tronquee, ["nombre"] = lignes.Count },
            ["colonnes"] = colonnes, ["lignes"] = lignes,
        };
    }
}

/// <summary>
/// Source d'édition « relance » (plans/relances.md, lot 7, Q12, Q13 b) : lettre d'une relance groupée, identifiée par
/// les relances du journal qu'elle porte (« 12,13,14 », celles d'un même groupe d'un lot). Données : société (identité,
/// coordonnées, mentions : pénalités et indemnité citées sans calcul), tiers relancé (contact de relance, sinon le
/// tiers, coordonnées de l'annuaire), relance (nature, niveau le plus élevé, mode, recommandé, date, montant total,
/// jours de retard du groupe, chargé, commentaire), pièces (niveau, jours, montant relancé, échéances échues et à
/// échoir à la date). Paramètres de la demande lus par la source : mode, date (aaaa-mm-jj) et commentaire de l'envoi
/// (avant l'inscription au journal). Droits : nœud « relances » en consultation, portée par chargé.
/// </summary>
public static class SourceRelanceEdition
{
    public const string Source = "relance";

    /// <summary>Type de l'élément édité (modèles sans type : tous les modèles de la source sont proposés).</summary>
    public const string Type = "RELANCE";

    private const string SqlLignes = """
        SELECT r.rel_id AS id, r.rel_ent_id AS piece_id, r.rel_nature AS nature, r.rel_tiers_id AS tiers_id, r.rel_charge_id AS charge_id,
               r.rel_niveau AS niveau, r.rel_mode AS mode, r.rel_date AS date, r.rel_montant AS montant, r.rel_jours AS jours,
               r.rel_recommande AS recommande, r.rel_commentaire AS commentaire, r.rel_auteur AS auteur,
               t.tyd_libelle AS libelle, d.ent_numero AS numero, d.ent_date AS date_piece,
               p.per_raison_sociale AS tiers, p.per_rel_contact_ind_id AS contact_id,
               nullif(trim(concat_ws(' ', i.ind_prenom, i.ind_nom)), '') AS charge
        FROM relance r
        JOIN document d ON d.ent_id = r.rel_ent_id
        JOIN type_document t ON t.tyd_id = d.ent_tyd_id
        LEFT JOIN personne p ON p.per_id = r.rel_tiers_id
        LEFT JOIN individu i ON i.ind_id = r.rel_charge_id
        WHERE r.rel_id = ANY(@ids)
        ORDER BY r.rel_id
        """;

    /// <summary>Relance du journal portée par la lettre (SqlLignes).</summary>
    public sealed record LigneRelance(long Id, long PieceId, string Nature, long TiersId, long? ChargeId, int Niveau, string Mode, DateOnly Date,
        decimal Montant, int Jours, string? Recommande, string? Commentaire, string Auteur, string Libelle, string? Numero, DateOnly DatePiece,
        string? Tiers, long? ContactId, string? Charge)
    {
        public string Titre => $"{Libelle} {Numero ?? $"#{PieceId}"}";
    }

    /// <summary>Identifiant d'une lettre : relances du journal, croissantes, séparées par des virgules.</summary>
    public static string Identifiant(IEnumerable<long> relances) => string.Join(',', relances.Distinct().Order());

    /// <summary>Relances d'un identifiant de lettre ; vide s'il est illisible.</summary>
    public static long[] Relances(string id)
    {
        var res = new List<long>();
        foreach (var x in id.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (!long.TryParse(x, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var r)) return [];
            res.Add(r);
        }
        return [.. res.Distinct()];
    }

    public static async Task<List<LigneRelance>> LignesAsync(DbContext db, string id, CancellationToken ct)
    {
        var ids = Relances(id);
        return ids.Length == 0 ? []
            : await db.Database.SqlQueryRaw<LigneRelance>(SqlLignes, SqlBtp.P("ids", ids, NpgsqlDbType.Array | NpgsqlDbType.Bigint)).ToListAsync(ct);
    }

    /// <summary>Élément édité : libellé « Relance de niveau N – tiers » ; null si inconnu ou hors des droits et de la portée.</summary>
    public static async Task<ElementEdite?> Element(IServiceProvider services, string id, Utilisateur u, CancellationToken ct)
    {
        var db = services.GetRequiredService<LogiBtpContext>();
        var lignes = await LignesAsync(db, id, ct);
        if (lignes.Count == 0) return null;
        if (services.GetService<IDroits>() is { } droits)
        {
            var portee = await droits.PorteeAsync(u, SpecialisationRelanceBtp.Noeud, ActionsDroits.Consulter, ct);
            var couverts = await SpecialisationRelanceBtp.PorteeAsync(db, u.Code, portee, ct);
            if (lignes.Any(l => !couverts.Couvre(l.ChargeId))) return null;
        }
        return new ElementEdite(Type, Libelle(lignes));
    }

    private static string Libelle(List<LigneRelance> lignes) =>
        $"Relance de niveau {lignes.Max(l => l.Niveau)} – {lignes[0].Tiers ?? $"#{lignes[0].TiersId}"}";

    private static string? Parametre(DemandeEdition d, string nom) =>
        d.Parametres?.GetValueOrDefault(nom) is { ValueKind: JsonValueKind.String } v ? v.GetString() : null;

    public static async Task<JsonObject?> Lire(IServiceProvider services, DemandeEdition demande, CancellationToken ct)
    {
        var db = services.GetRequiredService<LogiBtpContext>();
        var lignes = await LignesAsync(db, demande.Id, ct);
        if (lignes.Count == 0) return null;
        var mode = Parametre(demande, "mode") ?? lignes[0].Mode;
        var date = DateOnly.TryParseExact(Parametre(demande, "date"), "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.None, out var d) ? d : lignes.Max(l => l.Date);
        var attente = await SpecialisationRelanceBtp.PiecesAsync(db, new LogiBTP.Relances.Web.FiltrePieces(Pieces: lignes.Select(l => l.PieceId).Distinct().ToList()),
            date, await SpecialisationRelanceBtp.EcheancesReglementAsync(services, ct), ct);
        return await Donnees(db, lignes, attente, mode, date, Parametre(demande, "commentaire"), ct);
    }

    /// <summary>Données de la lettre depuis le journal et les pièces en attente à la date (échéances échues et à échoir).</summary>
    public static async Task<JsonObject> Donnees(DbContext db, List<LigneRelance> lignes, IReadOnlyList<LogiBTP.Relances.Web.PieceEnAttente> attente,
        string mode, DateOnly date, string? commentaire, CancellationToken ct)
    {
        var r0 = lignes[0];
        var tiers = (r0.ContactId is long c ? await SourceDocumentEdition.CoordonneesAnnuaire(db, r0.TiersId, c, ct) : null)
                    ?? await SourceDocumentEdition.CoordonneesAnnuaire(db, r0.TiersId, null, ct)
                    ?? new JsonObject { ["nom"] = r0.Tiers, ["adresse"] = new JsonArray() };
        var parPiece = attente.ToDictionary(p => p.Id);
        static string Jour(DateOnly x) => x.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        JsonArray Echeances(long piece, bool echues) => new([.. (parPiece.GetValueOrDefault(piece)?.Echeances ?? [])
            .Where(e => !e.Retenue && e.Reste > 0 && e.Date is DateOnly x && (x < date) == echues)
            .Select(e => (JsonNode?)new JsonObject { ["date"] = Jour(e.Date!.Value), ["montant"] = e.Reste })]);
        var pieces = new JsonArray([.. lignes.Select(l => (JsonNode?)new JsonObject
        {
            ["id"] = l.PieceId, ["titre"] = l.Titre, ["type"] = l.Libelle, ["numero"] = l.Numero, ["date"] = Jour(l.DatePiece),
            ["niveau"] = l.Niveau, ["jours"] = l.Jours, ["montant"] = l.Montant,
            ["echeance"] = (parPiece.GetValueOrDefault(l.PieceId)?.Echeances ?? []).Where(e => !e.Retenue && e.Reste > 0 && e.Date is DateOnly x && x < date)
                .Select(e => Jour(e.Date!.Value)).Order().FirstOrDefault(),
            ["echeances"] = Echeances(l.PieceId, true), ["a_echoir"] = Echeances(l.PieceId, false),
        })]);
        return new JsonObject
        {
            ["societe"] = await SourceDocumentEdition.SocieteComplete(db, ct),
            ["tiers"] = tiers,
            ["relance"] = new JsonObject
            {
                ["nature"] = r0.Nature, ["devis"] = r0.Nature == RolesRelance.Devis, ["facture"] = r0.Nature == RolesRelance.Facture,
                ["niveau"] = lignes.Max(l => l.Niveau), ["mode"] = mode, ["recommande"] = mode == LogiBTP.Relances.ModeRelance.Recommande,
                ["numero_recommande"] = lignes.Select(l => l.Recommande).FirstOrDefault(n => n is not null),
                ["date"] = Jour(date), ["montant"] = lignes.Sum(l => l.Montant), ["jours"] = lignes.Max(l => l.Jours), ["nombre"] = lignes.Count,
                ["charge"] = r0.Charge, ["auteur"] = r0.Auteur, ["commentaire"] = commentaire ?? r0.Commentaire,
            },
            ["pieces"] = pieces,
        };
    }

    public static JsonArray Dictionnaire()
    {
        var d = new List<(string Groupe, string Chemin, string Libelle, string Type)>();
        void G(string groupe, params (string Chemin, string Libelle, string Type)[] champs) => d.AddRange(champs.Select(c => (groupe, c.Chemin, c.Libelle, c.Type)));
        G("Société",
            ("societe.raison_sociale", "Raison sociale", "texte"), ("societe.forme_juridique", "Forme juridique (libellé)", "texte"),
            ("societe.capital", "Capital (« 250 000 € »)", "texte"), ("societe.rcs", "RCS", "texte"), ("societe.siret", "SIRET", "texte"),
            ("societe.tva", "TVA intracommunautaire", "texte"), ("societe.naf", "Code NAF", "texte"), ("societe.adresse", "Adresse (lignes)", "liste"),
            ("societe.telephone", "Téléphone", "texte"), ("societe.courriel", "Courriel", "texte"),
            ("societe.mentions.penalites", "Pénalités de retard (mention, sans calcul)", "texte"),
            ("societe.mentions.indemnite", "Indemnité forfaitaire de recouvrement (mention, sans calcul)", "texte"),
            ("societe.mentions.libre", "Mention libre", "texte"));
        G("Tiers relancé",
            ("tiers.nom", "Raison sociale", "texte"), ("tiers.contact", "Contact (contact de relance du tiers)", "texte"), ("tiers.adresse", "Adresse (lignes)", "liste"),
            ("tiers.courriel", "Courriel", "texte"), ("tiers.telephone", "Téléphone", "texte"), ("tiers.code", "Code", "texte"));
        G("Relance",
            ("relance.nature", "Nature (DEVIS, FACTURE)", "texte"), ("relance.devis", "Relance de devis", "booleen"), ("relance.facture", "Relance de factures", "booleen"),
            ("relance.niveau", "Niveau le plus élevé du groupe", "nombre"), ("relance.mode", "Mode (COURRIER, RECOMMANDE…)", "texte"),
            ("relance.recommande", "Lettre recommandée", "booleen"), ("relance.numero_recommande", "Numéro du recommandé (après sa saisie)", "texte"),
            ("relance.date", "Date de la lettre", "date"), ("relance.montant", "Montant relancé (total)", "montant"), ("relance.jours", "Jours de retard du groupe", "nombre"),
            ("relance.nombre", "Nombre de pièces", "nombre"), ("relance.charge", "Chargé (signataire)", "texte"), ("relance.auteur", "Auteur de l'envoi", "texte"),
            ("relance.commentaire", "Commentaire de l'envoi", "texte"));
        G("Pièces relancées",
            ("pieces", "Pièces de la lettre", "collection"), ("pieces[].titre", "Type et numéro", "texte"), ("pieces[].type", "Type", "texte"),
            ("pieces[].numero", "Numéro", "texte"), ("pieces[].date", "Date de la pièce", "date"), ("pieces[].niveau", "Niveau propre", "nombre"),
            ("pieces[].jours", "Jours de retard", "nombre"), ("pieces[].montant", "Montant relancé (reste échu, montant du devis)", "montant"),
            ("pieces[].echeance", "Plus ancienne échéance échue", "date"), ("pieces[].echeances", "Échéances échues (date, montant)", "collection"), ("pieces[].a_echoir", "Échéances à échoir, pour information (date, montant)", "collection"));
        return SourceDocumentEdition.VersJson(d);
    }
}

/// <summary>Paramètres des éditions du cœur : mentions de la société (§ 15.4).</summary>
public static class ParametresEditionBtp
{
    public static IEndpointRouteBuilder MapEditionsBtp(this IEndpointRouteBuilder api)
    {
        var g = api.MapGroup("/editions-btp");
        g.MapGet("/mentions", async (LogiBtpContext db, CancellationToken ct) =>
        {
            var json = await db.Database.SqlQueryRaw<string>("SELECT coalesce((SELECT pae_valeur::text FROM parametre_edition WHERE pae_cle = 'mentions'), '{{}}') AS \"Value\"").FirstAsync(ct);
            return Results.Content(json, "application/json");
        });
        g.MapPut("/mentions", async (JsonObject mentions, HttpContext http, LogiBtpContext db, CancellationToken ct) =>
        {
            var u = Utilisateur.Depuis(http);
            u.ExigerParametres();
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO parametre_edition (pae_cle, pae_valeur, pae_modifie_le, pae_modifie_par) VALUES ('mentions', @v::jsonb, now(), @u)
                ON CONFLICT (pae_cle) DO UPDATE SET pae_valeur = excluded.pae_valeur, pae_modifie_le = now(), pae_modifie_par = excluded.pae_modifie_par
                """, [new NpgsqlParameter("v", mentions.ToJsonString()), new NpgsqlParameter("u", u.Code)], ct);
            return Results.Content(mentions.ToJsonString(), "application/json");
        });
        return api;
    }
}
