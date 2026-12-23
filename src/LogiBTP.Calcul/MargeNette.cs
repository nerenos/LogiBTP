using LogiBTP.Documents;
using LogiBTP.Domaine;

namespace LogiBTP.Calcul;

/// <summary>
/// Marge nette d'un document calculé, valeurs non arrondies ; <see cref="Taux"/> = marge / vente (0,25 pour 25 %), null si
/// la vente n'est pas positive. Répliquée dans client/src/calcul/marge.js (margeNette), jeu tests/controles/02_marge_nette.json.
/// </summary>
public sealed record MargeNette(decimal Vente, decimal Revient, decimal Marge, decimal? Taux)
{
    /// <summary>
    /// Marge de l'onglet Analyse et de MARGE_MIN : PV remisé sans frais annexes ni prorata − revient, sur les lignes de
    /// prix (hors composantes d'ouvrage) de type de prix effectif V (options, variantes, pour mémoire et frais annexes
    /// exclus, y compris par leur tranche). <paramref name="lignes"/> : toutes les lignes, tranches comprises.
    /// </summary>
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

        decimal vente = 0, revient = 0;
        foreach (var l in lignes.Where(Vendue))
        {
            var k = l.LigCoefFa * l.LigCoefProrata;
            if (k != 0) vente += (l.LigMontantHt ?? 0) / k;
            revient += l.LigMontantPr ?? 0;
        }
        var marge = vente - revient;
        return new MargeNette(vente, revient, marge, vente > 0 ? marge / vente : null);
    }
}
