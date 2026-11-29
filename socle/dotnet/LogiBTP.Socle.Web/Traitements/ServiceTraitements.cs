using System.Text.Json;
using Microsoft.AspNetCore.Http;

namespace LogiBTP.Socle.Web.Traitements;

/// <summary>Traitements déclarés par les modules (<c>AddTraitement&lt;T&gt;()</c>), retrouvés par leur code.</summary>
public sealed class RegistreTraitements(IEnumerable<ITraitementLong> traitements)
{
    private readonly Dictionary<string, ITraitementLong> parCode = traitements.ToDictionary(t => t.Code);

    public ITraitementLong? Trouver(string code) => parCode.GetValueOrDefault(code);
    public IReadOnlyCollection<string> Codes => parCode.Keys;
}

/// <summary>Instantané d'une tâche rendu avec le <c>202</c> (sans contenu métier : le résultat vient de la lecture de la tâche).</summary>
public sealed record InstantaneTache(Guid Id, string Code, string Etat, string? Etape, long Faits, long Total, int? Pourcentage, bool Rattachee)
{
    public static InstantaneTache De(Tache t, bool rattachee = false) => new(t.Id, t.Code, t.Etat, t.Etape, t.Faits, t.Total, t.Pourcentage, rattachee);
}

/// <summary>
/// Soumission d'un traitement long par une route : le traitement est retrouvé par son code, sa clé de périmètre est
/// calculée depuis la demande, la tâche est créée ou la demande rattachée à l'identique en attente (Q2, D3), l'utilisateur
/// de la requête, le nœud et l'action de la route sont enregistrés (Q13), la tâche est annoncée et l'exécuteur réveillé.
/// Les contrôles rapides (422, 409) restent à la route, avant la soumission.
/// </summary>
public sealed class ServiceTraitements(RegistreTraitements registre, IMagasinTaches magasin, DiffusionTraitements diffusion, ExecuteurTraitements executeur)
{
    public async Task<(Tache Tache, bool Rattachee)> SoumettreAsync(SocieteCourante societe, Utilisateur utilisateur, string code,
        JsonElement parametres, string noeud, string action, CancellationToken ct)
    {
        var traitement = registre.Trouver(code)
            ?? throw new ExceptionMetier(StatusCodes.Status404NotFound, ErreursTraitement.TraitementInconnu, $"Traitement « {code} » inconnu");
        var demande = new DemandeTache(code, traitement.CleDePerimetre(parametres), parametres.ValueKind == JsonValueKind.Undefined ? "{}" : parametres.GetRawText(),
            DemandeurTraitement.Depuis(utilisateur), noeud, action, traitement.Arretable);
        var (tache, rattachee) = await magasin.CreerOuRattacherAsync(societe, demande, ct);
        diffusion.Publier(societe, tache);
        executeur.Reveiller();
        return (tache, rattachee);
    }

    /// <summary>Soumet puis rend la réponse <c>202 Accepted</c> de la route : emplacement du suivi et instantané de la tâche.</summary>
    public async Task<IResult> SoumettreEtAccepterAsync(SocieteCourante societe, Utilisateur utilisateur, string code,
        JsonElement parametres, string noeud, string action, CancellationToken ct)
    {
        var (tache, rattachee) = await SoumettreAsync(societe, utilisateur, code, parametres, noeud, action, ct);
        return Results.Accepted($"/api/traitements/{tache.Id}", InstantaneTache.De(tache, rattachee));
    }
}
