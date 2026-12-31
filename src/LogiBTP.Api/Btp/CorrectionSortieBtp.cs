using System.Globalization;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>Ligne corrigée : quantité réellement sortie, en unité de stock (0 : l'article n'était pas sorti).</summary>
public sealed record LigneCorrigee(long Ele, decimal Quantite);
public sealed record SaisieCorrectionSortie(List<LigneCorrigee>? Lignes);

/// <summary>Sortie à corriger : ce qui décide du refus.</summary>
public sealed record EtatSortie(bool Transfert, bool Validee, bool Annulee, bool DuDepot, bool AValider, bool DejaCorrigee,
    IReadOnlyList<string> Rendus, IReadOnlyList<string> Suivis);

/// <summary>
/// Correction d'une sortie du magasin (campagne T1231a, M4, Q4 a) : en une transaction, retour de la sortie d'origine puis
/// nouvelle sortie aux quantités saisies (même dépôt, même bénéficiaire, à la date de la sortie d'origine hors clôture du stock). Aucune pièce
/// validée n'est modifiée ; les trois pièces sont liées (liens de copie) et les deux nouvelles portent
/// <c>ent_proprietes.correction_sortie</c> = groupe de la sortie d'origine.
/// </summary>
public static class CorrectionSortieBtp
{
    public const string Marque = "correction_sortie";

    /// <summary>Motif de refus de la correction, null si la sortie se corrige.</summary>
    public static (string Code, string Message)? Refus(EtatSortie e)
    {
        if (!e.Transfert || !e.DuDepot) return ("STK_CORRECTION_PIECE", "Seule une sortie du magasin (dépôt vers un chantier ou une dotation) se corrige");
        if (e.Annulee) return ("STK_CORRECTION_ANNULEE", "Cette sortie est annulée ou remplacée");
        if (!e.Validee) return ("STK_CORRECTION_NON_VALIDEE", "Cette sortie n'est pas validée : modifiez la pièce");
        if (e.AValider) return ("STK_CORRECTION_A_VALIDER", "Saisie de la borne à valider : validez-la ou refusez-la d'abord");
        if (e.DejaCorrigee) return ("STK_CORRECTION_DEJA", "Cette sortie a déjà été corrigée");
        if (e.Rendus.Count > 0)
            return ("STK_CORRECTION_RENDUE", $"Des articles ont déjà été rendus depuis cette sortie ({string.Join(", ", e.Rendus)}) : corrigez par un retour puis une nouvelle sortie");
        if (e.Suivis.Count > 0)
            return ("STK_CORRECTION_SUIVI", $"Articles suivis par lot ou numéro de série ({string.Join(", ", e.Suivis)}) : corrigez par un retour puis une nouvelle sortie");
        return null;
    }

    /// <summary>
    /// Lignes de la nouvelle sortie à partir des quantités d'origine et des quantités saisies (article absent de la saisie :
    /// inchangé). Refus : article étranger à la sortie, quantité négative, rien de changé, tout à zéro (c'est un retour).
    /// </summary>
    public static List<LigneMagasin> NouvellesLignes(IReadOnlyList<LigneMagasin> origine, IReadOnlyList<LigneCorrigee>? saisie)
    {
        if (saisie is null || saisie.Count == 0 || saisie.Any(l => l.Quantite < 0) || saisie.Select(l => l.Ele).Distinct().Count() != saisie.Count
            || saisie.Any(l => origine.All(o => o.Ele != l.Ele)))
            throw ExceptionMetier.Invalide("STK_QUANTITE", "Quantités positives ou nulles, sur les articles de la sortie");
        var nouvelles = origine.Select(o => new LigneMagasin(o.Ele, saisie.FirstOrDefault(l => l.Ele == o.Ele)?.Quantite ?? o.Quantite)).ToList();
        if (nouvelles.Zip(origine).All(x => x.First.Quantite == x.Second.Quantite))
            throw ExceptionMetier.Invalide("STK_CORRECTION_IDENTIQUE", "Aucune quantité modifiée");
        if (nouvelles.All(l => l.Quantite == 0))
            throw ExceptionMetier.Invalide("STK_CORRECTION_VIDE", "Rien n'est sorti : saisissez un retour");
        return nouvelles.Where(l => l.Quantite > 0).ToList();
    }

    private sealed record PieceSql(long EntId, long Groupe, string? Numero, string Type, bool Verrouillee, string Statut, bool Reference,
        int? Origine, int? Destination, bool OrigineDepot, bool DestinationDepot, bool AValider, DateTimeOffset Date, int? Salarie, string? Beneficiaire);
    private sealed record ArticleSortiSql(long Ele, string Code, string? Libelle, string? Unite, decimal Quantite, bool Suivi);
    private sealed record SortieSql(long EntId, string? Numero, DateTimeOffset? Date, string? Beneficiaire);

    private sealed record Analyse(PieceSql Piece, List<ArticleSortiSql> Articles, (string Code, string Message)? Refus);

    private static async Task<Analyse> AnalyserAsync(LogiBtpContext db, long entId, CancellationToken ct)
    {
        var p = (await db.Database.SqlQuery<PieceSql>($"""
            SELECT d.ent_id, coalesce(d.ent_groupe_id, d.ent_id) AS groupe, d.ent_numero AS numero, t.tyd_code AS type, d.ent_verrouille AS verrouillee,
                   s.std_code AS statut, d.ent_is_reference AS reference, d.ent_stk_origine_id AS origine, d.ent_stk_destination_id AS destination,
                   coalesce(o.cha_depot, FALSE) AS origine_depot, coalesce(x.cha_depot, FALSE) AS destination_depot, coalesce(d.ent_stk_a_valider, FALSE) AS a_valider,
                   coalesce(d.ent_date_mouvement, (SELECT min(m.mvt_date) FROM stk_mouvement m WHERE m.mvt_ent_id = d.ent_id), d.ent_cree_le) AS date,
                   b.sal_id AS salarie, coalesce(b.sal_prenom || ' ' || b.sal_nom, x.cha_code || ' – ' || x.cha_libelle) AS beneficiaire
            FROM document d
            JOIN type_document t ON t.tyd_id = d.ent_tyd_id
            JOIN statut_document s ON s.std_id = d.ent_std_id
            LEFT JOIN chantier o ON o.cha_id = d.ent_stk_origine_id
            LEFT JOIN chantier x ON x.cha_id = d.ent_stk_destination_id
            LEFT JOIN salarie b ON b.sal_cha_dotation_id = d.ent_stk_destination_id
            WHERE d.ent_id = {entId}
            """).ToListAsync(ct)).FirstOrDefault() ?? throw ExceptionMetier.Introuvable("Sortie");
        // Quantités réellement mouvementées au dépôt, en unité de stock (quelle que soit l'unité de la ligne).
        var articles = await db.Database.SqlQuery<ArticleSortiSql>($"""
            SELECT e.ele_id AS ele, e.ele_code AS code, e.ele_libelle AS libelle, e.ele_unt_stock AS unite, -sum(m.mvt_quantite) AS quantite,
                   bool_or(coalesce(sv.sas_suivi, 'AUCUN') <> 'AUCUN') AS suivi
            FROM stk_mouvement m JOIN element e ON e.ele_id = m.mvt_ele_id LEFT JOIN stk_article_suivi sv ON sv.sas_ele_id = e.ele_id
            WHERE m.mvt_ent_id = {entId} AND m.mvt_lieu_id = {p.Origine}
            GROUP BY e.ele_id, e.ele_code, e.ele_libelle, e.ele_unt_stock
            HAVING -sum(m.mvt_quantite) > 0
            ORDER BY e.ele_code
            """).ToListAsync(ct);
        var marque = p.Groupe.ToString(CultureInfo.InvariantCulture);
        var deja = await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM document d JOIN v_document_valable v ON v.ent_id = d.ent_id AND NOT v.annule
                           WHERE d.ent_proprietes ->> {Marque} = {marque}) AS "Value"
            """).FirstAsync(ct);
        // Les retours saisis à la main ne sont liés à aucune sortie : tout retour ou rebut du même bénéficiaire, depuis la
        // sortie, sur un de ses articles (hors retours de correction d'autres sorties) interdit la correction.
        var ids = articles.Select(a => a.Ele).ToArray();
        var rendus = await db.Database.SqlQuery<string>($"""
            SELECT DISTINCT e.ele_code AS "Value"
            FROM document d
            JOIN v_document_valable v ON v.ent_id = d.ent_id AND NOT v.annule
            JOIN type_document t ON t.tyd_id = d.ent_tyd_id
            JOIN document_ligne l ON l.lig_ent_id = d.ent_id
            JOIN element e ON e.ele_id = l.lig_art_id
            WHERE t.tyd_code = ANY({new[] { TypesDocument.STransfert, TypesDocument.SSortie }}) AND d.ent_stk_origine_id = {p.Destination}
              AND d.ent_id <> {entId} AND l.lig_art_id = ANY({ids}) AND d.ent_proprietes ->> {Marque} IS NULL
              AND coalesce(d.ent_date_mouvement, d.ent_cree_le) >= date_trunc('minute', {p.Date}::timestamptz)
            """).ToListAsync(ct);
        var etat = new EtatSortie(p.Type == TypesDocument.STransfert, p.Verrouillee && p.Reference, p.Statut is StatutsDocument.Annule or StatutsDocument.Remplace,
            p.OrigineDepot && p.Destination is not null && !p.DestinationDepot, p.AValider, deja, rendus, articles.Where(a => a.Suivi).Select(a => a.Code).ToList());
        var refus = Refus(etat) ?? (articles.Count == 0 ? ("STK_CORRECTION_PIECE", "Cette sortie n'a mouvementé aucun article") : null);
        return new Analyse(p, articles, refus);
    }

    public static RouteGroupBuilder MapCorrectionSortie(this RouteGroupBuilder api)
    {
        var g = api.MapGroup("/stock/magasin/sorties");
        // Sorties du dépôt encore à corriger, les plus récentes d'abord.
        g.MapGet("", async (int lieu, LogiBtpContext db, CancellationToken ct) => await db.Database.SqlQuery<SortieSql>($"""
            SELECT d.ent_id, d.ent_numero AS numero, coalesce(d.ent_date_mouvement, d.ent_cree_le) AS date,
                   coalesce(b.sal_prenom || ' ' || b.sal_nom, x.cha_code || ' – ' || x.cha_libelle) AS beneficiaire
            FROM document d
            JOIN v_document_valable v ON v.ent_id = d.ent_id AND NOT v.annule
            JOIN type_document t ON t.tyd_id = d.ent_tyd_id
            JOIN chantier x ON x.cha_id = d.ent_stk_destination_id AND NOT x.cha_depot
            LEFT JOIN salarie b ON b.sal_cha_dotation_id = d.ent_stk_destination_id
            WHERE t.tyd_code = {TypesDocument.STransfert} AND d.ent_stk_origine_id = {lieu} AND NOT coalesce(d.ent_stk_a_valider, FALSE)
              AND NOT EXISTS (SELECT 1 FROM document c JOIN v_document_valable w ON w.ent_id = c.ent_id AND NOT w.annule
                              WHERE c.ent_proprietes ->> {Marque} = coalesce(d.ent_groupe_id, d.ent_id)::text)
            ORDER BY 3 DESC, d.ent_id DESC LIMIT 50
            """).ToListAsync(ct));
        // Lignes d'une sortie et, s'il y en a un, le motif qui interdit sa correction.
        g.MapGet("/{id:long}/correction", async (long id, LogiBtpContext db, CancellationToken ct) =>
        {
            var a = await AnalyserAsync(db, id, ct);
            return Results.Ok(new
            {
                ent_id = id, numero = a.Piece.Numero, date = a.Piece.Date, beneficiaire = a.Piece.Beneficiaire,
                refus = a.Refus?.Message,
                lignes = a.Articles.Select(x => new { ele = x.Ele, code = x.Code, libelle = x.Libelle, unite = x.Unite, quantite = x.Quantite }),
            });
        });
        g.MapPost("/{id:long}/correction", async (long id, SaisieCorrectionSortie s, HttpContext http, LogiBtpContext db,
            DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents, CancellationToken ct) =>
        {
            var u = Utilisateur.Depuis(http);
            if (!await MagasinBtp.PeutGererAsync(db, u, ct)) throw SpecialisationStockBtp.Refus();
            await using var tx = await db.Unite().CommencerAsync(ct);
            // Deux corrections simultanées : la seconde attend la première, puis la voit.
            await db.Database.SqlQuery<long>($"SELECT ent_id AS \"Value\" FROM document WHERE ent_id = {id} FOR UPDATE").ToListAsync(ct);
            var a = await AnalyserAsync(db, id, ct);
            if (a.Refus is { } refus) throw ExceptionMetier.Invalide(refus.Code, refus.Message);
            var p = a.Piece;
            var origine = a.Articles.Select(x => new LigneMagasin(x.Ele, x.Quantite)).ToList();
            var nouvelles = NouvellesLignes(origine, s.Lignes);
            int depot = p.Origine!.Value, cible = p.Destination!.Value;
            // Datées comme la sortie d'origine ; si une clôture du stock couvre cette date, datées de maintenant (ses valeurs
            // sont déjà arrêtées).
            var cloturee = await db.Database.SqlQuery<bool>($"SELECT EXISTS (SELECT 1 FROM stk_cloture WHERE clo_etat = 'ACTIVE' AND clo_date >= {p.Date}) AS \"Value\"").FirstAsync(ct);
            DateTimeOffset? date = cloturee ? null : p.Date;
            // Retour d'abord : la nouvelle sortie dispose des quantités rendues.
            var retour = await MagasinBtp.PieceAsync(db, documents, TypesDocument.STransfert, cible, depot, cible, origine,
                $"Correction de la sortie {p.Numero} : retour", date, u, ct);
            var sortie = await MagasinBtp.PieceAsync(db, documents, TypesDocument.STransfert, depot, cible, cible, nouvelles,
                $"Sortie corrigée (remplace la sortie {p.Numero})", date, u, ct);
            var ids = new[] { retour.EntId, sortie.EntId };
            var marque = p.Groupe.ToString(CultureInfo.InvariantCulture);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE document SET ent_proprietes = coalesce(ent_proprietes, jsonb_build_object()) || jsonb_build_object({Marque}::text, {marque}::text) WHERE ent_id = ANY({ids})
                """, ct);
            db.DocumentsLien.AddRange(
                new DocumentLien { LieSourceEntId = id, LieCibleEntId = retour.EntId, LieType = "COPIE" },
                new DocumentLien { LieSourceEntId = id, LieCibleEntId = sortie.EntId, LieType = "COPIE" },
                new DocumentLien { LieSourceEntId = retour.EntId, LieCibleEntId = sortie.EntId, LieType = "COPIE" });
            await db.SaveChangesAsync(ct);
            if (p.Salarie is { } sal) await MagasinBtp.MarquerDotationAsync(db, ids, sal, ct);
            await tx.CommitAsync(ct);
            return Results.Ok(new[] { retour, sortie });
        });
        return api;
    }
}
