using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Sav;
using LogiBTP.Socle;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>Pièce prise dans un dépôt, saisie au compte rendu : article géré en stock, quantité en unité de stock.</summary>
public sealed record PieceSavSaisie(long Article, decimal Quantite, int Lieu);

/// <summary>Pièce d'un compte rendu ; <c>Piece</c> : pièce de stock qui l'a sortie (null : sortie à faire au bureau).</summary>
public sealed record PieceSav(long Id, long IsvId, long Article, string Code, string Libelle, string Unite, decimal Quantite, int Lieu, string LieuCode, long? LigneStock, long? Piece, string? Numero);

/// <summary>
/// Bon d'intervention SAV (campagne T1223d, Q19) : pièces prises au stock et équipement de la demande. Les articles saisis
/// au compte rendu sortent du dépôt par un transfert validé vers le chantier de l'intervention (comme une sortie du
/// magasin). Comme à la borne, l'article est déjà pris : une sortie au-delà du stock est signalée, pas refusée.
/// </summary>
public static class PiecesSavBtp
{
    private sealed record DepotSav(int Id, string Code, string Libelle);
    private sealed record ArticleSav(long Id, string Code, string Libelle, string Unite, decimal Quantite);
    private sealed record EquipementSql(long Id, string Numero, string? Libelle, string? Article, string? ArticleLibelle, DateOnly? Pose, int? GarantieMois, DateOnly? FinGarantie);
    private sealed record InterventionSql(string? Numero, DateOnly Le, string Constat, string Travaux, bool Terminee);

    /// <summary>Dépôts ouverts et, pour l'un d'eux, articles en stock dont le code ou le libellé contient la recherche.</summary>
    public static async Task<object> ArticlesAsync(LogiBtpContext db, int? lieu, string? recherche, CancellationToken ct)
    {
        if (!await db.Database.SqlQuery<bool>($"SELECT f_module_actif('stock') AS \"Value\"").FirstAsync(ct))
            return new { depots = Array.Empty<DepotSav>(), articles = Array.Empty<ArticleSav>() };
        var motif = $"%{(recherche ?? "").Trim()}%";
        return new
        {
            depots = await db.Database.SqlQuery<DepotSav>($"""
                SELECT cha_id AS id, cha_code AS code, cha_libelle AS libelle FROM chantier WHERE cha_depot AND cha_statut = 'OUVERT' ORDER BY cha_code
                """).ToListAsync(ct),
            articles = lieu is null ? [] : await db.Database.SqlQuery<ArticleSav>($"""
                SELECT e.ele_id AS id, e.ele_code AS code, coalesce(e.ele_libelle, e.ele_code) AS libelle, e.ele_unt_stock AS unite, v.quantite
                FROM v_stk_stock v JOIN element e ON e.ele_id = v.ele_id
                WHERE v.lieu_id = {lieu} AND v.quantite > 0 AND e.ele_type = 'ARTICLE' AND e.ele_gestion = 'STOCK' AND (e.ele_code ILIKE {motif} OR e.ele_libelle ILIKE {motif})
                ORDER BY e.ele_code LIMIT 50
                """).ToListAsync(ct),
        };
    }

    /// <summary>Pièces saisies : quantités positives, articles gérés en stock, lieux de type dépôt.</summary>
    public static async Task ControlerAsync(LogiBtpContext db, IReadOnlyList<PieceSavSaisie> pieces, CancellationToken ct)
    {
        if (pieces.Count == 0) return;
        if (pieces.Any(p => p.Quantite <= 0)) throw ExceptionMetier.Invalide("TERRAIN_SAV_QUANTITE", "Quantité positive obligatoire pour chaque pièce");
        var articles = pieces.Select(p => p.Article).Distinct().ToArray();
        var lieux = pieces.Select(p => p.Lieu).Distinct().ToArray();
        if (await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM element WHERE ele_id = ANY({articles}) AND ele_type = 'ARTICLE' AND ele_gestion = 'STOCK'").FirstAsync(ct) != articles.Length)
            throw ExceptionMetier.Invalide("STK_ARTICLE", "Article non géré en stock");
        if (await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM chantier WHERE cha_id = ANY({lieux}) AND cha_depot").FirstAsync(ct) != lieux.Length)
            throw ExceptionMetier.Invalide("STK_LIEU", "Dépôt inconnu");
    }

    /// <summary>Pièces enregistrées avec le compte rendu, dans sa transaction ; elles sortent du stock ensuite.</summary>
    public static async Task EnregistrerAsync(LogiBtpContext db, long isv, IReadOnlyList<PieceSavSaisie> pieces, CancellationToken ct)
    {
        for (var i = 0; i < pieces.Count; i++)
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO intervention_sav_piece (isp_isv_id, isp_ordre, isp_ele_id, isp_quantite, isp_lieu_id) VALUES ({isv}, {i + 1}, {pieces[i].Article}, {pieces[i].Quantite}, {pieces[i].Lieu})
                """, ct);
    }

    /// <summary>
    /// Sorties du stock d'un compte rendu : une pièce validée par dépôt, ses lignes rattachées à celles du bon. Renvoie les
    /// avertissements de stock. Une erreur annule toutes les sorties du compte rendu, qui restent à faire.
    /// </summary>
    public static async Task<List<string>> SortirAsync(LogiBtpContext db, DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents, HttpContext http,
        long isv, int chantier, string? ordre, Utilisateur u, CancellationToken ct)
    {
        var pieces = (await LireAsync(db, isv, null, ct)).Where(p => p.LigneStock is null).ToList();
        var avertissements = new List<string>();
        if (pieces.Count == 0) return avertissements;
        http.Items[MouvementsStockBtp.ElementBorne] = true;
        try
        {
            await using var tx = await db.Unite().CommencerAsync(ct);
            foreach (var g in pieces.GroupBy(p => p.Lieu))
            {
                var bon = g.ToList();
                var r = await MagasinBtp.PieceAsync(db, documents, TypesDocument.STransfert, g.Key, chantier, chantier, [.. bon.Select(p => new LigneMagasin(p.Article, p.Quantite))],
                    $"Intervention SAV {ordre}".Trim(), null, u, ct);
                avertissements.AddRange(r.Avertissements ?? []);
                var lignes = await db.Database.SqlQuery<long>($"SELECT lig_id AS \"Value\" FROM document_ligne WHERE lig_ent_id = {r.EntId} AND lig_art_id IS NOT NULL ORDER BY lig_ordre").ToListAsync(ct);
                for (var i = 0; i < bon.Count; i++)
                    await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE intervention_sav_piece SET isp_lig_id = {lignes[i]} WHERE isp_id = {bon[i].Id}", ct);
            }
            await tx.CommitAsync(ct);
        }
        catch
        {
            // Pièce de stock abandonnée : ses entités suivies ne repartent pas avec l'écriture suivante.
            db.ChangeTracker.Clear();
            throw;
        }
        finally
        {
            http.Items.Remove(MouvementsStockBtp.ElementBorne);
        }
        return avertissements;
    }

    /// <summary>Pièces des comptes rendus d'un ordre, ou d'un seul compte rendu, dans l'ordre de saisie.</summary>
    private static Task<List<PieceSav>> LireAsync(LogiBtpContext db, long? isv, long? ent, CancellationToken ct) =>
        db.Database.SqlQuery<PieceSav>($"""
            SELECT p.isp_id AS id, p.isp_isv_id AS isv_id, p.isp_ele_id AS article, e.ele_code AS code, coalesce(e.ele_libelle, e.ele_code) AS libelle, e.ele_unt_stock AS unite,
                   p.isp_quantite AS quantite, p.isp_lieu_id AS lieu, c.cha_code AS lieu_code, p.isp_lig_id AS ligne_stock, l.lig_ent_id AS piece, d.ent_numero AS numero
            FROM intervention_sav_piece p JOIN intervention_sav i ON i.isv_id = p.isp_isv_id JOIN element e ON e.ele_id = p.isp_ele_id JOIN chantier c ON c.cha_id = p.isp_lieu_id
            LEFT JOIN document_ligne l ON l.lig_id = p.isp_lig_id LEFT JOIN document d ON d.ent_id = l.lig_ent_id
            WHERE i.isv_id = {isv} OR i.isv_ent_id = {ent}
            ORDER BY p.isp_isv_id, p.isp_ordre
            """).ToListAsync(ct);

    public static Task<List<PieceSav>> OrdreAsync(LogiBtpContext db, long ent, CancellationToken ct) => LireAsync(db, null, ent, ct);

    /// <summary>Temps saisi aux comptes rendus d'un ordre (null : aucun).</summary>
    public static async Task<decimal?> HeuresAsync(LogiBtpContext db, long ent, CancellationToken ct) =>
        await db.Database.SqlQuery<decimal?>($"SELECT sum(isv_heures) AS \"Value\" FROM intervention_sav WHERE isv_ent_id = {ent}").FirstAsync(ct);

    /// <summary>Équipement de la demande : connu et encore installé, sinon refus ; null le retire.</summary>
    public static async Task LierEquipementAsync(LogiBtpContext db, long ent, long? equipement, CancellationToken ct)
    {
        if (equipement is not long q)
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM ordre_sav_equipement WHERE ose_ent_id = {ent}", ct);
            return;
        }
        if (!await db.Database.SqlQuery<bool>($"SELECT EXISTS (SELECT 1 FROM equipement_installe WHERE eqi_id = {q}) AS \"Value\"").FirstAsync(ct))
            throw ExceptionMetier.Invalide("TERRAIN_SAV_EQUIPEMENT", "Équipement introuvable");
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO ordre_sav_equipement (ose_ent_id, ose_eqi_id) VALUES ({ent}, {q}) ON CONFLICT (ose_ent_id) DO UPDATE SET ose_eqi_id = EXCLUDED.ose_eqi_id
            """, ct);
    }

    /// <summary>
    /// Équipement d'un ordre E_SAV (celui de la demande, sinon du dernier compte rendu) : désignation, garantie au jour de
    /// l'ordre, cinq dernières interventions des autres ordres ; null sans équipement ou module SAV inactif.
    /// </summary>
    public static async Task<object?> EquipementAsync(LogiBtpContext db, long ent, CancellationToken ct)
    {
        var e = (await db.Database.SqlQuery<EquipementSql>($"""
            SELECT q.eqi_id AS id, q.eqi_numero AS numero, q.eqi_libelle AS libelle, a.ele_code AS article, a.ele_libelle AS article_libelle, q.eqi_pose AS pose,
                   q.eqi_garantie_mois AS garantie_mois, q.eqi_fin_garantie AS fin_garantie
            FROM equipement_installe q LEFT JOIN element a ON a.ele_id = q.eqi_ele_id
            WHERE f_module_actif('sav') AND q.eqi_id = coalesce((SELECT ose_eqi_id FROM ordre_sav_equipement WHERE ose_ent_id = {ent}),
                  (SELECT isv_eqi_id FROM intervention_sav WHERE isv_ent_id = {ent} AND isv_eqi_id IS NOT NULL ORDER BY isv_id DESC LIMIT 1))
            """).ToListAsync(ct)).FirstOrDefault();
        if (e is null) return null;
        var date = await db.Database.SqlQuery<DateOnly>($"SELECT ent_date AS \"Value\" FROM document WHERE ent_id = {ent}").FirstAsync(ct);
        var interventions = await db.Database.SqlQuery<InterventionSql>($"""
            SELECT d.ent_numero AS numero, i.isv_le AS le, i.isv_constat AS constat, i.isv_travaux AS travaux, i.isv_terminee AS terminee
            FROM intervention_sav i JOIN document d ON d.ent_id = i.isv_ent_id
            WHERE i.isv_eqi_id = {e.Id} AND i.isv_ent_id <> {ent} ORDER BY i.isv_le DESC, i.isv_id DESC LIMIT 5
            """).ToListAsync(ct);
        return new
        {
            id = e.Id, numero = e.Numero, designation = e.Libelle ?? string.Join(' ', new[] { e.Article, e.ArticleLibelle }.Where(x => !string.IsNullOrWhiteSpace(x))),
            pose = e.Pose, garantie = ReglesGarantie.Etat(e.Pose, e.GarantieMois, e.FinGarantie, date), interventions,
        };
    }
}
