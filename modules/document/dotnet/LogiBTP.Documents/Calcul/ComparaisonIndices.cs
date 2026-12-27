namespace LogiBTP.Documents;

/// <summary>Ligne chiffrée d'un indice, telle que la compare <see cref="ComparaisonIndices"/>.</summary>
public sealed record LigneComparee(string? Numero, string? Code, string? Libelle, decimal? Qte, decimal? Pu, decimal? MontantHt);

/// <summary>Ligne changée d'un indice à l'autre : avant absent = ajoutée, après absent = retirée.</summary>
public sealed record LigneChangee(LigneComparee? Avant, LigneComparee? Apres);

/// <summary>
/// Lignes changées entre deux indices d'un document (B1226B-M9). Les indices n'ont pas de lien ligne à ligne (leurs lignes
/// gardent les mêmes parentes) : une ligne se retrouve par son code et son libellé, à défaut par son numéro.
/// </summary>
public static class ComparaisonIndices
{
    /// <summary>Lignes changées rendues par indice.</summary>
    public const int Maximum = 30;

    public static List<LigneChangee> Comparer(IReadOnlyList<LigneComparee> avant, IReadOnlyList<LigneComparee> apres)
    {
        var restes = avant.ToList();
        var paires = new LigneComparee?[apres.Count];
        void Apparier(Func<LigneComparee, LigneComparee, bool> meme)
        {
            for (var i = 0; i < apres.Count; i++)
            {
                if (paires[i] is not null) continue;
                var k = restes.FindIndex(a => meme(a, apres[i]));
                if (k < 0) continue;
                paires[i] = restes[k];
                restes.RemoveAt(k);
            }
        }
        Apparier((a, b) => a.Numero == b.Numero && Identite(a) == Identite(b));
        Apparier((a, b) => Identite(a) == Identite(b));
        Apparier((a, b) => !string.IsNullOrWhiteSpace(a.Numero) && a.Numero == b.Numero);

        var changees = new List<LigneChangee>();
        for (var i = 0; i < apres.Count; i++)
        {
            if (paires[i] is not { } a) changees.Add(new LigneChangee(null, apres[i]));
            else if (Identite(a) != Identite(apres[i]) || a.Qte != apres[i].Qte || a.Pu != apres[i].Pu || a.MontantHt != apres[i].MontantHt)
                changees.Add(new LigneChangee(a, apres[i]));
        }
        changees.AddRange(restes.Select(a => new LigneChangee(a, null)));
        return changees;
    }

    private static (string, string) Identite(LigneComparee l) => (l.Code?.Trim() ?? "", l.Libelle?.Trim() ?? "");
}
