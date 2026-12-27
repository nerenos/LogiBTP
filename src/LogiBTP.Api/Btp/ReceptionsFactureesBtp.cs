using LogiBTP.Calcul;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Facture fournisseur qui couvre plusieurs réceptions d'une même commande (B1226B-M25) : les quantités au-delà de la
/// réception d'origine, et les lignes ajoutées à la main, sont rattachées aux autres réceptions de la commande encore à
/// facturer. Une réception comprise dans une facture n'est donc plus facturable, ni comptée une seconde fois au déboursé.
/// Avoir d'une telle facture : la quantité rendue se répartit entre les mêmes réceptions.
/// </summary>
internal static class ReceptionsFactureesBtp
{
    /// <summary>Ligne de réception : quantité encore à facturer, hors la pièce traitée.</summary>
    public sealed record Reception(long LigId, decimal Reste);

    /// <summary>
    /// Parts d'une quantité entre des réceptions, dans l'ordre, jamais au-delà du reste de chacune ; l'excédent que rien ne
    /// couvre va à la première (la règle « quantité dépassée » le signale).
    /// </summary>
    public static List<(long LigId, decimal Qte)> Repartir(decimal qte, IReadOnlyList<Reception> receptions)
    {
        var reste = qte;
        var parts = new List<(long LigId, decimal Qte)>();
        foreach (var r in receptions)
        {
            var part = Math.Min(reste, Math.Max(r.Reste, 0));
            parts.Add((r.LigId, part));
            reste -= part;
        }
        if (reste > 0 && parts.Count > 0) parts[0] = (parts[0].LigId, parts[0].Qte + reste);
        return parts;
    }

    private sealed record LigneSql(long LigId, long? OrigineId, decimal Qte, string? Unite, long? ArtId, decimal? MontantHt);
    private sealed record LienSql(long LilId, long Source, long Cible, decimal Qte);
    private sealed record ReceptionSql(long LigId, long EntId, long CommandeLigId, string? Unite, long? ArtId, decimal Reste);

    /// <summary>Après le recalcul des liens d'une facture ou d'un avoir fournisseur enregistré (liens déjà dans l'unité de la source).</summary>
    public static async Task RepartirAsync(DbContext db, long entId, CancellationToken ct)
    {
        var type = await db.Database.SqlQuery<string>($"SELECT t.tyd_code AS \"Value\" FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id WHERE d.ent_id = {entId}").FirstOrDefaultAsync(ct);
        if (type == TypesDocument.AFacture) await FactureAsync(db, entId, ct);
        else if (type == TypesDocument.AAvoir) await AvoirAsync(db, entId, ct);
    }

    private static async Task FactureAsync(DbContext db, long entId, CancellationToken ct)
    {
        var lignes = await db.Database.SqlQuery<LigneSql>($"""
            SELECT lig_id, lig_origine_id AS origine_id, coalesce(lig_qte_vendue, 0) AS qte, upper(trim(lig_unt_code)) AS unite, lig_art_id AS art_id, lig_montant_ht AS montant_ht
            FROM document_ligne WHERE lig_ent_id = {entId} AND lig_tyl_id IN ({TL.Ouvrage}, {TL.Element}) AND lig_type_prix = 'V' ORDER BY lig_ordre, lig_id
            """).ToListAsync(ct);
        // Réceptions valables des commandes que cette facture reprend, avec leur reste à facturer hors cette facture.
        var receptions = (await db.Database.SqlQuery<ReceptionSql>($"""
            WITH commandes AS (
                SELECT DISTINCT c.lig_ent_id AS ent FROM document_ligne f
                JOIN document_ligne_lien x ON x.lil_cible_lig_id = f.lig_id AND x.lil_etape = 'FACTURATION'
                JOIN document_ligne_lien r ON r.lil_cible_lig_id = x.lil_source_lig_id AND r.lil_etape = 'RECEPTION' AND r.lil_qte >= 0
                JOIN document_ligne c ON c.lig_id = r.lil_source_lig_id
                WHERE f.lig_ent_id = {entId})
            SELECT DISTINCT ON (l.lig_id) l.lig_id, l.lig_ent_id AS ent_id, c.lig_id AS commande_lig_id, upper(trim(l.lig_unt_code)) AS unite, l.lig_art_id AS art_id,
                   coalesce(l.lig_qte_vendue, 0)
                   - coalesce((SELECT sum(y.lil_qte) FROM document_ligne_lien y JOIN document_ligne z ON z.lig_id = y.lil_cible_lig_id
                               JOIN document d2 ON d2.ent_id = z.lig_ent_id JOIN statut_document s2 ON s2.std_id = d2.ent_std_id
                               WHERE y.lil_source_lig_id = l.lig_id AND y.lil_etape = 'FACTURATION' AND z.lig_ent_id <> {entId}
                                 AND s2.std_code NOT IN ('ANNULE', 'REMPLACE')), 0)
                   - coalesce((SELECT sum(o.lso_qte) FROM document_ligne_solde o WHERE o.lso_lig_id = l.lig_id AND o.lso_etape = 'FACTURATION'
                                 AND (o.lso_cible_lig_id IS NULL OR o.lso_cible_lig_id NOT IN (SELECT lig_id FROM document_ligne WHERE lig_ent_id = {entId}))), 0) AS reste
            FROM commandes k
            JOIN document_ligne c ON c.lig_ent_id = k.ent
            JOIN document_ligne_lien r ON r.lil_source_lig_id = c.lig_id AND r.lil_etape = 'RECEPTION' AND r.lil_qte >= 0
            JOIN document_ligne l ON l.lig_id = r.lil_cible_lig_id AND l.lig_type_prix = 'V'
            JOIN document d ON d.ent_id = l.lig_ent_id AND d.ent_verrouille
            JOIN type_document t ON t.tyd_id = d.ent_tyd_id AND t.tyd_code = 'A_RECEPTION'
            JOIN statut_document s ON s.std_id = d.ent_std_id AND s.std_code NOT IN ('ANNULE', 'REMPLACE')
            ORDER BY l.lig_id, r.lil_id
            """).ToListAsync(ct)).ToDictionary(r => r.LigId);
        if (receptions.Count == 0) return;
        var liens = (await LiensAsync(db, entId, ct)).Where(x => receptions.ContainsKey(x.Source)).ToLookup(x => x.Cible);
        var restes = receptions.ToDictionary(r => r.Key, r => r.Value.Reste);

        // Une ligne est réglée d'abord par sa réception d'origine ou ses réceptions déjà rattachées ; ce qui dépasse passe aux autres.
        var aVoir = new List<(LigneSql Ligne, List<LienSql> Liens)>();
        foreach (var l in lignes.Where(l => l.Qte > 0))
        {
            var propres = liens[l.LigId].OrderByDescending(x => x.Source == l.OrigineId).ThenBy(x => x.LilId).ToList();
            if (propres.Count == 0 ? l.OrigineId is not null || l.ArtId is null : propres.Any(x => receptions[x.Source].Unite != l.Unite)) continue;
            if (propres.Count == 1 && l.Qte <= restes[propres[0].Source]) restes[propres[0].Source] -= l.Qte;
            else aVoir.Add((l, propres));
        }
        foreach (var (l, propres) in aVoir.OrderByDescending(x => x.Liens.Count))
        {
            var deja = propres.Select(x => x.Source).ToList();
            var commandes = deja.Select(s => receptions[s].CommandeLigId).ToHashSet();
            var autres = receptions.Values.Where(r => !deja.Contains(r.LigId) && restes[r.LigId] > 0 && r.Unite == l.Unite
                && (deja.Count > 0 ? commandes.Contains(r.CommandeLigId) : r.ArtId == l.ArtId)).OrderBy(r => r.LigId).Select(r => r.LigId);
            var candidates = deja.Concat(autres).Select(id => new Reception(id, restes[id])).ToList();
            if (candidates.Count == 0) continue;
            foreach (var (source, qte) in Repartir(l.Qte, candidates))
            {
                restes[source] -= qte;
                var lien = propres.FirstOrDefault(x => x.Source == source);
                if (qte == 0 && source != l.OrigineId)
                {
                    if (lien is not null) await db.Database.ExecuteSqlAsync($"DELETE FROM document_ligne_lien WHERE lil_id = {lien.LilId}", ct);
                }
                else if (lien is not null) await db.Database.ExecuteSqlAsync($"UPDATE document_ligne_lien SET lil_qte = {qte} WHERE lil_id = {lien.LilId}", ct);
                else await RattacherAsync(db, entId, l, receptions[source], qte, ct);
            }
        }
        // Réceptions plus reprises par aucune ligne : lien de traçabilité retiré (il empêcherait de les reprendre ailleurs).
        await db.Database.ExecuteSqlAsync($"""
            DELETE FROM document_lien k USING document d, type_document t
            WHERE k.lie_cible_ent_id = {entId} AND k.lie_type = 'TRANSFORMATION' AND d.ent_id = k.lie_source_ent_id AND t.tyd_id = d.ent_tyd_id AND t.tyd_code = 'A_RECEPTION'
              AND NOT EXISTS (SELECT 1 FROM document_ligne_lien x JOIN document_ligne s ON s.lig_id = x.lil_source_lig_id JOIN document_ligne c ON c.lig_id = x.lil_cible_lig_id
                              WHERE c.lig_ent_id = {entId} AND s.lig_ent_id = d.ent_id)
              AND NOT EXISTS (SELECT 1 FROM document_ligne c JOIN document_ligne s ON s.lig_id = c.lig_origine_id WHERE c.lig_ent_id = {entId} AND s.lig_ent_id = d.ent_id)
              AND EXISTS (SELECT 1 FROM document_lien k2 WHERE k2.lie_cible_ent_id = {entId} AND k2.lie_type = 'TRANSFORMATION' AND k2.lie_source_ent_id <> d.ent_id)
            """, ct);
    }

    /// <summary>Nouveau lien d'une ligne de facture vers une réception et sa commande, et traçabilité entre les pièces.</summary>
    private static async Task RattacherAsync(DbContext db, long entId, LigneSql l, ReceptionSql r, decimal qte, CancellationToken ct)
    {
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO document_ligne_lien (lil_source_lig_id, lil_cible_lig_id, lil_etape, lil_qte, lil_montant_ht) VALUES ({r.LigId}, {l.LigId}, 'FACTURATION', {qte}, {l.MontantHt});
            INSERT INTO document_ligne_lien (lil_source_lig_id, lil_cible_lig_id, lil_etape, lil_qte, lil_montant_ht)
            SELECT {r.CommandeLigId}, {l.LigId}, 'FACTURATION', {l.Qte}, {l.MontantHt}
            WHERE NOT EXISTS (SELECT 1 FROM document_ligne_lien WHERE lil_source_lig_id = {r.CommandeLigId} AND lil_cible_lig_id = {l.LigId} AND lil_etape = 'FACTURATION');
            INSERT INTO document_lien (lie_source_ent_id, lie_cible_ent_id, lie_type) SELECT {r.EntId}, {entId}, 'TRANSFORMATION'
            WHERE NOT EXISTS (SELECT 1 FROM document_lien WHERE lie_source_ent_id = {r.EntId} AND lie_cible_ent_id = {entId} AND lie_type = 'TRANSFORMATION')
            """, ct);
    }

    /// <summary>
    /// Avoir d'une facture à plusieurs réceptions : la quantité rendue rouvre d'abord la dernière réception rattachée, sans
    /// dépasser ce que la facture en avait pris ni ce que d'autres avoirs ont déjà rouvert.
    /// </summary>
    private static async Task AvoirAsync(DbContext db, long entId, CancellationToken ct)
    {
        var lignes = await db.Database.SqlQuery<PartAvoirSql>($"""
            SELECT x.lil_id, x.lil_source_lig_id AS source, l.lig_id AS cible, abs(coalesce(l.lig_qte_vendue, 0)) AS qte,
                   greatest(0, f.lil_qte + coalesce((SELECT sum(y.lil_qte) FROM document_ligne_lien y JOIN document_ligne z ON z.lig_id = y.lil_cible_lig_id
                               JOIN document d2 ON d2.ent_id = z.lig_ent_id JOIN statut_document s2 ON s2.std_id = d2.ent_std_id
                               WHERE y.lil_source_lig_id = x.lil_source_lig_id AND y.lil_etape = 'FACTURATION' AND y.lil_qte < 0 AND z.lig_origine_id = l.lig_origine_id
                                 AND z.lig_ent_id <> {entId} AND s2.std_code NOT IN ('ANNULE', 'REMPLACE')), 0)) AS reste
            FROM document_ligne l
            JOIN document_ligne_lien x ON x.lil_cible_lig_id = l.lig_id AND x.lil_etape = 'FACTURATION' AND x.lil_qte < 0
            JOIN document_ligne_lien f ON f.lil_cible_lig_id = l.lig_origine_id AND f.lil_source_lig_id = x.lil_source_lig_id AND f.lil_etape = 'FACTURATION'
            JOIN document_ligne s ON s.lig_id = x.lil_source_lig_id AND upper(trim(coalesce(s.lig_unt_code, ''))) = upper(trim(coalesce(l.lig_unt_code, '')))
            JOIN document d ON d.ent_id = s.lig_ent_id JOIN type_document t ON t.tyd_id = d.ent_tyd_id AND t.tyd_code = 'A_RECEPTION'
            WHERE l.lig_ent_id = {entId}
            ORDER BY l.lig_id, f.lil_id DESC
            """).ToListAsync(ct);
        foreach (var g in lignes.GroupBy(x => x.Cible).Where(g => g.Count() > 1))
        {
            foreach (var (lien, qte) in Repartir(g.First().Qte, [.. g.Select(x => new Reception(x.LilId, x.Reste))]))
                await db.Database.ExecuteSqlAsync($"UPDATE document_ligne_lien SET lil_qte = {-qte} WHERE lil_id = {lien}", ct);
        }
    }

    private sealed record PartAvoirSql(long LilId, long Source, long Cible, decimal Qte, decimal Reste);

    private static async Task<List<LienSql>> LiensAsync(DbContext db, long entId, CancellationToken ct) => await db.Database.SqlQuery<LienSql>($"""
        SELECT x.lil_id, x.lil_source_lig_id AS source, x.lil_cible_lig_id AS cible, x.lil_qte AS qte
        FROM document_ligne_lien x JOIN document_ligne l ON l.lig_id = x.lil_cible_lig_id
        WHERE l.lig_ent_id = {entId} AND x.lil_etape = 'FACTURATION' AND x.lil_qte >= 0
        """).ToListAsync(ct);

    /// <summary>
    /// Avertissement à la validation d'une facture fournisseur : article ajouté à la main alors qu'une réception du même
    /// fournisseur (autre commande) l'attend encore ; la facture ne la solderait pas.
    /// </summary>
    public static async Task AvertirAsync(DbContext db, long entId, long? tiers, TypeDocument type, List<MessageCalcul> avertissements, CancellationToken ct)
    {
        if (type.TydCode != TypesDocument.AFacture || tiers is null) return;
        var pieces = await db.Database.SqlQuery<string>($"""
            SELECT DISTINCT coalesce(d.ent_numero, '#' || d.ent_id) AS "Value"
            FROM document_ligne f
            JOIN document_ligne l ON l.lig_art_id = f.lig_art_id AND l.lig_type_prix = 'V'
            JOIN document d ON d.ent_id = l.lig_ent_id AND d.ent_verrouille AND d.ent_tiers_id = {tiers}
            JOIN type_document t ON t.tyd_id = d.ent_tyd_id AND t.tyd_code = 'A_RECEPTION'
            JOIN statut_document s ON s.std_id = d.ent_std_id AND s.std_code NOT IN ('ANNULE', 'REMPLACE')
            WHERE f.lig_ent_id = {entId} AND f.lig_type_prix = 'V' AND coalesce(f.lig_qte_vendue, 0) > 0
              AND NOT EXISTS (SELECT 1 FROM document_ligne_lien x WHERE x.lil_cible_lig_id = f.lig_id)
              AND coalesce(l.lig_qte_vendue, 0) > coalesce((SELECT sum(y.lil_qte) FROM document_ligne_lien y WHERE y.lil_source_lig_id = l.lig_id AND y.lil_etape IN ('FACTURATION', 'RETOUR')), 0)
                                                 + coalesce((SELECT sum(o.lso_qte) FROM document_ligne_solde o WHERE o.lso_lig_id = l.lig_id AND o.lso_etape = 'FACTURATION'), 0)
            ORDER BY 1 LIMIT 5
            """).ToListAsync(ct);
        if (pieces.Count > 0)
            avertissements.Add(new MessageCalcul(null, AvertissementsGestion.ReceptionNonFacturee,
                $"Articles de cette facture aussi reçus et non facturés : {string.Join(", ", pieces)}. Pour les solder, ajoutez ces réceptions par le menu « Documents » de la facture"));
    }
}
