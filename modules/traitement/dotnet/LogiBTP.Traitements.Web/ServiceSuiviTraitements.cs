using LogiBTP.Socle;
using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;

namespace LogiBTP.Traitements.Web;

/// <summary>
/// Tâche rendue à l'écran : l'instantané du <c>202</c> (<see cref="InstantaneTache"/>, mêmes noms) plus le résultat décodé,
/// l'erreur, les dates, le demandeur et les actions permises à l'utilisateur. Jamais les paramètres de la demande.
/// </summary>
public sealed record VueTache(Guid Id, string Code, string Etat, string? Etape, long Faits, long Total, int? Pourcentage, bool Rattachee,
    JsonNode? Resultat, string? ErreurCode, string? ErreurMessage, string Demandeur, IReadOnlyList<string> Rattaches,
    DateTimeOffset DemandeLe, DateTimeOffset? CommenceLe, DateTimeOffset? FiniLe, bool Arretable, bool ArretDemande, bool PeutArreter, bool PeutRelancer)
{
    public static VueTache De(Tache t, Utilisateur u) => new(t.Id, t.Code, t.Etat, t.Etape, t.Faits, t.Total, t.Pourcentage,
        t.Demandeur.Code != u.Code && t.Concerne(u.Code),
        LireResultat(t.Resultat), t.ErreurCode, t.ErreurMessage, t.Demandeur.Code, t.Rattaches,
        t.DemandeLe, t.CommenceLe, t.FiniLe, t.Arretable, t.ArretDemande, !t.EstFinale && PeutAgir(t, u), t.EstFinale && PeutAgir(t, u));

    /// <summary>Arrêt et relance : le demandeur ou l'administrateur (Q8).</summary>
    public static bool PeutAgir(Tache t, Utilisateur u) => u.EstAdmin || t.Demandeur.Code == u.Code;

    private static JsonNode? LireResultat(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonNode.Parse(json); } catch (JsonException) { return JsonValue.Create(json); }
    }
}

/// <summary>
/// Suivi des tâches (lot 6) : lecture (demandeur, rattaché, administrateur, ou titulaire du droit du nœud et de l'action
/// enregistrés avec la tâche, réévalué par <see cref="IDroits"/>, Q4 b), liste, arrêt (demandeur ou administrateur, Q8) et
/// relance (nouvelle tâche identique, Q6). Les déclarations de droits des routes sont celles du cœur (lot 8).
/// </summary>
public sealed class ServiceSuiviTraitements(IMagasinTaches magasin, ServiceTraitements soumission, DiffusionTraitements diffusion,
    IOptions<OptionsModuleTraitement> options, TimeProvider horloge, IDroits? droits = null)
{
    private async Task<bool> PeutVoirAsync(Tache t, Utilisateur u, CancellationToken ct)
    {
        if (u.EstAdmin || t.Concerne(u.Code)) return true;
        if (droits is null || t.Noeud == "" || t.Action == "") return false;
        return await droits.AutoriseAsync(u, t.Noeud, t.Action, ct);
    }

    /// <summary>Tâche lue pour l'utilisateur : inconnue ou interdite → 404 <c>TRAITEMENT_INTROUVABLE</c> (n'indique pas l'existence).</summary>
    private async Task<Tache> LireVisibleAsync(SocieteCourante societe, Utilisateur u, Guid id, CancellationToken ct)
    {
        var t = await magasin.LireAsync(societe, id, ct);
        if (t is null || !await PeutVoirAsync(t, u, ct))
            throw new ExceptionMetier(StatusCodes.Status404NotFound, ErreursTraitement.TraitementIntrouvable, "Traitement introuvable");
        return t;
    }

    public async Task<VueTache> LireAsync(SocieteCourante societe, Utilisateur u, Guid id, CancellationToken ct) =>
        VueTache.De(await LireVisibleAsync(societe, u, id, ct), u);

    /// <summary>Les tâches de l'utilisateur (demandées ou rattachées), actives et finies récemment ; toutes celles de la base pour l'administrateur.</summary>
    public async Task<IReadOnlyList<VueTache>> ListerAsync(SocieteCourante societe, Utilisateur u, CancellationToken ct)
    {
        var o = options.Value;
        var filtre = new FiltreTaches(u.EstAdmin ? null : u.Code, null, horloge.GetUtcNow() - o.Recentes, Math.Max(1, o.LimiteListe));
        return (await magasin.ListerAsync(societe, filtre, ct)).Select(t => VueTache.De(t, u)).ToList();
    }

    public async Task<VueTache> ArreterAsync(SocieteCourante societe, Utilisateur u, Guid id, CancellationToken ct)
    {
        var t = await LireVisibleAsync(societe, u, id, ct);
        if (!VueTache.PeutAgir(t, u)) throw ExceptionMetier.AccesRefuse("ARRETER");
        t = await magasin.DemanderArretAsync(societe, id, ct);
        diffusion.Publier(societe, t);
        return VueTache.De(t, u);
    }

    /// <summary>Nouvelle tâche identique (mêmes paramètres, nœud et action) d'une tâche finie ; rend le <c>202</c> de la route.</summary>
    public async Task<IResult> RelancerAsync(SocieteCourante societe, Utilisateur u, Guid id, CancellationToken ct)
    {
        var t = await LireVisibleAsync(societe, u, id, ct);
        if (!VueTache.PeutAgir(t, u)) throw ExceptionMetier.AccesRefuse("RELANCER");
        if (!t.EstFinale) throw new ExceptionMetier(StatusCodes.Status409Conflict, ErreursTraitement.TraitementNonRelancable, "Seule une tâche finie se relance");
        using var parametres = JsonDocument.Parse(t.Parametres);
        return await soumission.SoumettreEtAccepterAsync(societe, u, t.Code, parametres.RootElement, t.Noeud, t.Action, ct);
    }
}
