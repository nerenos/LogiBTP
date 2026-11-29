namespace LogiBTP.Traitements.Web;

/// <summary>Réglages du module Traitement (section « ModuleTraitement ») : reprise au démarrage et purge.</summary>
public sealed class OptionsModuleTraitement
{
    /// <summary>Âge du dernier battement au-delà duquel une tâche en cours est jugée abandonnée par son instance (Q9).</summary>
    public TimeSpan BattementPerime { get; set; } = TimeSpan.FromMinutes(2);

    /// <summary>Durée de conservation des tâches finies (Q7, défaut 30 jours).</summary>
    public int ConservationJours { get; set; } = 30;

    /// <summary>Heure locale de la purge nocturne (0 à 23).</summary>
    public int HeurePurge { get; set; } = 3;

    /// <summary>Purge nocturne active.</summary>
    public bool PurgeActive { get; set; } = true;

    /// <summary>Taille de la liste « traitements » rendue au plus.</summary>
    public int LimiteListe { get; set; } = 200;

    /// <summary>Les tâches finies depuis moins longtemps restent dans la liste « récentes » de l'utilisateur.</summary>
    public TimeSpan Recentes { get; set; } = TimeSpan.FromDays(1);
}
