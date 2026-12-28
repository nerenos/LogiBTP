using LogiBTP.Socle;

namespace LogiBTP.Documents;

/// <summary>Ligne d'une condition de paiement : % du montant, délai en jours, base (<see cref="BasesEcheance"/>), jour, mode.</summary>
public sealed record LigneCondition(decimal Pct, int Delai, string Base, int? Jour, string? Mode);

/// <summary>Échéance calculée : rang, date (nulle pour une retenue), montant, mode, nature NORMALE / RETENUE.</summary>
public sealed record EcheanceCalculee(int Rang, DateOnly? Date, decimal Montant, string? Mode, string Nature);

/// <summary>
/// Échéancier d'une pièce (echeances.js côté client, jeu modules/document/tests/echeances/01_echeances.json) : base NET
/// (date + délai), FIN_MOIS (puis fin du mois), JOUR (puis le prochain jour donné, le dernier du mois s'il est plus
/// court), FIN_MOIS_JOUR (puis fin du mois, puis le jour donné du mois suivant : « fin de mois le 15 »), COMMANDE (date de la pièce), RECEPTION (date de réception si elle est connue et postérieure à la pièce) ; pourcentages arrondis, la dernière échéance prend le reste ; sans ligne, comptant ; retenue : échéance
/// RETENUE sans date.
/// </summary>
public static class Echeances
{
    /// <summary>
    /// Échéances de la condition que porte la pièce : pièce d'acompte (COMMANDE), celles à la commande ; pièce qui déduit un
    /// acompte (SOLDE), les autres ; toutes si le tri n'en laisse aucune.
    /// </summary>
    public static IReadOnlyList<LigneCondition> LignesCondition(IReadOnlyList<LigneCondition> lignes, string? part)
    {
        var l = lignes.Count > 0 ? lignes : [new LigneCondition(100, 0, BasesEcheance.Net, null, null)];
        if (part is null) return l;
        var retenues = l.Where(x => (x.Base == BasesEcheance.Commande) == (part == PartsEcheancier.Commande)).ToList();
        return retenues.Count > 0 ? retenues : l;
    }

    /// <summary>Acompte d'une condition, en % du HT : le sien, sinon le total de ses échéances à la commande ; null sans acompte.</summary>
    public static decimal? Acompte(decimal? acompte, IReadOnlyList<LigneCondition> lignes) =>
        (acompte ?? lignes.Where(l => l.Base == BasesEcheance.Commande).Sum(l => l.Pct)) is > 0 and <= 100 and var pct ? pct : null;

    public static DateOnly DateEcheance(DateOnly date, LigneCondition l, DateOnly? reception = null)
    {
        var d = (l.Base == BasesEcheance.Reception && reception is DateOnly r && r > date ? r : date).AddDays(l.Delai);
        static DateOnly FinDeMois(DateOnly x) => new(x.Year, x.Month, DateTime.DaysInMonth(x.Year, x.Month));
        if (l.Base == BasesEcheance.FinMois) return FinDeMois(d);
        if (l.Base == BasesEcheance.FinMoisJour)
        {
            var suivant = FinDeMois(d).AddDays(1);
            return new DateOnly(suivant.Year, suivant.Month, Math.Min(l.Jour ?? 1, DateTime.DaysInMonth(suivant.Year, suivant.Month)));
        }
        if (l.Base == BasesEcheance.Jour)
        {
            var jour = l.Jour ?? 1;
            DateOnly Dans(int annee, int mois) => new(annee, mois, Math.Min(jour, DateTime.DaysInMonth(annee, mois)));
            var e = Dans(d.Year, d.Month);
            if (e < d)
            {
                var suivant = d.AddMonths(1);
                e = Dans(suivant.Year, suivant.Month);
            }
            return e;
        }
        return d;
    }

    public static List<EcheanceCalculee> Calculer(DateOnly date, decimal montant, IReadOnlyList<LigneCondition> lignes, decimal retenue, string? mode, int precision = 2,
        DateOnly? reception = null, string? part = null)
    {
        var conditions = LignesCondition(lignes, part);
        // Part seule : ses pourcentages se rapportent à leur total (70 et 10 : 7/8 et 1/8).
        var total = conditions.Count < lignes.Count ? conditions.Sum(l => l.Pct) : 100;
        var reste = montant;
        var res = new List<EcheanceCalculee>();
        for (var i = 0; i < conditions.Count; i++)
        {
            var l = conditions[i];
            var m = i == conditions.Count - 1 ? reste : ArrondiCalcul.Arrondir(montant * l.Pct / total, precision);
            reste -= m;
            res.Add(new EcheanceCalculee(i + 1, DateEcheance(date, l, reception), m, l.Mode ?? mode, "NORMALE"));
        }
        if (retenue != 0) res.Add(new EcheanceCalculee(res.Count + 1, null, retenue, mode, "RETENUE"));
        return res;
    }
}
