using System.Globalization;
using System.Text.Json;
using LogiBTP.Calcul;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Facture d'avancement qui solde le marché (campagne B1226A, M47, Q6) : la TVA calculée période par période laisse un
/// écart d'arrondi (0,02 € de plus que le marché). La facture du solde l'absorbe par une ligne d'écart TTC (pied global,
/// marqueur <c>poste_marche = "ECART"</c>) : cumul TTC des factures du marché = TTC des commandes du marché. Posée,
/// recalculée ou retirée à chaque validation ; écart au-delà de <see cref="EcartMax"/> : pas une question d'arrondi, rien.
/// </summary>
public static class SoldeMarche
{
    public const string CleEcart = "ECART";
    public const string Libelle = "Écart d'arrondi de TVA (solde du marché)";

    /// <summary>Écart absorbé au plus (un centime par période et par taux, largement).</summary>
    public const decimal EcartMax = 0.10m;

    private sealed record Totaux(decimal Marche, decimal Precedentes);

    /// <summary>Ligne d'écart synchronisée ; vrai si les lignes ont changé. <paramref name="calculer"/> : calcul du document.</summary>
    public static async Task<bool> AppliquerAsync(DbContext db, DocumentCompletBtp d, TypeDocument type, Func<DocumentCompletBtp, ResultatCalcul> calculer, CancellationToken ct)
    {
        var existantes = d.Lignes.Where(EstEcart).ToList();
        foreach (var l in existantes) d.Lignes.Remove(l);
        if (type.TydAvancement != "F" || d.Document.EntMarcheId is not int marche || d.Document.EntNatureAvoir is not null) return existantes.Count > 0;
        var r = calculer(d);
        var lignes = r.Lignes.Where(l => l.LigAvtMontantMarche is not null).ToList();
        var ht = lignes.Sum(l => l.LigAvtMontantMarche ?? 0);
        if (lignes.Count == 0 || ht == 0 || lignes.Sum(l => l.LigAvtMontantCumul ?? 0) != ht) return existantes.Count > 0;
        var groupe = d.Document.EntGroupeId ?? d.Document.EntId;
        var t = await db.Database.SqlQuery<Totaux>($"""
            SELECT coalesce((SELECT sum(c.ent_total_ttc) FROM document c JOIN v_document_valable v ON v.ent_id = c.ent_id AND NOT v.annule
                             JOIN type_document tc ON tc.tyd_id = c.ent_tyd_id
                             WHERE c.ent_marche_id = {marche} AND tc.tyd_code = {TypesDocument.VCommande}), 0) AS marche,
                   coalesce((SELECT sum(f.ent_total_ttc) FROM document f JOIN v_document_valable v ON v.ent_id = f.ent_id AND NOT v.annule
                             JOIN type_document tf ON tf.tyd_id = f.ent_tyd_id
                             WHERE f.ent_marche_id = {marche} AND tf.tyd_avancement = 'F' AND coalesce(f.ent_groupe_id, f.ent_id) <> {groupe}), 0)
                   -- Acomptes déduits en HT (facture, ou reçu soumis à la TVA) : les factures du marché sont nettes de leur TTC (B1226B).
                   + coalesce((SELECT sum(p.ent_total_ttc) FROM marche_acompte a JOIN document p ON p.ent_id = a.mac_piece_ent_id
                               JOIN v_document_valable v ON v.ent_id = p.ent_id AND NOT v.annule
                               WHERE a.mac_mar_id = {marche} AND (a.mac_mode = 'CA' OR p.ent_total_ttc <> p.ent_total_ht)), 0) AS precedentes
            """).FirstAsync(ct);
        var ecart = Ecart(t.Marche, t.Precedentes, r.Document.EntTotalTtc);
        if (ecart is not decimal e) return existantes.Count > 0;
        var ligne = existantes.FirstOrDefault() ?? new DocumentLigneBtp
        {
            LigId = Math.Min(0, d.Lignes.Count == 0 ? 0 : d.Lignes.Min(l => l.LigId)) - 1, LigTylId = TL.PiedTtc, LigTypePrix = "V", LigPiedMode = "M",
            LigProprietes = JsonSerializer.SerializeToDocument(new Dictionary<string, string> { [PostesMarche.Marqueur] = CleEcart }),
        };
        ligne.LigParentId = null;
        ligne.LigOrdre = d.Lignes.Count == 0 ? 1 : d.Lignes.Max(l => l.LigOrdre) + 1;
        ligne.LigLibelleHtml = Libelle;
        ligne.LigPiedSens = (short)(e < 0 ? -1 : 1);
        ligne.LigPiedValeur = Math.Abs(e);
        d.Lignes.Add(ligne);
        return existantes.Count != 1 || existantes[0].LigPiedValeur != Math.Abs(e) || existantes[0].LigPiedSens != ligne.LigPiedSens;
    }

    /// <summary>Écart à absorber (TTC du marché − TTC déjà facturé − TTC de la facture) ; null s'il est nul ou trop grand.</summary>
    public static decimal? Ecart(decimal ttcMarche, decimal ttcPrecedentes, decimal ttcFacture)
    {
        var e = ttcMarche - ttcPrecedentes - ttcFacture;
        return e == 0 || Math.Abs(e) > EcartMax || ttcMarche == 0 ? null : e;
    }

    private static bool EstEcart(DocumentLigneBtp l) =>
        l.LigParentId is null && l.LigProprietes is { } p && p.RootElement.ValueKind == JsonValueKind.Object
        && p.RootElement.TryGetProperty(PostesMarche.Marqueur, out var c) && c.ValueKind == JsonValueKind.String
        && string.Equals(c.GetString(), CleEcart, StringComparison.Ordinal);
}
