using System.Globalization;
using System.Text.Json;
using LogiBTP.Bibliotheque;
using LogiBTP.Bibliotheque.Web;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using LogiBTP.Stock;
using LogiBTP.Stock.Web;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Module Stock (ANALYSE-MODULE-STOCK.md § 3.2, S1, S2, S8, S12) : lieux = chantiers dépôts ou qui tiennent un stock,
/// articles = éléments de la bibliothèque gérés en stock (unité de stock, précision de l'unité, PA de repli), pièces =
/// documents ; après une revalorisation, PMP et dernier prix d'achat recopiés dans l'élément ; gestion du stock par un
/// administrateur ou un membre d'un service de nature LOGISTIQUE.
/// </summary>
public sealed partial class SpecialisationStockBtp(IHttpContextAccessor http) : SpecialisationStock
{
    private sealed record LieuSql(long Id, string Code, string Libelle, bool Depot);
    private sealed record ArticleSql(long Id, string Code, string? Libelle, string Unite, int Precision, decimal? Pa, int? Delai = null);
    private sealed record ArticleGereSql(long Id, string Code, string? Libelle, string UniteStock, int Precision, decimal? Pa, string Unites, string Proprietes,
        decimal? Poids, decimal? Surface, decimal? SurfacePeinture, decimal? Volume, decimal? Hauteur, decimal? Largeur, decimal? Epaisseur, decimal? Longueur);
    private sealed record PieceSql(long Id, string? Numero, string Type, string? Tiers);

    public override Task<List<LieuStock>> LieuxAsync(StockDbContext db, CancellationToken ct) =>
        db.Database.SqlQuery<LieuSql>($"""
            SELECT c.cha_id::bigint AS id, c.cha_code AS code, c.cha_libelle AS libelle, c.cha_depot AS depot FROM chantier c
            WHERE c.cha_depot OR c.cha_stock_tenu OR EXISTS (SELECT 1 FROM stk_mouvement m WHERE m.mvt_lieu_id = c.cha_id)
            ORDER BY c.cha_depot DESC, c.cha_code
            """).Select(x => new LieuStock(x.Id, x.Code, x.Libelle, x.Depot)).ToListAsync(ct);

    public override async Task<Dictionary<long, ArticleStock>> ArticlesAsync(StockDbContext db, IReadOnlyCollection<long> ids, CancellationToken ct)
    {
        if (ids.Count == 0) return [];
        var t = ids.ToArray();
        var l = await db.Database.SqlQuery<ArticleSql>($"""
            SELECT e.ele_id AS id, e.ele_code AS code, e.ele_libelle AS libelle, e.ele_unt_stock AS unite,
                   coalesce(u.unt_precision_qte, 2)::int AS precision, e.ele_pa AS pa,
                   coalesce(f.tfo_delai, e.ele_delai_livraison, p.per_fou_delai_livraison) AS delai
            FROM element e LEFT JOIN unite u ON u.unt_code = e.ele_unt_stock
            LEFT JOIN tarif_fournisseur f ON f.tfo_ele_id = e.ele_id AND f.tfo_principal
            LEFT JOIN personne p ON p.per_id = f.tfo_tiers_id
            WHERE e.ele_id = ANY({t})
            """).ToListAsync(ct);
        // Délai de l'article (lot 8) : tarif principal, sinon délai global de l'élément, sinon délai du fournisseur principal ; celui du dépôt prime (module).
        return l.ToDictionary(x => x.Id, x => new ArticleStock(x.Id, x.Code, x.Libelle ?? "", x.Unite, x.Precision, x.Pa, x.Delai));
    }

    private sealed record TiersSql(long Id, string Nom);

    public override async Task<Dictionary<long, string>> NomsTiersAsync(StockDbContext db, IReadOnlyCollection<long> ids, CancellationToken ct)
    {
        if (ids.Count == 0) return [];
        var t = ids.ToArray();
        return (await db.Database.SqlQuery<TiersSql>($"SELECT per_id AS id, per_raison_sociale AS nom FROM personne WHERE per_id = ANY({t})").ToListAsync(ct))
            .ToDictionary(x => x.Id, x => x.Nom);
    }

    public override async Task<List<ArticleStock>> ArticlesGeresAsync(StockDbContext db, CancellationToken ct)
    {
        var l = await db.Database.SqlQuery<ArticleGereSql>($"""
            SELECT e.ele_id AS id, e.ele_code AS code, e.ele_libelle AS libelle, e.ele_unt_stock AS unite_stock,
                   coalesce(u.unt_precision_qte, 2)::int AS precision, e.ele_pa AS pa, e.ele_unites::text AS unites, e.ele_proprietes::text AS proprietes,
                   e.ele_poids AS poids, e.ele_surface AS surface, e.ele_surface_peinture AS surface_peinture, e.ele_volume AS volume,
                   e.ele_hauteur AS hauteur, e.ele_largeur AS largeur, e.ele_epaisseur AS epaisseur, e.ele_longueur AS longueur
            FROM element e LEFT JOIN unite u ON u.unt_code = e.ele_unt_stock
            WHERE e.ele_gestion = 'STOCK' AND e.ele_type = 'ARTICLE' AND e.ele_actif ORDER BY e.ele_code
            """).ToListAsync(ct);
        return l.Select(x =>
        {
            // Mêmes conversions que les mouvements de stock (MouvementsStockBtp.RatioOuNull).
            var e = MouvementsStockBtp.Entree(new(x.UniteStock, x.Unites, x.Proprietes, x.Poids, x.Surface, x.SurfacePeinture, x.Volume, x.Hauteur, x.Largeur, x.Epaisseur, x.Longueur));
            return new ArticleStock(x.Id, x.Code, x.Libelle ?? "", x.UniteStock, x.Precision, x.Pa,
                Unites: [.. e.Unites.Select(c => new ConversionArticle(c.Unite, c.Formule))], Donnees: e.Donnees);
        }).ToList();
    }

    private sealed record FamilleSql(long Id, string Chemin);

    public override Task<List<FamilleStock>> FamillesAsync(StockDbContext db, CancellationToken ct) =>
        db.Database.SqlQuery<FamilleSql>($"SELECT fam_id::bigint AS id, chemin FROM v_famille_element ORDER BY chemin")
            .Select(x => new FamilleStock(x.Id, x.Chemin)).ToListAsync(ct);

    public override Task<List<long>> ArticlesDeFamillesAsync(StockDbContext db, IReadOnlyCollection<long> familles, CancellationToken ct)
    {
        var t = familles.ToArray();
        return db.Database.SqlQuery<long>($"""
            WITH RECURSIVE f AS (SELECT fam_id FROM famille_element WHERE fam_id = ANY({t})
                                 UNION SELECT x.fam_id FROM famille_element x JOIN f ON x.fam_parent_id = f.fam_id)
            SELECT e.ele_id AS "Value" FROM element e JOIN f ON f.fam_id = e.ele_fam_id
            WHERE e.ele_gestion = 'STOCK' AND e.ele_type = 'ARTICLE' AND e.ele_actif
            """).ToListAsync(ct);
    }

    public override async Task<Dictionary<long, PieceStock>> PiecesAsync(StockDbContext db, IReadOnlyCollection<long> ids, CancellationToken ct)
    {
        if (ids.Count == 0) return [];
        var t = ids.ToArray();
        var l = await db.Database.SqlQuery<PieceSql>($"""
            SELECT d.ent_id AS id, d.ent_numero AS numero, t.tyd_libelle AS type, p.per_raison_sociale AS tiers
            FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id LEFT JOIN personne p ON p.per_id = d.ent_tiers_id
            WHERE d.ent_id = ANY({t})
            """).ToListAsync(ct);
        return l.ToDictionary(x => x.Id, x => new PieceStock(x.Id, x.Numero ?? "(brouillon)", x.Type, x.Tiers));
    }

    private sealed record ElementPrixSql(string Type, string UniteStock, string Unites, string Proprietes, string? Scenario, decimal? PaFixe, decimal? DernierPa, decimal? Pmp,
        decimal CoefFg, decimal CoefBenef, decimal? Pv, bool PvFixe, decimal CoefRemise, decimal? Pa, decimal? Pr, decimal? PvNet,
        decimal? Poids, decimal? Surface, decimal? SurfacePeinture, decimal? Volume, decimal? Hauteur, decimal? Largeur, decimal? Epaisseur, decimal? Longueur,
        decimal? IsolantR, decimal? IsolantLambda, decimal? IsolantU);
    private sealed record TarifPrixSql(decimal? Prix, decimal? PrixPublic, decimal? Remise1, decimal? Remise2, string? Unite, bool Principal, string? Debut, string? Fin);

    /// <summary>
    /// Prix de l'article après une valorisation : le PMP et le dernier PA du Stock sont posés dans l'élément, puis PA, PR et PV
    /// sont recalculés par le calcul du module Bibliothèque (scénario de PA, FG, bénéfice), comme à l'enregistrement de la fiche.
    /// </summary>
    public static ResultatElement CalculerPrix(string unites, string proprietes, string uniteStock, string? scenario, decimal? paFixe, decimal? dernierPa, decimal? pmp,
        decimal coefFg, decimal coefBenef, decimal? pv, bool pvFixe, decimal coefRemise, IReadOnlyDictionary<string, decimal?> techniques, List<TarifCalcul> tarifs) =>
        CalculElement.Calculer(new EntreeElement
        {
            UniteStock = uniteStock,
            Unites = ServiceBibliotheque.Unites(JsonDocument.Parse(unites).RootElement),
            Donnees = ServiceBibliotheque.Donnees(JsonDocument.Parse(proprietes).RootElement, techniques),
            Scenario = scenario, PaFixe = paFixe, DernierPa = dernierPa, Pmp = pmp, Tarifs = tarifs,
            CoefFg = coefFg, CoefBenef = coefBenef, Pv = pv, PvFixe = pvFixe, CoefRemise = coefRemise,
        });

    public override async Task ApresValorisationAsync(StockDbContext db, long ele, Valorisation v, CancellationToken ct)
    {
        var e = await db.Database.SqlQuery<ElementPrixSql>($"""
            SELECT ele_type AS type, ele_unt_stock AS unite_stock, ele_unites::text AS unites, ele_proprietes::text AS proprietes, ele_scenario_pa AS scenario,
                   ele_pa_fixe AS pa_fixe, ele_dernier_pa AS dernier_pa, ele_pmp AS pmp, ele_coef_fg AS coef_fg, ele_coef_benef AS coef_benef, ele_pv AS pv,
                   ele_pv_fixe AS pv_fixe, ele_coef_remise AS coef_remise, ele_pa AS pa, ele_pr AS pr, ele_pv_net AS pv_net,
                   ele_poids AS poids, ele_surface AS surface, ele_surface_peinture AS surface_peinture, ele_volume AS volume, ele_hauteur AS hauteur,
                   ele_largeur AS largeur, ele_epaisseur AS epaisseur, ele_longueur AS longueur,
                   ele_isolant_r AS isolant_r, ele_isolant_lambda AS isolant_lambda, ele_isolant_u AS isolant_u
            FROM element WHERE ele_id = {ele}
            """).FirstOrDefaultAsync(ct);
        if (e is null) return;
        if (e.Type != "ARTICLE")
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE element SET ele_pmp = {v.Pmp}, ele_dernier_pa = {v.DernierPa}, ele_maj_par = 'stock'
                WHERE ele_id = {ele} AND (ele_pmp IS DISTINCT FROM {v.Pmp} OR ele_dernier_pa IS DISTINCT FROM {v.DernierPa})
                """, ct);
            return;
        }
        var tarifs = (await db.Database.SqlQuery<TarifPrixSql>($"""
            SELECT tfo_prix AS prix, tfo_prix_public AS prix_public, tfo_remise1 AS remise1, tfo_remise2 AS remise2, tfo_unt_code AS unite,
                   tfo_principal AS principal, to_char(tfo_debut, 'YYYY-MM-DD') AS debut, to_char(tfo_fin, 'YYYY-MM-DD') AS fin
            FROM tarif_fournisseur WHERE tfo_ele_id = {ele}
            """).ToListAsync(ct))
            .Select(t => new TarifCalcul { Prix = t.Prix ?? 0, PrixPublic = t.PrixPublic, Remise1 = t.Remise1, Remise2 = t.Remise2, Unite = t.Unite ?? "", Principal = t.Principal, Debut = t.Debut, Fin = t.Fin })
            .ToList();
        var techniques = new Dictionary<string, decimal?>
        {
            ["poids"] = e.Poids, ["surface"] = e.Surface, ["surface_peinture"] = e.SurfacePeinture, ["volume"] = e.Volume,
            ["hauteur"] = e.Hauteur, ["largeur"] = e.Largeur, ["epaisseur"] = e.Epaisseur, ["longueur"] = e.Longueur,
            ["isolant_r"] = e.IsolantR, ["isolant_lambda"] = e.IsolantLambda, ["isolant_u"] = e.IsolantU,
        };
        var r = CalculerPrix(e.Unites, e.Proprietes, e.UniteStock, e.Scenario, e.PaFixe, v.DernierPa, v.Pmp, e.CoefFg, e.CoefBenef, e.Pv, e.PvFixe, e.CoefRemise, techniques, tarifs);
        if (e.Pmp == v.Pmp && e.DernierPa == v.DernierPa && e.Pa == r.Pa && e.Pr == r.Pr) return;
        var benef = r.CoefBenef ?? e.CoefBenef;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE element SET ele_pmp = {v.Pmp}, ele_dernier_pa = {v.DernierPa}, ele_pa = {r.Pa}, ele_pr = {r.Pr}, ele_pv = {r.Pv}, ele_pv_net = {r.PvNet},
                   ele_coef_benef = {benef}, ele_maj_par = 'stock', ele_commentaire_prix = 'Valorisation du stock'
            WHERE ele_id = {ele}
            """, ct);
    }

    /// <summary>Gestion du stock : administrateur ou magasinier ; un agent seulement si son plafond couvre Modifier sur « stock » (lot 6 MCP).</summary>
    public override async Task<bool> PeutGererAsync(StockDbContext db, Utilisateur u, CancellationToken ct) =>
        await AgentsBtp.CouvertAsync(u, NoeudStock, ActionsDroits.Modifier, http.HttpContext?.RequestServices, ct)
        && (u.EstAdmin || await MagasinierAsync(db.Database, u.Code, ct));

    /// <summary>Nœud de droits du stock.</summary>
    public const string NoeudStock = "stock";

    /// <summary>Qui peut gérer le stock, dit dans le refus et l'infobulle du magasin (campagne T1223a, lots 5 et 9).</summary>
    public const string QuiGere = "Réservé aux magasiniers (membres d'un service Logistique) et aux administrateurs";

    public override string QuiPeutGerer => QuiGere;

    /// <summary>Refus de la gestion du stock hors du module (magasin) : même code et même message que le module.</summary>
    public static ExceptionMetier Refus() => new SpecialisationStockBtp(new HttpContextAccessor()).GestionRefusee();

    /// <summary>Magasinier : membre d'un service de nature LOGISTIQUE (ou son responsable).</summary>
    public static async Task<bool> MagasinierAsync(Microsoft.EntityFrameworkCore.Infrastructure.DatabaseFacade db, string utilisateur, CancellationToken ct) =>
        await db.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM individu i JOIN service_membre m ON m.sme_ind_id = i.ind_id JOIN service s ON s.srv_id = m.sme_srv_id
                           WHERE i.ind_utilisateur = {utilisateur} AND s.srv_nature = 'LOGISTIQUE') AS "Value"
            """).FirstAsync(ct);
}

/// <summary>
/// Mouvements de stock des pièces (ANALYSE-MODULE-STOCK.md § 4, S2, S9 à S12, S22, S31), écrits à la validation dans la
/// transaction de la pièce : articles gérés en stock (lignes vendues), quantité convertie dans l'unité de stock et
/// arrondie à la précision de cette unité, date-heure de la pièce (à la minute). Lieu : dépôt ou chantier qui tient un
/// stock, sinon rien (entrée consommée sur le chantier).
/// - réception fournisseur, facture fournisseur (lignes non issues d'une réception) : entrée valorisée sur la destination
///   (sinon le chantier de la pièce) ; réception : prix provisoire jusqu'à sa facture, qui reporte son prix ;
/// - retour fournisseur : sortie de la destination (sinon le chantier) ;
/// - bon de livraison, facture client sans livraison : sortie de l'origine ; retour client : entrée sur l'origine ;
/// - entrée, sortie, transfert de stock : sortie de l'origine et / ou entrée sur la destination (entrée valorisée au PA
///   de la ligne s'il y en a un et sans origine).
/// </summary>
public static class MouvementsStockBtp
{
    private static readonly string[] Codes = [TypesDocument.AReception, TypesDocument.AFacture, TypesDocument.ARetour, TypesDocument.VReception, TypesDocument.VFacture, TypesDocument.VRetour, TypesDocument.SEntree, TypesDocument.SSortie, TypesDocument.STransfert];

    private sealed record EnteteSql(DateTimeOffset? DateMouvement, DateOnly Date, int? Origine, int? Destination, int? Chantier, long? Tiers);
    private sealed record LieuSql(int Id, bool Tenu);
    private sealed record LigneSql(long LigId, long EleId, decimal Qte, string? Unite, decimal? MontantHt, decimal? MontantPa, string UniteStock, string Unites,
        string Proprietes, int Precision, decimal? Poids, decimal? Surface, decimal? SurfacePeinture, decimal? Volume, decimal? Hauteur,
        decimal? Largeur, decimal? Epaisseur, decimal? Longueur, long? Source, string? Lots = null, string Suivi = SuiviArticle.Aucun,
        bool Perissable = false, int? Duree = null, string UniteDuree = LogiBTP.Stock.UniteDuree.Mois);

    public static bool Concerne(TypeDocument type) => Codes.Contains(type.TydCode);

    /// <summary>Date-heure du mouvement ramenée à la minute (UTC) ; à défaut, l'instant présent.</summary>
    public static DateTimeOffset Minute(DateTimeOffset? d)
    {
        var x = (d ?? DateTimeOffset.UtcNow).ToUniversalTime();
        return new DateTimeOffset(x.Year, x.Month, x.Day, x.Hour, x.Minute, 0, TimeSpan.Zero);
    }

    public static async Task EcrireAsync(DbContext db, long entId, TypeDocument type, CancellationToken ct)
    {
        if (!Concerne(type) || !await db.Database.SqlQuery<bool>($"SELECT f_module_actif('stock') AS \"Value\"").FirstAsync(ct)) return;
        var e = await db.Database.SqlQuery<EnteteSql>($"""
            SELECT ent_date_mouvement AS date_mouvement, ent_date AS date, ent_stk_origine_id AS origine, ent_stk_destination_id AS destination,
                   ent_chantier_id AS chantier, ent_tiers_id AS tiers FROM document WHERE ent_id = {entId}
            """).FirstAsync(ct);
        var code = type.TydCode;
        var achat = code is TypesDocument.AReception or TypesDocument.AFacture or TypesDocument.ARetour;
        int? entree = code switch
        {
            TypesDocument.AReception or TypesDocument.AFacture => e.Destination ?? e.Chantier,
            TypesDocument.VRetour => e.Origine,
            TypesDocument.SEntree or TypesDocument.STransfert => e.Destination,
            _ => null,
        };
        int? sortie = code switch
        {
            TypesDocument.ARetour => e.Destination ?? e.Chantier,
            TypesDocument.VReception or TypesDocument.VFacture or TypesDocument.SSortie or TypesDocument.STransfert => e.Origine,
            _ => null,
        };
        var ids = new[] { entree, sortie }.Where(x => x is not null).Select(x => x!.Value).ToArray();
        var tenus = (await db.Database.SqlQuery<LieuSql>($"SELECT cha_id AS id, (cha_depot OR cha_stock_tenu) AS tenu FROM chantier WHERE cha_id = ANY({ids})").ToListAsync(ct))
            .Where(x => x.Tenu).Select(x => x.Id).ToHashSet();
        if (entree is { } en && !tenus.Contains(en)) entree = null;
        if (sortie is { } so && !tenus.Contains(so)) sortie = null;
        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM stk_mouvement WHERE mvt_ent_id = {entId}", ct);
        var lignes = await db.Database.SqlQuery<LigneSql>($"""
            SELECT l.lig_id, e.ele_id, coalesce(l.lig_qte_totale, l.lig_qte, 0) AS qte, l.lig_unt_code AS unite, l.lig_montant_ht AS montant_ht, l.lig_montant_pa AS montant_pa,
                   e.ele_unt_stock AS unite_stock, e.ele_unites::text AS unites, e.ele_proprietes::text AS proprietes,
                   coalesce(u.unt_precision_qte, 2)::int AS precision,
                   e.ele_poids AS poids, e.ele_surface AS surface, e.ele_surface_peinture AS surface_peinture, e.ele_volume AS volume,
                   e.ele_hauteur AS hauteur, e.ele_largeur AS largeur, e.ele_epaisseur AS epaisseur, e.ele_longueur AS longueur,
                   (SELECT k.lil_source_lig_id FROM document_ligne_lien k JOIN document_ligne ls ON ls.lig_id = k.lil_source_lig_id
                      JOIN document ds ON ds.ent_id = ls.lig_ent_id JOIN type_document ts ON ts.tyd_id = ds.ent_tyd_id
                    WHERE k.lil_cible_lig_id = l.lig_id AND ts.tyd_mouvemente_stock ORDER BY k.lil_id LIMIT 1) AS source,
                   (l.lig_proprietes -> 'lots')::text AS lots, coalesce(sv.sas_suivi, 'AUCUN') AS suivi, coalesce(sv.sas_perissable, FALSE) AS perissable,
                   sv.sas_duree AS duree, coalesce(sv.sas_unite, 'M') AS unite_duree
            FROM document_ligne l
            JOIN element e ON e.ele_id = l.lig_art_id
            LEFT JOIN unite u ON u.unt_code = e.ele_unt_stock
            LEFT JOIN stk_article_suivi sv ON sv.sas_ele_id = e.ele_id
            WHERE l.lig_ent_id = {entId} AND e.ele_gestion = 'STOCK' AND e.ele_type = 'ARTICLE' AND l.lig_type_prix = 'V'
            ORDER BY l.lig_ordre, l.lig_id
            """).ToListAsync(ct);
        var date = Minute(e.DateMouvement);
        foreach (var l in lignes)
        {
            var q = Convertir(l);
            if (q == 0) continue;
            // Prix unitaire en unité de stock : montant HT net de la pièce d'achat, déboursé (PA) d'une pièce de stock.
            decimal? prix = (achat ? l.MontantHt : l.MontantPa) is { } mt && mt != 0 ? ArrondiCalcul.Arr6(Math.Abs(mt / q)) : null;
            // Facture issue d'une livraison ou d'une réception : pas de nouveau mouvement ; facture fournisseur : son prix
            // remplace celui de la réception (S31).
            if (code is TypesDocument.AFacture or TypesDocument.VFacture && l.Source is { } source)
            {
                if (code == TypesDocument.AFacture && prix is not null)
                    await db.Database.ExecuteSqlInterpolatedAsync($"""
                        UPDATE stk_mouvement SET mvt_prix = {prix}, mvt_provisoire = FALSE, mvt_prix_ent_id = {entId}
                        WHERE mvt_lig_id = {source} AND mvt_quantite > 0
                        """, ct);
                continue;
            }
            // Lots (S24) : une part par lot saisi sur la ligne, le reste sans lot ; une répartition en erreur (refusée à la
            // validation) est ignorée. Les lots d'une entrée d'achat sont ceux du fournisseur de la pièce.
            var parts = new List<(long? Lot, decimal Quantite)>();
            var saisis = LireLots(l.Lots);
            var rep = ReglesTracabilite.Repartir(q, saisis, l.Suivi);
            if (rep.Erreurs.Count == 0)
                foreach (var part in rep.Parts)
                    parts.Add((await LotAsync(db, l, part.Numero, entree is not null && achat ? e.Tiers : null, entree is not null, e.Date, ct), part.Quantite));
            // Sortie d'un article suivi sans lots saisis (magasin, borne, pièce) : lots proposés du lieu d'origine, FEFO pour
            // un article périssable, sinon FIFO (S24.2) ; ce qu'ils ne couvrent pas reste sans lot.
            if (saisis.Count == 0 && l.Suivi != SuiviArticle.Aucun && sortie is { } origine)
            {
                var stock = await LotsEnStockAsync(db, l.EleId, origine, date, ct);
                var aujourdhui = DateOnly.FromDateTime(DateTime.Today).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                foreach (var p in ReglesTracabilite.ProposerLots(q, stock, l.Perissable, aujourdhui).Parts) parts.Add((p.Lot, p.Quantite));
            }
            var reste = Math.Abs(q) - parts.Sum(x => x.Quantite);
            if (reste != 0 || parts.Count == 0) parts.Add((null, reste));
            var signe = q < 0 ? -1 : 1;
            if (entree is { } lieuE)
            {
                var valorise = achat || (code == TypesDocument.SEntree || code == TypesDocument.STransfert && sortie is null && e.Origine is null);
                var p = valorise ? prix : null;
                foreach (var (lot, qp) in parts)
                    await Inserer(db, l, lieuE, date, signe * qp, p, code == TypesDocument.AReception && p is not null, entId, e.Tiers, lot, ct);
            }
            if (sortie is { } lieuS)
                foreach (var (lot, qp) in parts) await Inserer(db, l, lieuS, date, -signe * qp, null, false, entId, e.Tiers, lot, ct);
        }
    }

    private sealed record MouvementLotSql(DateTimeOffset Date, decimal Quantite, long? Lot);
    private sealed record ComptageLotSql(long Id, DateTimeOffset Date, decimal Quantite, long? Lot, decimal? QuantiteLot);
    private sealed record LotInfoSql(long Id, string Numero, DateOnly? Limite, DateTimeOffset CreeLe);

    /// <summary>
    /// Lots en stock d'un article dans un lieu juste avant une date-heure (ReglesTracabilite.StockParLot : comptages
    /// répartis par lot, mouvements par lot), avec date limite et date d'entrée.
    /// </summary>
    private static async Task<List<LotEnStock>> LotsEnStockAsync(DbContext db, long ele, int lieu, DateTimeOffset date, CancellationToken ct)
    {
        var mvts = (await db.Database.SqlQuery<MouvementLotSql>($"""
            SELECT mvt_date AS date, mvt_quantite AS quantite, mvt_lot_id AS lot FROM stk_mouvement WHERE mvt_ele_id = {ele} AND mvt_lieu_id = {lieu}
            """).ToListAsync(ct)).Select(m => new QuantiteLot(ReglesStock.Minute(m.Date), m.Quantite, m.Lot)).ToList();
        var cpts = await db.Database.SqlQuery<ComptageLotSql>($"""
            SELECT c.cpt_id AS id, c.cpt_date AS date, c.cpt_quantite AS quantite, l.cpl_lot_id AS lot, l.cpl_quantite AS quantite_lot
            FROM stk_comptage c LEFT JOIN stk_comptage_lot l ON l.cpl_cpt_id = c.cpt_id WHERE c.cpt_ele_id = {ele} AND c.cpt_lieu_id = {lieu}
            """).ToListAsync(ct);
        var lignes = new List<QuantiteLot>();
        foreach (var g in cpts.GroupBy(c => c.Id))
        {
            var d = ReglesStock.Minute(g.First().Date);
            var parLot = g.Where(x => x.Lot is not null).ToList();
            lignes.AddRange(parLot.Select(x => new QuantiteLot(d, x.QuantiteLot ?? 0, x.Lot)));
            var reste = g.First().Quantite - parLot.Sum(x => x.QuantiteLot ?? 0);
            if (reste != 0 || parLot.Count == 0) lignes.Add(new QuantiteLot(d, reste, null));
        }
        // À la date de la sortie : les mouvements de la pièce ont été retirés avant d'être réécrits ; ceux des lignes
        // précédentes de la même pièce, déjà réécrits, sont comptés (deux lignes du même article ne prennent pas deux fois un lot).
        var stock = ReglesTracabilite.StockParLot(mvts, lignes, ReglesStock.Minute(date)).Where(s => s.Lot is not null).ToList();
        var ids = stock.Select(s => s.Lot!.Value).ToArray();
        var infos = (await db.Database.SqlQuery<LotInfoSql>($"SELECT lot_id AS id, lot_numero AS numero, lot_limite AS limite, lot_cree_le AS cree_le FROM stk_lot WHERE lot_id = ANY({ids})")
            .ToListAsync(ct)).ToDictionary(x => x.Id);
        return stock.Where(s => infos.ContainsKey(s.Lot!.Value)).Select(s =>
        {
            var i = infos[s.Lot!.Value];
            return new LotEnStock(i.Id, i.Numero, s.Quantite, i.Limite?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), i.CreeLe.UtcDateTime.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
        }).ToList();
    }

    /// <summary>Lot saisi sur une ligne (`lig_proprietes.lots`) : numéro, quantité en unité de stock, fabrication, date limite, coulée, norme.</summary>
    private sealed record LotLigne(string? Numero, JsonElement? Quantite, string? Fabrication, string? Limite, string? Coulee, string? Norme);

    private static List<LotLigne> LotsDe(string? json)
    {
        if (string.IsNullOrWhiteSpace(json) || json == "null") return [];
        try { return JsonSerializer.Deserialize<List<LotLigne>>(json, JsonCalcul.Options) ?? []; }
        catch (JsonException) { return []; }
    }

    private static decimal? Quantite(JsonElement? q) => q switch
    {
        { ValueKind: JsonValueKind.Number } n => n.GetDecimal(),
        { ValueKind: JsonValueKind.String } s when decimal.TryParse(s.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) => d,
        _ => null,
    };

    internal static List<LotReparti> LireLots(string? json) => LotsDe(json).Select(x => new LotReparti(x.Numero, Quantite(x.Quantite))).ToList();

    /// <summary>
    /// Lot d'un article : celui du même numéro (et du même fournisseur pour une entrée d'achat), sinon créé — à l'entrée avec
    /// la fabrication, la coulée, la norme et la date limite saisies (sinon proposée pour un article périssable, S24.7) ;
    /// pour une sortie, un lot inconnu est créé sans fournisseur.
    /// </summary>
    private static async Task<long> LotAsync(DbContext db, LigneSql l, string numero, long? tiers, bool entree, DateOnly reception, CancellationToken ct)
    {
        if (!entree)
        {
            var existant = await db.Database.SqlQuery<long?>($"""
                SELECT lot_id AS "Value" FROM stk_lot WHERE lot_ele_id = {l.EleId} AND upper(lot_numero) = upper({numero}) ORDER BY lot_id DESC LIMIT 1
                """).FirstOrDefaultAsync(ct);
            if (existant is long id) return id;
        }
        var saisi = LotsDe(l.Lots).FirstOrDefault(x => string.Equals(ReglesTracabilite.Numero(x.Numero), numero, StringComparison.OrdinalIgnoreCase));
        static DateOnly? Date(string? s) => DateOnly.TryParse(s, CultureInfo.InvariantCulture, out var d) ? d : null;
        var fabrication = entree ? Date(saisi?.Fabrication) : null;
        var limite = entree ? Date(saisi?.Limite) ?? ReglesTracabilite.DateLimite(new PeremptionArticle(l.Perissable, l.Duree, l.UniteDuree), fabrication, reception) : null;
        string? Texte(string? s) => entree && !string.IsNullOrWhiteSpace(s) ? s.Trim()[..Math.Min(60, s.Trim().Length)] : null;
        // Auteur : celui qui a modifié la pièce en dernier (sa validation), sinon son créateur.
        var auteur = await db.Database.SqlQuery<string>($"""
            SELECT coalesce(d.ent_modifie_par, d.ent_cree_par, 'logibtp') AS "Value" FROM document_ligne x JOIN document d ON d.ent_id = x.lig_ent_id WHERE x.lig_id = {l.LigId}
            """).FirstAsync(ct);
        return (await db.Database.SqlQuery<long>($"""
            INSERT INTO stk_lot (lot_ele_id, lot_numero, lot_tiers_id, lot_fabrication, lot_limite, lot_coulee, lot_norme, lot_cree_par)
            VALUES ({l.EleId}, {numero}, {tiers}, {fabrication}, {limite}, {Texte(saisi?.Coulee)}, {Texte(saisi?.Norme)}, {auteur})
            ON CONFLICT (lot_ele_id, coalesce(lot_tiers_id, 0), upper(lot_numero)) DO UPDATE
              SET lot_fabrication = coalesce(stk_lot.lot_fabrication, excluded.lot_fabrication), lot_limite = coalesce(stk_lot.lot_limite, excluded.lot_limite),
                  lot_coulee = coalesce(stk_lot.lot_coulee, excluded.lot_coulee), lot_norme = coalesce(stk_lot.lot_norme, excluded.lot_norme)
            RETURNING lot_id AS "Value"
            """).ToListAsync(ct))[0];
    }

    /// <summary>
    /// Lots des lignes à la validation (S24.2 : facultatifs) : une répartition en erreur est refusée (numéro vide, quantité,
    /// doublon, dépassement, numéro de série de plus d'une unité) ; une partie sans lot n'est jamais refusée.
    /// </summary>
    public static async Task ControlerLotsAsync(DbContext db, IReadOnlyList<DocumentLigneBtp> lignes, TypeDocument type, List<MessageCalcul> erreurs, CancellationToken ct)
    {
        if (!Concerne(type)) return;
        var avecLots = lignes.Where(l => l.LigArtId is not null && l.LigProprietes?.RootElement.ValueKind == JsonValueKind.Object
            && l.LigProprietes.RootElement.TryGetProperty("lots", out var x) && x.ValueKind == JsonValueKind.Array && x.GetArrayLength() > 0).ToList();
        if (avecLots.Count == 0) return;
        var ids = avecLots.Select(l => l.LigArtId!.Value).Distinct().ToArray();
        var suivis = (await db.Database.SqlQuery<SuiviSql>($"""
            SELECT e.ele_id AS ele, coalesce(s.sas_suivi, 'AUCUN') AS suivi, e.ele_unt_stock AS unite
            FROM element e LEFT JOIN stk_article_suivi s ON s.sas_ele_id = e.ele_id WHERE e.ele_id = ANY({ids})
            """).ToListAsync(ct)).ToDictionary(x => x.Ele);
        var quantites = await UnitesLignesBtp.QuantitesStockAsync(db, avecLots, ct);
        foreach (var l in avecLots)
        {
            // Les lots sont en unité de stock : comparés à la quantité de la ligne convertie (T1223d, S8-4) ; sans conversion,
            // la pièce est refusée par STK_UNITE.
            var a = suivis.GetValueOrDefault(l.LigArtId!.Value);
            var r = ReglesTracabilite.Repartir(quantites.GetValueOrDefault(l.LigId) ?? decimal.MaxValue,
                LireLots(l.LigProprietes!.RootElement.GetProperty("lots").GetRawText()), a?.Suivi ?? SuiviArticle.Aucun);
            foreach (var e in r.Erreurs.Select(e => e.Code).Distinct())
                erreurs.Add(new MessageCalcul(l.LigId, "STK_LOTS", $"Lots : {ReglesTracabilite.Messages.GetValueOrDefault(e, e)}"));
        }
    }

    private sealed record SuiviSql(long Ele, string Suivi, string? Unite);

    /// <summary>Entrées qui créent des lots (S24) : réception, entrée de stock, retour client ; la facture issue d'une réception n'écrit rien.</summary>
    private static readonly string[] EntreesLots = [TypesDocument.AReception, TypesDocument.SEntree, TypesDocument.VRetour];

    /// <summary>
    /// Avertissement à la validation (S24.2, jamais bloquant) : ligne d'entrée d'un article suivi par lot ou par numéro de
    /// série dont une partie reste sans lot (quantité convertie en unité de stock ; sans conversion, aucun lot saisi).
    /// </summary>
    public static async Task AvertirLotsAsync(DbContext db, IReadOnlyList<DocumentLigneBtp> lignes, TypeDocument type, List<MessageCalcul> avertissements, CancellationToken ct)
    {
        if (!EntreesLots.Contains(type.TydCode) || !await db.Database.SqlQuery<bool>($"SELECT f_module_actif('stock') AS \"Value\"").FirstAsync(ct)) return;
        var articles = lignes.Where(l => l.LigArtId is not null && l.LigTypePrix == "V").ToList();
        if (articles.Count == 0) return;
        var ids = articles.Select(l => l.LigArtId!.Value).Distinct().ToArray();
        var suivis = (await db.Database.SqlQuery<SuiviSql>($"""
            SELECT e.ele_id AS ele, s.sas_suivi AS suivi, e.ele_unt_stock AS unite
            FROM element e JOIN stk_article_suivi s ON s.sas_ele_id = e.ele_id WHERE e.ele_id = ANY({ids}) AND s.sas_suivi <> 'AUCUN'
            """).ToListAsync(ct)).ToDictionary(x => x.Ele);
        var quantites = await UnitesLignesBtp.QuantitesStockAsync(db, [.. articles.Where(l => suivis.ContainsKey(l.LigArtId!.Value))], ct);
        foreach (var l in articles)
        {
            if (!suivis.TryGetValue(l.LigArtId!.Value, out var a)) continue;
            var lots = l.LigProprietes?.RootElement.ValueKind == JsonValueKind.Object && l.LigProprietes.RootElement.TryGetProperty("lots", out var x) ? LireLots(x.GetRawText()) : [];
            var quantite = quantites.GetValueOrDefault(l.LigId);
            var r = ReglesTracabilite.Repartir(quantite ?? 0, lots, a.Suivi);
            if (quantite is not null ? r.Avertissements.Count > 0 : lots.Count == 0)
                avertissements.Add(new MessageCalcul(l.LigId, "STK_LOTS_MANQUANTS",
                    $"Ligne {l.LigNumerotation} ({l.LigCode}) : {(quantite is not null ? $"{ArrondiCalcul.FormatNombre(r.SansLot)} {a.Unite} sans lot" : "aucun lot saisi")} ({(a.Suivi == SuiviArticle.Serie ? "article suivi par numéro de série" : "article suivi par lot")})"));
        }
    }

    private static Task<int> Inserer(DbContext db, LigneSql l, int lieu, DateTimeOffset date, decimal q, decimal? prix, bool provisoire, long entId, long? tiers, long? lot,
        CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO stk_mouvement (mvt_ele_id, mvt_lieu_id, mvt_date, mvt_quantite, mvt_prix, mvt_prix_initial, mvt_provisoire, mvt_origine, mvt_ent_id, mvt_lig_id, mvt_tiers_id,
                                       mvt_lot_id, mvt_emp_id)
            VALUES ({l.EleId}, {lieu}, {date}, {q}, {prix}, {prix}, {provisoire}, 'DOCUMENT', {entId}, {l.LigId}, {tiers}, {lot},
                    (SELECT a.sae_emp_id FROM stk_article_emplacement a JOIN stk_emplacement x ON x.emp_id = a.sae_emp_id
                     WHERE a.sae_ele_id = {l.EleId} AND x.emp_lieu_id = {lieu} ORDER BY a.sae_ordre LIMIT 1))
            """, ct);

    /// <summary>Quantité de la ligne dans l'unité de stock (conversions de l'article), arrondie à la précision de l'unité (S22).</summary>
    private static decimal Convertir(LigneSql l) =>
        ArrondiCalcul.Arrondir(l.Qte * Ratio(l.Unite, new UnitesArticle(l.UniteStock, l.Unites, l.Proprietes, l.Poids, l.Surface, l.SurfacePeinture, l.Volume,
            l.Hauteur, l.Largeur, l.Epaisseur, l.Longueur)), l.Precision);

    /// <summary>Unités d'un article : unité de stock, conversions par formule, données des formules.</summary>
    public sealed record UnitesArticle(string UniteStock, string Unites, string Proprietes, decimal? Poids, decimal? Surface, decimal? SurfacePeinture,
        decimal? Volume, decimal? Hauteur, decimal? Largeur, decimal? Epaisseur, decimal? Longueur);

    /// <summary>Quantité en unité de stock pour 1 unité donnée (1 si l'unité est vide, celle du stock ou sans correspondance).</summary>
    public static decimal Ratio(string? unite, UnitesArticle a) => RatioOuNull(unite, a) ?? 1;

    /// <summary>Quantité en unité de stock pour 1 unité donnée ; null sans correspondance (unité, donnée technique, formule).</summary>
    public static decimal? RatioOuNull(string? unite, UnitesArticle a)
    {
        try { return CalculElement.Ratio(string.IsNullOrEmpty(unite) ? a.UniteStock : unite, Entree(a)); }
        catch (ErreurCalcul) { return null; }
    }

    /// <summary>Entrée du calcul d'unités d'un article : unité de stock, unités déclarées, données des formules.</summary>
    public static EntreeElement Entree(UnitesArticle a)
    {
        var techniques = new Dictionary<string, decimal?>
        {
            ["poids"] = a.Poids, ["surface"] = a.Surface, ["surface_peinture"] = a.SurfacePeinture, ["volume"] = a.Volume, ["hauteur"] = a.Hauteur,
            ["largeur"] = a.Largeur, ["epaisseur"] = a.Epaisseur, ["longueur"] = a.Longueur,
        };
        using var unites = JsonDocument.Parse(a.Unites);
        using var proprietes = JsonDocument.Parse(a.Proprietes);
        return new EntreeElement
        {
            UniteStock = a.UniteStock, Unites = ServiceBibliotheque.Unites(unites.RootElement),
            Donnees = ServiceBibliotheque.Donnees(proprietes.RootElement, techniques),
        };
    }

    /// <summary>Contrôle à la validation : date du mouvement à venir refusée (S10), lieux d'un transfert différents.</summary>
    public static void Controler(DocumentBtp d, TypeDocument type, List<MessageCalcul> erreurs)
    {
        if (!Concerne(type)) return;
        if (d.EntDateMouvement is { } dm && dm > DateTimeOffset.UtcNow.AddMinutes(1))
            erreurs.Add(new MessageCalcul(null, "STK_DATE_FUTURE", "Date du mouvement de stock à venir"));
        if (type.TydCode == TypesDocument.STransfert && d.EntStkOrigineId is null && d.EntStkDestinationId is null)
            erreurs.Add(new MessageCalcul(null, "STK_LIEUX", "Transfert : origine ou destination obligatoire"));
        if (type.TydCode == TypesDocument.STransfert && d.EntStkOrigineId is not null && d.EntStkOrigineId == d.EntStkDestinationId)
            erreurs.Add(new MessageCalcul(null, "STK_LIEUX", "Transfert : origine et destination identiques"));
        if (type.TydCode == TypesDocument.SEntree && d.EntStkDestinationId is null)
            erreurs.Add(new MessageCalcul(null, "STK_LIEUX", "Entrée de stock : destination obligatoire"));
        if (type.TydCode == TypesDocument.SSortie && d.EntStkOrigineId is null)
            erreurs.Add(new MessageCalcul(null, "STK_LIEUX", "Sortie de stock : origine obligatoire"));
    }

    /// <summary>
    /// Posé dans les éléments de la requête par la borne : l'article est déjà pris par le salarié, sa sortie reste acceptée
    /// (la pièce attend la validation du magasinier), seulement avertie.
    /// </summary>
    public const string ElementBorne = "logibtp.stock.borne";

    private static readonly string[] PiecesStock = [TypesDocument.SEntree, TypesDocument.SSortie, TypesDocument.STransfert];

    private sealed record LieuPresentSql(string Code, bool Tenu);
    private sealed record PresentSql(long EleId, decimal Quantite, DateTimeOffset? DernierComptage);
    private sealed record GestionSql(long EleId, string? Code);

    /// <summary>Sortie d'un article du lieu d'origine : demandé, présent et réservé par d'autres pièces, en unité de stock.</summary>
    public sealed record SortieArticle(long LigId, string? Code, string Lieu, decimal Demande, decimal Present, decimal Reserve, string? Unite)
    {
        public bool Negatif => Present < Demande;
        public bool AuDelaDuDisponible => Present - Reserve < Demande;
        public string Message => Reserve > 0
            ? $"{Code} : {N(Demande)} {Unite} à sortir pour {N(Present)} en stock à {Lieu}, dont {N(Reserve)} réservé(s)"
            : $"{Code} : {N(Demande)} {Unite} à sortir pour {N(Present)} en stock à {Lieu}";
        private static string N(decimal v) => ArrondiCalcul.FormatNombre(v);
    }

    /// <summary>Articles d'une entrée, d'une sortie ou d'un transfert non gérés en stock (S12-1) : la pièce serait validée sans effet.</summary>
    public static async Task ControlerGestionAsync(DbContext db, IReadOnlyList<DocumentLigneBtp> lignes, TypeDocument type, List<MessageCalcul> erreurs, CancellationToken ct)
    {
        if (!PiecesStock.Contains(type.TydCode)) return;
        var articles = lignes.Where(l => l.LigArtId is not null && l.LigTypePrix == "V").ToList();
        var ids = articles.Select(l => l.LigArtId!.Value).Distinct().ToArray();
        if (ids.Length == 0) return;
        var hors = (await db.Database.SqlQuery<GestionSql>($"SELECT ele_id, ele_code AS code FROM element WHERE ele_id = ANY({ids}) AND ele_type = 'ARTICLE' AND ele_gestion <> 'STOCK'")
            .ToListAsync(ct)).ToDictionary(x => x.EleId, x => x.Code);
        foreach (var l in articles.Where(l => hors.ContainsKey(l.LigArtId!.Value)))
            erreurs.Add(new MessageCalcul(l.LigId, ErreursPieceStock.ArticleNonGere,
                $"{hors[l.LigArtId!.Value]} n'est pas géré en stock : la pièce n'aurait aucun effet (fiche de l'article, « Gestion »)"));
    }

    /// <summary>
    /// Sorties et transferts d'un lieu qui tient un stock (Q18) : articles demandés au-delà du disponible (en stock moins
    /// réservé par d'autres pièces que celles dont vient la sortie). Un mouvement antérieur au dernier comptage ne change
    /// pas le stock présent : il n'est pas contrôlé.
    /// </summary>
    public static async Task<List<SortieArticle>> SortiesAuDelaAsync(DbContext db, DocumentBtp d, IReadOnlyList<DocumentLigneBtp> lignes, TypeDocument type, CancellationToken ct)
    {
        if (type.TydCode is not (TypesDocument.SSortie or TypesDocument.STransfert) || d.EntStkOrigineId is not { } origine) return [];
        if (!await db.Database.SqlQuery<bool>($"SELECT f_module_actif('stock') AS \"Value\"").FirstAsync(ct)) return [];
        var lieu = await db.Database.SqlQuery<LieuPresentSql>($"SELECT cha_code AS code, (cha_depot OR cha_stock_tenu) AS tenu FROM chantier WHERE cha_id = {origine}").FirstOrDefaultAsync(ct);
        if (lieu is not { Tenu: true }) return [];
        var ids = lignes.Where(l => l.LigArtId is not null && l.LigTypePrix == "V").Select(l => l.LigArtId!.Value).Distinct().ToArray();
        var geres = (await db.Database.SqlQuery<GestionSql>($"SELECT ele_id, ele_unt_stock AS code FROM element WHERE ele_id = ANY({ids}) AND ele_type = 'ARTICLE' AND ele_gestion = 'STOCK'")
            .ToListAsync(ct)).ToDictionary(x => x.EleId, x => x.Code);
        var articles = lignes.Where(l => l.LigTypePrix == "V" && l.LigArtId is { } a && geres.ContainsKey(a)).ToList();
        if (articles.Count == 0) return [];
        var quantites = await UnitesLignesBtp.QuantitesStockAsync(db, articles, ct);
        var presents = (await db.Database.SqlQuery<PresentSql>($"SELECT ele_id, quantite, dernier_comptage FROM v_stk_stock WHERE lieu_id = {origine} AND ele_id = ANY({ids})")
            .ToListAsync(ct)).ToDictionary(x => x.EleId);
        var sources = await db.Database.SqlQuery<long>($"""
            SELECT DISTINCT s.lig_ent_id AS "Value" FROM document_ligne_lien k JOIN document_ligne s ON s.lig_id = k.lil_source_lig_id
            JOIN document_ligne c ON c.lig_id = k.lil_cible_lig_id WHERE c.lig_ent_id = {d.EntId}
            """).ToListAsync(ct);
        var reserves = (await SpecialisationStockBtp.PrevisionsLieuAsync(db, origine, ct))
            .Where(p => p.Type == "SORTIE" && !sources.Contains(p.EntId)).ToLookup(p => p.Ele, p => p.Quantite);
        var date = Minute(d.EntDateMouvement);
        var r = new List<SortieArticle>();
        foreach (var g in articles.GroupBy(l => l.LigArtId!.Value))
        {
            var demande = g.Sum(l => quantites.GetValueOrDefault(l.LigId) ?? 0);
            var present = presents.GetValueOrDefault(g.Key);
            if (demande <= 0 || present?.DernierComptage is { } c && date <= c) continue;
            var l = g.First();
            var x = new SortieArticle(l.LigId, l.LigCode, lieu.Code, demande, present?.Quantite ?? 0, reserves[g.Key].Sum(), geres[g.Key]);
            if (x.AuDelaDuDisponible) r.Add(x);
        }
        return r;
    }

    /// <summary>Sortie qui rendrait négatif le stock du lieu : refusée, sauf droit FORCER ou saisie à la borne (avertissement seul).</summary>
    public static async Task ControlerSortiesAsync(DbContext db, DocumentBtp d, IReadOnlyList<DocumentLigneBtp> lignes, TypeDocument type, HttpContext? requete,
        List<MessageCalcul> erreurs, CancellationToken ct)
    {
        var negatives = (await SortiesAuDelaAsync(db, d, lignes, type, ct)).Where(x => x.Negatif).ToList();
        if (negatives.Count == 0 || requete?.Items.ContainsKey(ElementBorne) == true) return;
        if (requete is not null && await EnvoiFactureBtp.ForceAsync(type, Utilisateur.Depuis(requete), requete.RequestServices.GetService<IDroits>(), ct)) return;
        erreurs.AddRange(negatives.Select(x => new MessageCalcul(x.LigId, ErreursPieceStock.Negatif, $"{x.Message} : le stock deviendrait négatif")));
    }

    /// <summary>Avertissement avant la validation : sortie au-delà du disponible (Q18).</summary>
    public static async Task AvertirSortiesAsync(DbContext db, DocumentBtp d, IReadOnlyList<DocumentLigneBtp> lignes, TypeDocument type, List<MessageCalcul> avertissements,
        CancellationToken ct) =>
        avertissements.AddRange((await SortiesAuDelaAsync(db, d, lignes, type, ct)).Select(x => new MessageCalcul(x.LigId, AvertissementsGestion.StockDisponible,
            x.Negatif ? $"{x.Message} : le stock deviendrait négatif" : x.Message)));
}
