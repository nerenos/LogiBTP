using System.Text.Json;

namespace LogiBTP.Socle.Web.Traitements;

/// <summary>
/// Ce que l'exécuteur donne à un traitement : l'utilisateur enregistré avec la tâche (Q13, jamais la requête), les
/// paramètres de la demande, le rapporteur d'avancement et le jeton d'arrêt (annulé à la demande d'arrêt ou à l'arrêt
/// de l'API ; un traitement arrêtable le teste entre deux éléments).
/// </summary>
public sealed class ContexteTraitement(Guid tacheId, SocieteCourante societe, Utilisateur utilisateur, JsonElement parametres, Action<AvancementTraitement> rapporteur, CancellationToken jetonArret)
{
    public Guid TacheId { get; } = tacheId;
    public SocieteCourante Societe { get; } = societe;
    public Utilisateur Utilisateur { get; } = utilisateur;
    /// <summary>Paramètres de la demande, tels que la route les a enregistrés.</summary>
    public JsonElement Parametres { get; } = parametres;
    public CancellationToken JetonArret { get; } = jetonArret;

    /// <summary>Signale l'avancement (étape, éléments faits sur total ; total 0 : inconnu). L'exécuteur écrit en base et diffuse à son rythme.</summary>
    public void Rapporter(string? etape, long faits, long total) => rapporteur(new AvancementTraitement(etape, faits, total));
}
