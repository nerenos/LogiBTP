using System.Text.Json;
using LogiBTP.Import;
using LogiBTP.Import.Reprise;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;

namespace LogiBTP.Api.Reprise;

/// <summary>Demande de l'écran : la chaîne de la base source n'est ni conservée ni renvoyée.</summary>
public sealed record DemandeRepriseEcran(string Source, string Connexion, IReadOnlyList<string>? Societes, bool Simulation, string? Correspondances,
    short? DecimalesQte = null, short? DecimalesPrix = null, string? VolumeMde = null);

/// <summary>
/// Routes de l'écran « Reprise de données » (plan reprise-mde-optim, lot 3), page /parametres/reprise, réservées à
/// l'administrateur : état (base vide, historique, fusions), correspondances par défaut à télécharger, exécution
/// (simulation ou réelle) dans la base de la société courante, rapport (JSON ou Markdown), fusions de doublons.
/// </summary>
public static class RoutesReprise
{
    private const int Historique = 50;

    public static IEndpointRouteBuilder MapReprise(this IEndpointRouteBuilder api)
    {
        var g = api.MapGroup("/reprise");
        g.MapGet("", async (HttpContext http, UniteEcriture unite, IMagasinTaches magasin, SocieteCourante societe, CancellationToken ct) =>
        {
            Utilisateur.Depuis(http).ExigerAdmin();
            var tache = await Active(magasin, societe, ct);
            return Results.Ok(await unite.LireAsync(async (c, tx, t) => new
            {
                // Reprise de l'écran en attente ou en cours (l'écran reprend son suivi après un rechargement : traitement long).
                tache = tache is null ? null : new { id = tache.Id, etat = tache.Etat, source = Parametres(tache).Source, simulation = Parametres(tache).Simulation },
                // Reprise en cours : ses tables sont verrouillées jusqu'à sa fin, le contrôle n'est pas fait (null).
                base_vide = tache is { Etat: EtatsTraitement.EnCours } ? null : await BaseCibleReprise.EstVideSansAttendreAsync(c, tx!, t),
                sources = new[] { SourceReprise.Mde, SourceReprise.Optim },
                // Décimales proposées avant l'import (quantités, prix des lignes de pièces) ; null : celles de la source.
                decimales = new[] { SourceReprise.Mde, SourceReprise.Optim }.ToDictionary(s => s, s =>
                {
                    var (qte, prix) = DemandeReprise.DecimalesParDefaut(s);
                    return new { qte, prix };
                }),
                executions = await ExecutionsReprise.ListerAsync(c, tx, Historique, t),
                fusions = new Dictionary<string, IReadOnlyList<GroupeFusion>>
                {
                    [SourceReprise.Mde] = await FusionsReprise.LireAsync(c, tx, SourceReprise.Mde, t),
                    [SourceReprise.Optim] = await FusionsReprise.LireAsync(c, tx, SourceReprise.Optim, t),
                },
            }, null, ct));
        });
        g.MapGet("/correspondances/{source}", (string source, HttpContext http) =>
        {
            Utilisateur.Depuis(http).ExigerAdmin();
            // Texte renvoyé dans un objet : le fichier garde ses commentaires (JSON à commentaires).
            var s = Source(source);
            return Results.Ok(new { nom = $"correspondances-{s.ToLowerInvariant()}.json", contenu = CorrespondancesReprise.TexteParDefaut(s) });
        });
        // Lancement en traitement long (202, mécanisme commun : plan traitements-longs, lot 24) : contrôles rapides ici (connexion
        // saisie, source, base vide), puis l'écran suit la tâche par /api/traitements/{id} jusqu'au numéro de l'exécution.
        // Une reprise en cours n'est plus refusée : la demande attend derrière elle (D3) et la base n'est plus vide à son tour.
        g.MapPost("/executer", async (DemandeRepriseEcran d, HttpContext http, UniteEcriture unite, ServiceTraitements traitements, Chiffrement chiffrement,
            SocieteCourante societe, CancellationToken ct) =>
        {
            var u = Utilisateur.Depuis(http);
            u.ExigerAdmin();
            if (string.IsNullOrWhiteSpace(d.Connexion))
                throw ExceptionMetier.Invalide("VALIDATION", "Connexion à la base source attendue",
                    new[] { new { champ = "connexion", code = "OBLIGATOIRE", message = "Connexion à la base source attendue" } });
            var source = Source(d.Source);
            // Base verrouillée (null) : une reprise y écrit encore, la demande attend sa fin dans la file.
            var vide = await unite.LireAsync((c, tx, t) => BaseCibleReprise.EstVideSansAttendreAsync(c, tx!, t), null, ct);
            if (vide == false)
                throw ExceptionMetier.Conflit(ErreurReprise.BaseNonVide, "La base cible contient déjà des données métier : la reprise se fait dans une base neuve");
            // La chaîne de connexion de la source est enregistrée avec la tâche : chiffrée, jamais en clair.
            if (!chiffrement.EstConfigure)
                throw ExceptionMetier.Conflit(ErreurReprise.ChiffrementAbsent, "La chaîne de chiffrement de l'installation n'est pas configurée (LOGIBTP_CLE_CHIFFREMENT) : la connexion à la source ne peut pas être conservée");
            var parametres = new ParametresReprise
            {
                Source = source, Connexion = chiffrement.Chiffrer(d.Connexion)!, Simulation = d.Simulation,
                Societes = (d.Societes ?? []).Select(s => s.Trim()).Where(s => s.Length > 0).ToList(),
                Correspondances = string.IsNullOrWhiteSpace(d.Correspondances) ? null : d.Correspondances,
                DecimalesQte = d.DecimalesQte, DecimalesPrix = d.DecimalesPrix, VolumeMde = d.VolumeMde,
            };
            return await traitements.SoumettreEtAccepterAsync(societe, u, TraitementsReprise.Reprise, parametres.Ecrire(), "", ActionsDroits.Parametrer, ct);
        });
        g.MapGet("/executions/{id:long}", async (long id, HttpContext http, UniteEcriture unite, CancellationToken ct) =>
        {
            Utilisateur.Depuis(http).ExigerAdmin();
            var r = await unite.LireAsync((c, tx, t) => ExecutionsReprise.RapportAsync(c, tx, id, t), null, ct)
                ?? throw ExceptionMetier.Introuvable("Reprise");
            return Results.Ok(r);
        });
        g.MapGet("/executions/{id:long}/markdown", async (long id, HttpContext http, UniteEcriture unite, CancellationToken ct) =>
        {
            Utilisateur.Depuis(http).ExigerAdmin();
            var r = await unite.LireAsync((c, tx, t) => ExecutionsReprise.RapportAsync(c, tx, id, t), null, ct)
                ?? throw ExceptionMetier.Introuvable("Reprise");
            return Results.Ok(new { nom = $"reprise-{id}.md", contenu = r.EnMarkdown() });
        });
        g.MapPut("/fusions/{source}", async (string source, List<GroupeFusion> groupes, HttpContext http, UniteEcriture unite, CancellationToken ct) =>
        {
            Utilisateur.Depuis(http).ExigerAdmin();
            var erreurs = FusionsReprise.Controler(groupes);
            if (erreurs.Count > 0)
                throw ExceptionMetier.Invalide("VALIDATION", "Fusions de doublons refusées",
                    erreurs.Select(e => new { champ = $"{e.Rang}.cle", code = e.Code, message = e.Cle }).ToList());
            await FusionsReprise.RemplacerAsync(unite, Source(source), groupes, ct);
            return Results.NoContent();
        });
        return api;
    }

    /// <summary>Reprise de l'écran en attente ou en cours dans la base de la société (la plus récente), null si aucune.</summary>
    private static async Task<Tache?> Active(IMagasinTaches magasin, SocieteCourante societe, CancellationToken ct) =>
        (await magasin.ListerAsync(societe, new FiltreTaches(null, [EtatsTraitement.EnAttente, EtatsTraitement.EnCours]), ct))
            .FirstOrDefault(t => t.Code == TraitementsReprise.Reprise);

    private static ParametresReprise Parametres(Tache t) => ParametresReprise.Lire(JsonDocument.Parse(t.Parametres).RootElement);

    private static string Source(string source) => source.ToUpperInvariant() switch
    {
        SourceReprise.Mde => SourceReprise.Mde,
        SourceReprise.Optim => SourceReprise.Optim,
        _ => throw ExceptionMetier.Invalide(ErreurReprise.SourceIncompatible, $"Source de reprise inconnue : {source}"),
    };
}
