using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using Microsoft.Extensions.DependencyInjection;

namespace LogiBTP.Documents.Web;

/// <summary>
/// Création d'un document depuis plusieurs documents sources (<c>POST /documents/plusieurs</c>) en traitement long :
/// au-delà de <see cref="SeuilSynchrone"/> sources, la mesure du lot 16 montre jusqu'à plusieurs dizaines de secondes
/// (une section par source, des milliers de lignes). Une seule transaction (un seul document créé) : non arrêtable en
/// cours (Q8). Clé de périmètre : type cible et sources triées (Q2). Résultat court : document créé, numéro, lignes.
/// </summary>
public sealed class TraitementTransformationMultiple<TDoc, TLigne, TComplet>(IServiceProvider services) : ITraitementLong
    where TDoc : Document, new()
    where TLigne : DocumentLigne, new()
    where TComplet : DocumentComplet<TDoc, TLigne>, new()
{
    /// <summary>Jusqu'à ce nombre de sources (distinctes), la route reste synchrone (3 à 4 s mesurées pour 10 sources, lot 16).</summary>
    public const int SeuilSynchrone = 10;

    public string Code => TraitementsDocument.TransformationMultiple;

    // Un document de plusieurs milliers de lignes s'écrit en plusieurs minutes (112 s pour 194 sources mesurées).
    public TimeSpan DelaiCommandes => TimeSpan.FromMinutes(30);

    public string CleDePerimetre(JsonElement parametres)
    {
        var d = Lire(parametres);
        return $"{d.CibleTydId}:{string.Join(',', d.Sources.Distinct().Order())}";
    }

    public async Task<JsonNode?> ExecuterAsync(ContexteTraitement contexte, CancellationToken ct)
    {
        var demande = Lire(contexte.Parametres);
        contexte.Rapporter("transformation", 0, demande.Sources.Count);
        await using var portee = services.CreerPorteeSociete(contexte.Societe, DelaiCommandes);
        var service = portee.ServiceProvider.GetRequiredService<TransformationService<TDoc, TLigne, TComplet>>();
        var cree = await service.TransformerPlusieurs(demande, contexte.Utilisateur, ct);
        contexte.Rapporter("transformation", demande.Sources.Count, demande.Sources.Count);
        return new JsonObject
        {
            ["documentId"] = cree.Document.EntId,
            ["numero"] = cree.Document.EntNumero,
            ["sources"] = demande.Sources.Distinct().Count(),
            ["lignes"] = cree.Lignes.Count,
        };
    }

    /// <summary>Demande enregistrée avec la tâche (même sérialisation que la route).</summary>
    public static JsonElement Ecrire(DemandeTransformationMultiple d) => JsonSerializer.SerializeToElement(d, JsonCalcul.Options);

    private static DemandeTransformationMultiple Lire(JsonElement p) =>
        p.Deserialize<DemandeTransformationMultiple>(JsonCalcul.Options) ?? new DemandeTransformationMultiple();
}
