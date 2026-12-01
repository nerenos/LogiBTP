using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Import;
using LogiBTP.Import.Reprise;
using LogiBTP.Ged;
using LogiBTP.Socle;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;

namespace LogiBTP.Api.Reprise;

/// <summary>
/// Demande de reprise enregistrée avec la tâche (plan « Traitements longs », lot 24). La chaîne de connexion de la source
/// est enregistrée chiffrée (<see cref="Chiffrement"/>) : la table des tâches ne contient jamais de mot de passe en clair,
/// et aucune route de suivi ne renvoie les paramètres.
/// </summary>
public sealed record ParametresReprise
{
    public string Source { get; init; } = "";
    /// <summary>Chaîne de connexion de la base source, chiffrée.</summary>
    public string Connexion { get; init; } = "";
    public bool Simulation { get; init; } = true;
    public List<string> Societes { get; init; } = [];
    public string? Correspondances { get; init; }
    public short? DecimalesQte { get; init; }
    public short? DecimalesPrix { get; init; }
    public string? VolumeMde { get; init; }

    public JsonElement Ecrire() => JsonSerializer.SerializeToElement(this, JsonCalcul.Options);
    public static ParametresReprise Lire(JsonElement p) => p.Deserialize<ParametresReprise>(JsonCalcul.Options) ?? new ParametresReprise();
}

/// <summary>
/// Étape d'avancement de la reprise rangée dans l'étape de la tâche (200 caractères au plus) : « ETAPE|élément|lignes lues
/// du domaine|lignes lues au total|fiches et pièces écrites|lignes de détail écrites ». Les éléments faits et le total
/// vont dans les compteurs de la tâche. Miroir : <c>lireEtape</c> de <c>client/src/app/pages/parametres-reprise.js</c>.
/// </summary>
public static class EtapeSuiviReprise
{
    public const char Separateur = '|';

    public static string Ecrire(AvancementReprise a) => string.Join(Separateur,
        a.Etape, (a.Element ?? "").Replace(Separateur, ' '),
        a.Lignes.ToString(CultureInfo.InvariantCulture), a.LignesTotal.ToString(CultureInfo.InvariantCulture),
        a.Ecrites.ToString(CultureInfo.InvariantCulture), a.Details.ToString(CultureInfo.InvariantCulture));
}

/// <summary>
/// Reprise de données depuis l'écran (<c>POST /api/reprise/executer</c>) en traitement long du mécanisme commun : une
/// reprise à la fois par base (clé de périmètre unique : une deuxième demande attend la fin de la première, D3), arrêtable
/// (une seule transaction : l'arrêt l'annule, rien n'est écrit), délai des commandes de la reprise. Résultat court :
/// numéro de l'exécution enregistrée (<c>reprise_execution</c>), dont le rapport se lit par <c>GET /api/reprise/executions/{id}</c>.
/// Un redémarrage de l'API pendant la reprise la laisse INTERROMPU (transaction perdue, rien d'écrit).
/// </summary>
public sealed class TraitementReprise(IServiceProvider services, Chiffrement chiffrement, ILogger<TraitementReprise> journal) : ITraitementLong
{
    public string Code => TraitementsReprise.Reprise;

    public bool Arretable => true;

    public TimeSpan DelaiCommandes => TimeSpan.FromSeconds(RepriseBase.DelaiCommandesCible);

    /// <summary>La base est déjà celle de la file : une seule reprise à la fois, quelle que soit la demande.</summary>
    public string CleDePerimetre(JsonElement parametres) => "reprise";

    public async Task<JsonNode?> ExecuterAsync(ContexteTraitement contexte, CancellationToken ct)
    {
        // Droits réévalués à la prise : seul l'administrateur reprend des données (comme la route).
        contexte.Utilisateur.ExigerAdmin();
        var p = ParametresReprise.Lire(contexte.Parametres);
        var societe = contexte.Societe;
        try
        {
            contexte.Rapporter(EtapeReprise.Preparation, 0, 0);
            var demande = new DemandeReprise
            {
                Source = p.Source, ConnexionSource = chiffrement.Dechiffrer(p.Connexion) ?? "", Simulation = p.Simulation, Auteur = contexte.Utilisateur.Code,
                Societes = p.Societes, Correspondances = p.Correspondances, DecimalesQte = p.DecimalesQte, DecimalesPrix = p.DecimalesPrix, VolumeMde = p.VolumeMde,
            };
            // Délai des commandes sur la base cible porté à celui des lectures de la source : sur une grosse base, une requête
            // de la reprise peut dépasser les 30 s par défaut (« Timeout during reading attempt », enveloppé par EF en
            // « likely due to a transient failure »).
            await using var portee = services.CreerPorteeSociete(societe with { Connexion = RepriseBase.ConnexionCible(societe.Connexion) }, DelaiCommandes);
            var unite = portee.ServiceProvider.GetRequiredService<UniteEcriture>();
            var stockage = portee.ServiceProvider.GetRequiredService<StockageGed>();
            var r = await RepriseBase.ExecuterAsync(demande with
            {
                StockageGed = stockage.Racine,
                Avancement = a => contexte.Rapporter(EtapeSuiviReprise.Ecrire(a), a.Faits, a.Total),
            }, unite, ct);
            journal.LogInformation("Reprise {Source} ({Base}) : exécution {Id} {Etat}", p.Source, societe.Base, r.RepriseId, r.Rapport.Etat);
            return new JsonObject { ["reprise_id"] = r.RepriseId, ["etat"] = r.Rapport.Etat, ["simulation"] = p.Simulation };
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (RepriseRefuseeException e)
        {
            throw ExceptionMetier.Invalide(e.Code, e.Message);
        }
        catch (ArgumentException e)
        {
            // Chaîne de connexion de la source illisible : message masqué (la chaîne peut contenir un mot de passe).
            throw ExceptionMetier.Invalide(ErreurReprise.SourceIncompatible, Masquage.Texte(e.Message) ?? e.GetType().Name);
        }
        catch (ExceptionMetier)
        {
            throw;
        }
        catch (Exception e)
        {
            journal.LogError(e, "Reprise {Source} ({Base}) en erreur", p.Source, societe.Base);
            throw new ExceptionMetier(StatusCodes.Status500InternalServerError, ErreurReprise.Erreur, Masquage.Texte(e.Message) ?? e.GetType().Name);
        }
    }
}
