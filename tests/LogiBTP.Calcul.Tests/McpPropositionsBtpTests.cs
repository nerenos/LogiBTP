using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Mcp;
using LogiBTP.Mcp.Web;
using LogiBTP.Socle;
using LogiBTP.Stock;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// File des propositions côté cœur (plans/mcp.md, lot 10) sans base : outils de proposition (lectures seules, hors liste
/// blanche), exécuteurs déclarés pour chaque action proposée, contenu d'une ventilation et son contrôle, routes déclarées
/// (droits, écritures), adresse de l'écran. Exécution en base : McpExecutionBtpBaseTests.
/// </summary>
public class McpPropositionsBtpTests
{
    private static readonly SpecialisationMcpBtp Specialisation = new();

    [Fact]
    public void Outils_de_proposition_en_lecture_seule_et_executeurs_declares()
    {
        var propositions = Specialisation.Outils.Where(o => o.Classe == ClasseOutil.Proposition).ToList();
        Assert.Equal(["proposer_validation", "proposer_envoi", "proposer_tiers", "proposer_article"], propositions.Select(o => o.Nom));
        Assert.All(propositions, o =>
        {
            Assert.NotNull(o.Execution);
            Assert.All(o.ToutesRoutes, r => Assert.Equal("GET", r.Methode));
            Assert.NotEqual($"mcp_btp.outils.{o.Nom}", Specialisation.Texte($"mcp_btp.outils.{o.Nom}"));
        });
        Assert.True(Specialisation.Outil("proposer_envoi")!.Envoi);
        // Chaque action proposée par le cœur a son exécuteur ; aucune route de proposition dans la liste blanche.
        Assert.Equal([McpPropositionsBtp.ValiderPiece, McpPropositionsBtp.AppliquerVentilation, McpPropositionsBtp.EnvoyerDocument, McpPropositionsBtp.SupprimerPiece, McpPropositionsBtp.CreerTiersProvisoire, McpPropositionsBtp.CreerArticleProvisoire],
            Specialisation.Executeurs.Select(e => e.Action));
        Assert.DoesNotContain(PlafondMcp.RoutesEcriture(Specialisation), r => r.Methode == "GET");
        Assert.Equal("/agents/propositions/12", Specialisation.AdresseProposition(12));
        Assert.Equal(AdressesApp.UrlProposition(12), Specialisation.AdresseProposition(12));
    }

    [Fact]
    public void Routes_de_la_file_declarees_droits_et_ecritures()
    {
        var droit = LogiBTP.Droits.Web.RoutesDroits.Trouver(new SpecialisationDroitsBtp().Routes, "/api/mcp/propositions/{id:long}/accepter");
        Assert.NotNull(droit);
        Assert.Equal(LogiBTP.Droits.Web.ModeRoute.Session, droit!.Mode);
        Assert.Contains(EcrituresBtp.Routes, r => r.Prefixe == "/api/mcp/propositions");
    }

    private static JsonObject Ventilation() => JsonNode.Parse("""
        {"ent_id":7,"ent_numero":"DAP-1","proche_mini":20,"besoins":[{"ele_id":3,"code":"T","libelle":"Tube","unite":"ml","lig_id":11,"quantite":60,"stock":50,"commande":0,"achat":10,
          "parts":[{"nature":"STOCK","depot_id":2,"depot":"D","commande_id":null,"commande":null,"fournisseur_id":null,"fournisseur":null,"quantite":50,"unites_achat":null},
                   {"nature":"ACHAT","depot_id":null,"fournisseur_id":9,"fournisseur":"F","quantite":10,"unites_achat":10}]}],
         "reappros":[{"depot_id":2,"depot":"D","fournisseurs":[{"fournisseur_id":9,"fournisseur":"F","lignes":[{"ele_id":3,"code":"T","libelle":"Tube","motif":"MINI_FRANCHI",
           "disponible":50,"mini":80,"maxi":150,"quantite":100,"unites_achat":100}]}]}],"sans_conversion":[],"ecriture":false}
        """)!.AsObject();

    [Fact]
    public void Contenu_de_ventilation_reduit_aux_identifiants_et_quantites_puis_controle()
    {
        var c = McpPropositionsBtp.ContenuVentilation(Ventilation());
        Assert.Equal(7, c["ent_id"]!.GetValue<long>());
        var part = c["besoins"]![0]!["parts"]![0]!.AsObject();
        Assert.Equal(["nature", "depot_id", "commande_id", "fournisseur_id", "quantite"], part.Select(kv => kv.Key));
        Assert.Null(c["besoins"]![0]!["libelle"]);
        Assert.Equal(100m, c["reappros"]![0]!["fournisseurs"]![0]!["lignes"]![0]!["unites_achat"]!.GetValue<decimal>());
        Assert.Empty(McpPropositionsBtp.ControlerVentilation(c));

        // Corrections refusées : nature inconnue, quantité négative, part STOCK sans dépôt, réappro sans article, pas un objet.
        var nature = c.DeepClone().AsObject();
        nature["besoins"]![0]!["parts"]![0]!["nature"] = "VOL";
        var negative = c.DeepClone().AsObject();
        negative["besoins"]![0]!["parts"]![1]!["quantite"] = -1;
        var depot = c.DeepClone().AsObject();
        depot["besoins"]![0]!["parts"]![0]!["depot_id"] = null;
        var article = c.DeepClone().AsObject();
        article["reappros"]![0]!["fournisseurs"]![0]!["lignes"]![0]!["ele_id"] = null;
        foreach (var faux in new JsonNode?[] { nature, negative, depot, article, new JsonArray(), null })
            Assert.Equal([ErreurMcp.McpContenuInvalide], McpPropositionsBtp.ControlerVentilation(faux));
        Assert.Contains(NaturePartAppro.Achat, c.ToJsonString());
    }

    private static ExecutionOutil OutilArticle(JsonObject arguments, string elements, List<string> chemins)
    {
        Task<ReponseInterne> Envoyer(string m, string chemin, string? corps, CancellationToken _)
        {
            chemins.Add(m + " " + chemin);
            return Task.FromResult(new ReponseInterne(200, elements));
        }
        return new ExecutionOutil(Specialisation.Outil("proposer_article")!, arguments.ToDictionary(kv => kv.Key, kv => kv.Value), [], Envoyer, lectureSeule: true);
    }

    private static JsonObject ArgumentsArticle(string code = "tube-pvc") => new() { ["code"] = code, ["libelle"] = "Tube PVC 100", ["unite"] = "ml" };

    /// <summary>Lot 15 : proposition au nœud bibliothèque (CREER), proches en avertissements, lectures seules, rien créé par l'agent.</summary>
    [Fact]
    public async Task Proposer_article_depose_la_proposition_avec_les_proches()
    {
        var chemins = new List<string>();
        var x = OutilArticle(ArgumentsArticle(), """{"elements":[{"id":9,"code":"TUBE-PVC-80","libelle":"Tube PVC 80"}],"tronque":false}""", chemins);
        var r = await McpPropositionsBtp.ProposerArticleAsync(x, CancellationToken.None);
        Assert.Equal(200, r.Statut);
        var p = x.Proposition!;
        Assert.Equal(McpPropositionsBtp.CreerArticleProvisoire, p.Action);
        Assert.Equal("bibliotheque", p.Noeud);
        Assert.Equal(ActionsDroits.Creer, p.Droit);
        Assert.Equal("TUBE-PVC", p.Contenu!["code"]!.GetValue<string>());
        Assert.Single(p.Avertissements!);
        Assert.Equal(ErreursMcpBtp.ArticleProche, p.Avertissements![0]!["code"]!.GetValue<string>());
        Assert.All(chemins, c => Assert.StartsWith("GET /api/bibliotheque/elements?", c));
    }

    /// <summary>Lot 15 : code déjà pris refusé (aucune proposition), code invalide refusé.</summary>
    [Fact]
    public async Task Proposer_article_refuse_code_en_double_ou_invalide()
    {
        var x = OutilArticle(ArgumentsArticle(), """{"elements":[{"id":9,"code":"TUBE-PVC","libelle":"Tube"}],"tronque":false}""", []);
        var r = await McpPropositionsBtp.ProposerArticleAsync(x, CancellationToken.None);
        Assert.Equal(409, r.Statut);
        Assert.Contains(ErreursMcpBtp.ArticleExistant, r.Corps);
        Assert.Null(x.Proposition);

        var y = OutilArticle(ArgumentsArticle("avec espace"), """{"elements":[],"tronque":false}""", []);
        Assert.Equal(422, (await McpPropositionsBtp.ProposerArticleAsync(y, CancellationToken.None)).Statut);
        Assert.Null(y.Proposition);
    }

    [Fact]
    public void Proposer_article_declare_au_noeud_bibliotheque_et_executeur_sur_la_fiche_element()
    {
        var droit = LogiBTP.Droits.Web.RoutesDroits.Trouver(new SpecialisationDroitsBtp().Routes, McpPropositionsBtp.RouteElements);
        Assert.NotNull(droit);
        Assert.Equal("bibliotheque", Specialisation.Outil("proposer_article")!.Noeud);
        Assert.Equal(CiblesProposition.PrefixeFiche + TypesFiche.Element, Specialisation.Executeurs.Single(e => e.Action == McpPropositionsBtp.CreerArticleProvisoire).TypeElement);
    }
}
