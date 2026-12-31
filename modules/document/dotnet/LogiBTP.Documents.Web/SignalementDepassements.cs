namespace LogiBTP.Documents.Web;

/// <summary>Conditions du signalement d'une quantité au-delà du reste du parent (hors validation).</summary>
public static class SignalementDepassements
{
    /// <summary>Signalée si la règle avertit ou refuse (le refus lui-même n'a lieu qu'à la validation).</summary>
    public static bool Regle(string? valeur) => valeur is "AVERTISSEMENT" or "REFUS";

    /// <summary>
    /// À l'ouverture : pièce modifiable et non verrouillée, avec au moins une ligne issue d'une autre pièce (sans elle,
    /// aucun reste à comparer).
    /// </summary>
    public static bool AOuverture(bool modifiable, bool verrouille, IEnumerable<DocumentLigne> lignes) =>
        modifiable && !verrouille && lignes.Any(l => l.LigOrigineId is not null);
}
