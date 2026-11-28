namespace LogiBTP.Socle.Web.Traitements;

/// <summary>Réglages de l'exécuteur (section « Traitements »).</summary>
public sealed class OptionsTraitements
{
    public bool Actif { get; set; } = true;

    /// <summary>Tâches en cours en même temps dans une base (Q3, défaut 2) : appliqué par le magasin à la prise.</summary>
    public int PlafondParBase { get; set; } = 2;

    /// <summary>Tâches en cours en même temps dans toute l'API (Q3, défaut 4) : appliqué par l'exécuteur.</summary>
    public int PlafondGlobal { get; set; } = 4;

    /// <summary>Réveil de l'exécuteur pour chercher des tâches en attente (une soumission le réveille aussitôt).</summary>
    public TimeSpan IntervallePrise { get; set; } = TimeSpan.FromSeconds(2);

    /// <summary>Battement d'une tâche en cours : écriture de l'avancement, lecture de l'arrêt demandé (Q8, Q9).</summary>
    public TimeSpan IntervalleBattement { get; set; } = TimeSpan.FromSeconds(1);

    /// <summary>Écart minimal entre deux événements d'avancement d'une même tâche (Q5, défaut une seconde).</summary>
    public TimeSpan IntervalleDiffusion { get; set; } = TimeSpan.FromSeconds(1);
}
