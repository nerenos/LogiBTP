using System.Collections.Concurrent;
using Microsoft.Extensions.Options;

namespace LogiBTP.Socle.Web.Traitements;

/// <summary>
/// Annonce des tâches sur le sujet <see cref="SujetsDiffusion.Traitements"/> : identifiant, code, état et pourcentage
/// seulement (Q5, aucun contenu métier : l'écran relit la tâche par l'API). Un changement d'état part toujours ; un simple
/// avancement au plus une fois par <see cref="OptionsTraitements.IntervalleDiffusion"/> et par tâche.
/// </summary>
public sealed class DiffusionTraitements(Diffuseur diffuseur, IOptions<OptionsTraitements> options, TimeProvider horloge)
{
    private readonly ConcurrentDictionary<Guid, DateTimeOffset> dernieres = new();

    /// <summary>Annonce l'état de la tâche ; rend faux si l'événement d'avancement a été omis (trop rapproché du précédent).</summary>
    public bool Publier(SocieteCourante societe, Tache tache, bool avancementSeul = false)
    {
        var maintenant = horloge.GetUtcNow();
        if (tache.EstFinale) dernieres.TryRemove(tache.Id, out _);
        else if (avancementSeul)
        {
            if (dernieres.TryGetValue(tache.Id, out var derniere) && maintenant - derniere < options.Value.IntervalleDiffusion) return false;
            dernieres[tache.Id] = maintenant;
        }
        else dernieres[tache.Id] = maintenant;
        diffuseur.Publier(societe, SujetsDiffusion.Traitements, new { id = tache.Id, code = tache.Code, etat = tache.Etat, pourcentage = tache.Pourcentage });
        return true;
    }
}
