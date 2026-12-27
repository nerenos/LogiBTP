using LogiBTP.Documents;
using LogiBTP.Domaine;

namespace LogiBTP.Calcul;

/// <summary>
/// Marge nette d'un document calculé, valeurs non arrondies ; <see cref="Taux"/> = marge / vente (0,25 pour 25 %), null si
/// la vente n'est pas positive. Répliquée dans client/src/calcul/marge.js (margeNette), jeu tests/controles/02_marge_nette.json.
/// </summary>
public sealed record MargeNette(decimal Vente, decimal Revient, decimal Marge, decimal? Taux, int SansPa = 0)
{
    /// <summary>
    /// Marge de l'onglet Analyse et de MARGE_MIN : PV remisé sans frais annexes ni prorata − revient, sur les lignes de
    /// prix (hors composantes d'ouvrage) de type de prix effectif V (options, variantes, pour mémoire et frais annexes
    /// exclus, y compris par leur tranche). Postes de pied HT (hors retenues et postes hors cumul) : au prorata du HT des
    /// lignes vendues, vente × (1 + Σ pieds HT / Σ HT vendu) ; postes TTC ignorés (T1223a, lot 12, Q22). SansPa : lignes
    /// vendues facturées sans prix de revient (Q23). <paramref name="lignes"/> : toutes les lignes, tranches comprises.
    /// </summary>
    /// <summary>
    /// Ligne vendue sans prix de revient (Q23) : revient nul pour un montant non nul, ou article à PV imposé sans PA (le
    /// moteur pose alors PA = PR = PV, coefficients à 1 : marge nulle par construction).
    /// </summary>
    private static bool SansPrixRevient(DocumentLigneBtp l) =>
        ((l.LigMontantPr ?? 0) == 0 && (l.LigMontantHt ?? 0) != 0)
        || (l.LigTylId == TL.Element && l.LigPvFixe && (l.LigMontantHt ?? 0) != 0 && (l.LigPa ?? 0) == (l.LigPv ?? 0) && l.LigCoefFg == 1 && l.LigCoefBenef == 1);

    /// <summary>Déduction d'un acompte posée au pied (« A&lt;acompte&gt; » de Acomptes.cs) : pas un poste de la vente (B1226B, Q2).</summary>
    private static bool DeductionAcompte(DocumentLigneBtp l) =>
        l.LigProprietes is { } p && p.RootElement.ValueKind == System.Text.Json.JsonValueKind.Object && p.RootElement.TryGetProperty("poste_marche", out var v)
        && v.ValueKind == System.Text.Json.JsonValueKind.String && v.GetString() is ['A', _, ..] s && s.Skip(1).All(char.IsDigit);

    public static MargeNette Calculer(IReadOnlyCollection<DocumentLigneBtp> lignes)
    {
        var parId = lignes.ToDictionary(l => l.LigId);
        DocumentLigneBtp? Parent(DocumentLigneBtp l) => l.LigParentId is long p ? parId.GetValueOrDefault(p) : null;
        bool Vendue(DocumentLigneBtp l)
        {
            if (!TL.EstChiffree(l)) return false;
            for (DocumentLigneBtp? x = l; x is not null; x = Parent(x))
            {
                if ((x.LigTypePrix ?? "V") != "V" || (x != l && x.LigTylId == TL.Ouvrage)) return false;
            }
            return true;
        }

        decimal vente = 0, revient = 0, ht = 0;
        var sansPa = 0;
        foreach (var l in lignes.Where(Vendue))
        {
            var k = l.LigCoefFa * l.LigCoefProrata;
            if (k != 0) vente += (l.LigMontantHt ?? 0) / k;
            revient += l.LigMontantPr ?? 0;
            ht += l.LigMontantHt ?? 0;
            if (SansPrixRevient(l)) sansPa++;
        }
        var pieds = lignes.Where(l => l.LigTylId == TL.PiedHt && !l.LigPiedRetenue && (l.LigTypePrix ?? "V") == "V" && !DeductionAcompte(l)).Sum(l => l.LigMontantHt ?? 0);
        if (pieds != 0 && ht != 0) vente *= (ht + pieds) / ht;
        var marge = vente - revient;
        return new MargeNette(vente, revient, marge, vente > 0 ? marge / vente : null, sansPa);
    }
}
