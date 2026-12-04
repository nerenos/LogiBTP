using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Droits.Web;
using LogiBTP.Mcp;
using LogiBTP.Mcp.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Testing;
using LogiBTP.Socle.Web;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Xunit;
using DroitsAgent = LogiBTP.Droits.DroitsProfil;
using DroitsMcp = LogiBTP.Mcp.DroitsProfil;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Module MCP spécialisé par le cœur (plans/mcp.md, lot 6) : outils de lecture, nœuds retenus et clés sensibles par
/// garde-fou, liste blanche exacte, contrôles par identité refusés à un agent, désignation d'un tiers.
/// </summary>
public class McpBtpTests
{
    private static readonly SpecialisationMcpBtp Specialisation = new();

    /// <summary>Garde-fous du BTP : nœuds retenus attendus (ANALYSE-MODULE-MCP.md § 5.2).</summary>
    public static TheoryData<string, string[]> Retenus => new()
    {
        { GardeFou.Tiers, ["annuaire", "fiches/personne", "fiches/individu"] },
        { GardeFou.Salaries, ["fiches/salarie", "ressources"] },
        { GardeFou.Paie, ["pointage", "pointage/repas"] },
        { GardeFou.CrmNotes, ["crm"] },
        { GardeFou.Couts, ["rentabilite/couts"] },
    };

    private static Dictionary<string, string> Tout(params string[] actions) => actions.ToDictionary(a => a, _ => PorteesDroits.Tout);

    /// <summary>Plafond tel que PlafondMcp le construit : interdits de la spécialisation et nœuds retenus des garde-fous actifs.</summary>
    private static PlafondAgent Plafond(params string[] actifs) =>
        new("D1", ModelePlafond.Preparation, new Dictionary<string, IReadOnlyList<string>>(), PorteesDroits.Tout, actifs, [],
            LecturesMcp.Interdits(Specialisation, actifs), LecturesMcp.InterditsEcriture(Specialisation, actifs));

    [Theory]
    [MemberData(nameof(Retenus))]
    public void Chaque_garde_fou_retire_ses_noeuds(string garde, string[] noeuds)
    {
        var profil = new DroitsAgent(false, noeuds.ToDictionary(n => n, n => (IReadOnlyDictionary<string, string>)Tout(ActionsDroits.Consulter, ActionsDroits.Modifier)));
        foreach (var n in noeuds)
        {
            // Actif : ni lecture ni écriture (droits de l'agent, module Droits) ; levé : droits du délégant dans le plafond.
            Assert.False(AgentsDroits.Autorise(profil, Plafond(garde), n, ActionsDroits.Consulter));
            Assert.False(AgentsDroits.Autorise(profil, Plafond(garde), n, ActionsDroits.Modifier));
            Assert.True(AgentsDroits.Autorise(profil, Plafond(), n, ActionsDroits.Consulter));
            // Outil sur ce nœud : retiré du catalogue de l'agent (ReglesDelegation, point /mcp).
            var mcp = new DroitsMcp(false, profil.Lignes);
            var options = new OptionsDelegation(null, Specialisation.NoeudsRetenus, Specialisation.Interdits, Specialisation.NoeudsRetenusEcriture);
            var plafond = new PlafondDelegation(ModelePlafond.Lecture);
            Assert.Equal(ClasseOutil.Interdit, ReglesDelegation.ClasserOutil(new OutilAgent(n, ActionsDroits.Consulter), mcp, plafond, [garde], options));
            Assert.Equal(ClasseOutil.Lecture, ReglesDelegation.ClasserOutil(new OutilAgent(n, ActionsDroits.Consulter), mcp, plafond, [], options));
        }
    }

    [Theory]
    [InlineData(GardeFou.Tiers)]
    [InlineData(GardeFou.Salaries)]
    [InlineData(GardeFou.Paie)]
    [InlineData(GardeFou.Couts)]
    public void Chaque_garde_fou_retire_ses_champs(string garde)
    {
        var cles = Specialisation.ClesSensibles[garde];
        Assert.NotEmpty(cles);
        var ligne = new JsonObject { ["per_code"] = "T000001", ["sal_code"] = "S01", ["lig_pv"] = 10 };
        foreach (var c in cles) ligne[c] = "x";
        var reponse = new JsonObject { ["document"] = ligne.DeepClone(), ["lignes"] = new JsonArray(ligne.DeepClone()) };

        var actif = FiltreSensible.Filtrer(reponse, FiltreSensible.Cles([garde], Specialisation.ClesSensibles), new HashSet<string>());
        var texte = actif.Reponse!.ToJsonString();
        foreach (var c in cles) Assert.DoesNotContain($"\"{c}\"", texte);
        Assert.Equal(cles.Distinct().Order(StringComparer.Ordinal), actif.ClesRetirees);
        // Désignation et prix de vente gardés.
        Assert.Contains("\"per_code\"", texte);
        Assert.Contains("\"sal_code\"", texte);
        Assert.Contains("\"lig_pv\"", texte);

        var leve = FiltreSensible.Filtrer(reponse, FiltreSensible.Cles([], Specialisation.ClesSensibles), new HashSet<string>());
        Assert.Empty(leve.ClesRetirees);
    }

    [Fact]
    public void Couts_retires_de_la_bibliotheque_et_du_stock_par_l_outil()
    {
        var bib = Specialisation.Outil("rechercher_bibliotheque")!;
        var element = JsonNode.Parse("""[{"id":1,"code":"GC1","pa":12.5,"pr":14,"pv":20,"pv_net":19,"coef_fg":1.1,"coef_benef":1.3}]""");
        var f = FiltreSensible.Filtrer(element, FiltreSensible.Cles([GardeFou.Couts], Specialisation.ClesSensibles, bib.ClesSensibles), new HashSet<string>());
        Assert.Equal(["coef_benef", "coef_fg", "pa", "pr"], f.ClesRetirees);
        Assert.Equal(20, f.Reponse![0]!["pv"]!.GetValue<int>());

        var stock = Specialisation.Outil("lire_stock")!;
        var etat = JsonNode.Parse("""{"lieu":3,"valeur":100,"lignes":[{"ele_id":1,"quantite":4,"valeur_unitaire":25,"valeur":100}]}""");
        var g = FiltreSensible.Filtrer(etat, FiltreSensible.Cles([GardeFou.Couts], Specialisation.ClesSensibles, stock.ClesSensibles), new HashSet<string>());
        Assert.DoesNotContain("valeur", g.Reponse!.ToJsonString());
        Assert.Equal(4, g.Reponse!["lignes"]![0]!["quantite"]!.GetValue<int>());
        Assert.Empty(FiltreSensible.Filtrer(etat, FiltreSensible.Cles([], Specialisation.ClesSensibles, stock.ClesSensibles), new HashSet<string>()).ClesRetirees);
    }

    /// <summary>Les clés sensibles sont des noms de colonnes réels (DDL des modules et du cœur), sauf celles propres à un outil.</summary>
    [Fact]
    public void Cles_sensibles_sont_des_colonnes_du_ddl()
    {
        var sql = string.Join('\n', Directory.GetFiles(CasPartages.Chemin("db"), "*.sql")
            .Concat(Directory.GetDirectories(CasPartages.Chemin("modules")).SelectMany(m => Directory.Exists(Path.Combine(m, "db")) ? Directory.GetFiles(Path.Combine(m, "db"), "*.sql") : []))
            .Select(File.ReadAllText));
        foreach (var c in Specialisation.ClesSensibles.Values.SelectMany(x => x).Distinct())
            Assert.True(System.Text.RegularExpressions.Regex.IsMatch(sql, $@"\b{c}\b"), $"Colonne {c} absente du DDL");
    }

    [Fact]
    public void Outils_de_lecture_declares_dans_les_droits_avec_description_et_parametres()
    {
        var lecture = Specialisation.Outils.Where(o => o.Classe == ClasseOutil.Lecture).ToList();
        Assert.Equal(["rechercher", "lire_document", "lire_marche", "lire_chantier", "lire_tiers", "lire_affaire", "lire_element", "rechercher_bibliotheque", "lister_vues", "lire_stock", "lister_modeles", "designer_tiers",
             "proposer_ventilation"], lecture.Select(o => o.Nom));
        var routes = new SpecialisationDroitsBtp().Routes;
        foreach (var o in lecture)
        {
            Assert.Equal(ClasseOutil.Lecture, o.Classe);
            Assert.Equal(ActionsDroits.Consulter, o.Action);
            // Gabarit de l'endpoint (fiches : « {type} » à la place du type fixé par l'outil).
            var gabarit = System.Text.RegularExpressions.Regex.Replace(o.Route, "^/api/fiches/[a-z_]+/", "/api/fiches/{type}/");
            Assert.NotNull(RoutesDroits.Trouver(routes, gabarit));
            Assert.NotEqual(o.Description, Specialisation.Texte(o.Description));
            // Paramètres de la route déclarés par le schéma (les autres arguments sont ignorés par le module).
            var proprietes = o.Schema.GetProperty("properties");
            foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(o.Route, @"\{(\w+)\}"))
                Assert.True(proprietes.TryGetProperty(m.Groups[1].Value, out _), $"{o.Nom} : {m.Groups[1].Value}");
            Assert.False(proprietes.TryGetProperty("definition", out _));
            Assert.False(proprietes.TryGetProperty("confidentiel", out _));
        }
        Assert.Equal(SpecialisationMcpBtp.TaillePageMax, Specialisation.Outil("rechercher")!.LimiteMax);
        Assert.Equal(ModulesFacultatifs.Mcp, Specialisation.Module);
    }

    private static ExecutionOutil Fiches(string outil, string[] gardes, Dictionary<string, string> reponses, List<string> chemins, long id = 5)
    {
        Task<ReponseInterne> Envoyer(string m, string chemin, string? corps, CancellationToken _)
        {
            chemins.Add(chemin);
            var cle = reponses.Keys.First(k => chemin.StartsWith(k, StringComparison.Ordinal));
            return Task.FromResult(new ReponseInterne(200, reponses[cle]));
        }
        return new ExecutionOutil(Specialisation.Outil(outil)!, new Dictionary<string, JsonNode?> { ["id"] = id }, gardes, Envoyer);
    }

    private const string FicheMorale = """{"id":"5","valeurs":{"code":"T5","raison_sociale":"ACME","iban":"FR76","commentaire":"x"}}""";

    /// <summary>Lot 14 : fiche d'un tiers, masquée sous RGPD pour un particulier (code seul) ; une personne morale perd ses champs sensibles.</summary>
    [Fact]
    public async Task Lire_tiers_particulier_masque_sous_garde_fou()
    {
        var outil = Specialisation.Outil("lire_tiers")!;
        Assert.Equal("/api/fiches/personne/{id}", outil.Route);
        Assert.Equal("fiches/personne", outil.Noeud);
        var fiche = """{"id":"5","valeurs":{"code":"T000017","raison_sociale":"M. ABEL Antoine","iban":"FR76","commentaire":"extension"}}""";
        var chemins = new List<string>();
        var part = await SpecialisationMcpBtp.LireTiersAsync(Fiches("lire_tiers", [GardeFou.Rgpd], new() { ["/api/fiches/"] = fiche, [McpPropositionsBtp.RouteDesignation] = """[{"perId":5,"perCode":"T000017","particulier":true}]""" }, chemins), default);
        var n = JsonNode.Parse(part.Corps)!;
        Assert.True(n["particulier"]!.GetValue<bool>());
        Assert.Equal("T000017", n["valeurs"]!["code"]!.GetValue<string>());
        Assert.DoesNotContain("ABEL", part.Corps);
        Assert.DoesNotContain("FR76", part.Corps);

        var morale = await SpecialisationMcpBtp.LireTiersAsync(Fiches("lire_tiers", [GardeFou.Rgpd], new() { ["/api/fiches/"] = FicheMorale, [McpPropositionsBtp.RouteDesignation] = """[{"perId":5,"particulier":false}]""" }, chemins), default);
        Assert.Contains("ACME", morale.Corps);
        var filtre = FiltreSensible.Filtrer(JsonNode.Parse(morale.Corps), FiltreSensible.Cles([GardeFou.Rgpd], Specialisation.ClesSensibles, outil.ClesSensibles), new HashSet<string>());
        Assert.DoesNotContain("FR76", filtre.Reponse!.ToJsonString());
        Assert.Contains("ACME", filtre.Reponse!.ToJsonString());

        // Sans garde-fou : fiche telle que rendue, sans appel de désignation.
        var libre = new List<string>();
        var tout = await SpecialisationMcpBtp.LireTiersAsync(Fiches("lire_tiers", [], new() { ["/api/fiches/"] = fiche }, libre), default);
        Assert.Contains("ABEL", tout.Corps);
        Assert.Single(libre);
        Assert.Equal("/fiche/personne/5", Specialisation.Adresse(outil, new JsonObject { ["id"] = "5" }));
    }

    /// <summary>Lot 24 (A6) : FACTURATION actif retire tous les outils d'écriture de la chaîne aval ; levé, ils reviennent ; le devis reste ouvert.</summary>
    [Fact]
    public void Garde_fou_facturation_retire_les_outils_de_la_chaine_aval()
    {
        var options = new OptionsDelegation(null, Specialisation.NoeudsRetenus, Specialisation.Interdits, Specialisation.NoeudsRetenusEcriture);
        var plafond = new PlafondDelegation(ModelePlafond.Preparation);
        var droits = new Dictionary<string, IReadOnlyDictionary<string, string>>
        {
            ["documents"] = Tout(ActionsDroits.Consulter, ActionsDroits.Creer, ActionsDroits.Modifier),
        };
        var profil = new DroitsMcp(false, droits);
        var aval = new[] { McpDocumentsBtp.NoeudSituation, McpDocumentsBtp.NoeudFacture, McpDocumentsBtp.NoeudAvoir };
        var outils = Specialisation.Outils.Where(o => aval.Contains(o.Noeud) && o.Action != ActionsDroits.Consulter).ToList();
        Assert.True(outils.Count >= 9);
        Assert.Contains(GardeFou.Facturation, ReglesDelegation.GardesFous);
        foreach (var o in outils)
        {
            var outil = new OutilAgent(o.Noeud, o.Action);
            Assert.Equal(ClasseOutil.Interdit, ReglesDelegation.ClasserOutil(outil, profil, plafond, [GardeFou.Facturation], options));
            Assert.Equal(ClasseOutil.Brouillon, ReglesDelegation.ClasserOutil(outil, profil, plafond, [GardeFou.Rgpd], options));
        }
        var devis = new OutilAgent(LogiBTP.Documents.FamillesDocument.NoeudDroits(LogiBTP.Documents.FamillesDocument.Vente, TypesDocument.VDevis), ActionsDroits.Creer);
        Assert.Equal(ClasseOutil.Brouillon, ReglesDelegation.ClasserOutil(devis, profil, plafond, [GardeFou.Facturation], options));
        // Jamais de proposition de validation par le classement : l'outil proposer_validation refuse lui-même.
        Assert.Equal(ClasseOutil.Interdit, ReglesDelegation.ClasserOutil(
            new OutilAgent(McpDocumentsBtp.NoeudFacture, ActionsDroits.Valider), profil, plafond, [GardeFou.Facturation, GardeFou.Validation], options));
    }

    /// <summary>
    /// Correctif du lot 24 (A6) : FACTURATION retire l'écriture de la chaîne aval, pas la lecture (outils de lecture, droits
    /// de l'agent du module Droits) ; levé : tout est permis ; les autres nœuds retenus restent sans aucune action.
    /// </summary>
    [Fact]
    public void Garde_fou_facturation_garde_la_lecture_de_la_chaine_aval()
    {
        var aval = new[] { McpDocumentsBtp.NoeudSituation, McpDocumentsBtp.NoeudFacture, McpDocumentsBtp.NoeudAvoir };
        Assert.DoesNotContain(GardeFou.Facturation, Specialisation.NoeudsRetenus.Keys);
        var profil = new DroitsAgent(false, aval.ToDictionary(n => n, n => (IReadOnlyDictionary<string, string>)Tout(ActionsDroits.Consulter, ActionsDroits.Creer, ActionsDroits.Modifier)));
        var mcp = new DroitsMcp(false, profil.Lignes);
        var options = new OptionsDelegation(null, Specialisation.NoeudsRetenus, Specialisation.Interdits, Specialisation.NoeudsRetenusEcriture);
        var plafond = new PlafondDelegation(ModelePlafond.Preparation);
        foreach (var n in aval)
        {
            // Actif : lecture permise (droits de l'agent et classement des outils), écriture refusée.
            Assert.True(AgentsDroits.Autorise(profil, Plafond(GardeFou.Facturation), n, ActionsDroits.Consulter));
            Assert.False(AgentsDroits.Autorise(profil, Plafond(GardeFou.Facturation), n, ActionsDroits.Creer));
            Assert.False(AgentsDroits.Autorise(profil, Plafond(GardeFou.Facturation), n, ActionsDroits.Modifier));
            Assert.Equal(ClasseOutil.Lecture, ReglesDelegation.ClasserOutil(new OutilAgent(n, ActionsDroits.Consulter), mcp, plafond, [GardeFou.Facturation], options));
            Assert.Equal(ClasseOutil.Interdit, ReglesDelegation.ClasserOutil(new OutilAgent(n, ActionsDroits.Modifier), mcp, plafond, [GardeFou.Facturation], options));
            Assert.True(ReglesDelegation.AutoriseAgent(ReglesDelegation.DroitsEffectifs(mcp, plafond, [GardeFou.Facturation], options), n, ActionsDroits.Consulter));
            // Levé : tout permis.
            Assert.True(AgentsDroits.Autorise(profil, Plafond(), n, ActionsDroits.Creer));
            Assert.Equal(ClasseOutil.Brouillon, ReglesDelegation.ClasserOutil(new OutilAgent(n, ActionsDroits.Creer), mcp, plafond, [], options));
        }
        // Les outils de lecture du catalogue sur ces nœuds restent classés en lecture sous FACTURATION.
        foreach (var o in Specialisation.Outils.Where(o => aval.Contains(o.Noeud) && o.Action == ActionsDroits.Consulter))
            Assert.Equal(ClasseOutil.Lecture, ReglesDelegation.ClasserOutil(new OutilAgent(o.Noeud, o.Action), mcp, plafond, [GardeFou.Facturation], options));
    }

    /// <summary>Lot 24 (A5, A6) : proposer_validation d'une pièce de la chaîne aval refusé sous FACTURATION, accepté une fois levé.</summary>
    [Theory]
    [InlineData(TypesDocument.VSituation)]
    [InlineData(TypesDocument.VFactureAvt)]
    [InlineData(TypesDocument.VAvoir)]
    public async Task Proposer_validation_de_la_chaine_aval_selon_le_garde_fou(string type)
    {
        Task<ReponseInterne> Envoyer(string m, string chemin, string? corps, CancellationToken _) => Task.FromResult(new ReponseInterne(200,
            chemin.Contains("/types", StringComparison.Ordinal)
                ? $$"""[{"tyd_id":9,"tyd_code":"{{type}}","tyd_famille":"VENTE","tyd_libelle":"Pièce"}]"""
                : chemin.Contains("avertissements", StringComparison.Ordinal) ? "[]"
                : """{"document":{"ent_id":5,"ent_tyd_id":9,"ent_verrouille":false,"ent_version":1,"ent_numero":"X1"},"lignes":[]}"""));
        ExecutionOutil Exec(string[] gardes) => new(Specialisation.Outil("proposer_validation")!, new Dictionary<string, JsonNode?> { ["id"] = 5L }, gardes, Envoyer, lectureSeule: true);
        var refuse = await McpPropositionsBtp.ProposerValidationAsync(Exec([GardeFou.Facturation]), default);
        Assert.True(refuse.Statut == 403, refuse.Corps);
        Assert.Contains(ErreursMcpBtp.FacturationRefusee, refuse.Corps);
        var x = Exec([GardeFou.Validation]);
        var accepte = await McpPropositionsBtp.ProposerValidationAsync(x, default);
        Assert.Equal(200, accepte.Statut);
        Assert.NotNull(x.Proposition);
    }

    /// <summary>Lot 14 : nœud exact par type, refusé sans droit ou sous TIERS (403 côté module Droits, outil retiré du catalogue).</summary>
    [Fact]
    public void Lire_fiches_noeud_exact_et_refus()
    {
        var options = new OptionsDelegation(null, Specialisation.NoeudsRetenus, Specialisation.Interdits, Specialisation.NoeudsRetenusEcriture);
        var plafond = new PlafondDelegation(ModelePlafond.Lecture);
        var profil = new DroitsMcp(false, new Dictionary<string, IReadOnlyDictionary<string, string>> { ["fiches/affaire"] = Tout(ActionsDroits.Consulter), ["fiches/personne"] = Tout(ActionsDroits.Consulter) });
        foreach (var (nom, noeud) in new[] { ("lire_tiers", "fiches/personne"), ("lire_affaire", "fiches/affaire"), ("lire_element", "fiches/element") })
            Assert.Equal(noeud, Specialisation.Outil(nom)!.Noeud);
        OutilAgent Outil(string nom) => new(Specialisation.Outil(nom)!.Noeud, ActionsDroits.Consulter);
        Assert.Equal(ClasseOutil.Lecture, ReglesDelegation.ClasserOutil(Outil("lire_affaire"), profil, plafond, [], options));
        Assert.Equal(ClasseOutil.Interdit, ReglesDelegation.ClasserOutil(Outil("lire_element"), profil, plafond, [], options));
        Assert.Equal(ClasseOutil.Interdit, ReglesDelegation.ClasserOutil(Outil("lire_tiers"), profil, plafond, [GardeFou.Tiers], options));
    }

    /// <summary>Lot 14 : affaire avec son chargé d'affaires (aff_responsable_ind_id, code de champ responsable_ind_id) rendue telle quelle.</summary>
    [Fact]
    public async Task Lire_affaire_avec_charge_d_affaires()
    {
        var outil = Specialisation.Outil("lire_affaire")!;
        var x = Fiches("lire_affaire", [], new() { ["/api/fiches/affaire/"] = """{"id":"8","valeurs":{"code":"AFF-1","responsable_ind_id":12}}""" }, new(), 8);
        Assert.True(ServiceMcp.Requete(outil, new Dictionary<string, JsonNode?> { ["id"] = 8 }, out var chemin, out _, out _));
        Assert.Equal("/api/fiches/affaire/8", chemin);
        var r = await x.EnvoyerAsync("GET", chemin, null, default);
        Assert.Equal(12, JsonNode.Parse(r.Corps)!["valeurs"]!["responsable_ind_id"]!.GetValue<int>());
        Assert.Equal("/fiche/affaire/8", Specialisation.Adresse(outil, new JsonObject { ["id"] = "8" }));
    }

    /// <summary>Lot 14 : ouvrage avec composition (texte JSON) ; sous COUTS, déboursé, coefficients et prix des lignes retirés, prix de vente gardé.</summary>
    [Fact]
    public async Task Lire_element_ouvrage_composition_sans_couts()
    {
        var outil = Specialisation.Outil("lire_element")!;
        var fiche = new JsonObject
        {
            ["id"] = "3",
            ["valeurs"] = new JsonObject
            {
                ["code"] = "OUV1", ["type"] = "OUVRAGE", ["pv"] = 100, ["pa"] = 60, ["pr"] = 66, ["coef_fg"] = 1.1, ["coef_benef"] = 1.2,
                ["composition"] = """{"mode":"V","lignes":[{"lig_id":1,"lig_designation":"Béton","lig_quantite":2,"lig_pa":30,"lig_pr":33,"lig_pv":50,"lig_montant_pa":60}]}""",
            },
        };
        var reponses = new Dictionary<string, string> { ["/api/fiches/element/"] = fiche.ToJsonString() };
        var r = await SpecialisationMcpBtp.LireElementAsync(Fiches("lire_element", [GardeFou.Couts], reponses, new(), 3), default);
        var lisible = JsonNode.Parse(r.Corps)!;
        Assert.IsType<JsonArray>(lisible["valeurs"]!["composition"]!["lignes"]);
        var f = FiltreSensible.Filtrer(lisible, FiltreSensible.Cles([GardeFou.Couts], Specialisation.ClesSensibles, outil.ClesSensibles), new HashSet<string>());
        var texte = f.Reponse!.ToJsonString();
        foreach (var c in new[] { "\"pa\"", "\"pr\"", "\"coef_fg\"", "\"coef_benef\"", "lig_pa", "lig_pr", "lig_montant_pa" }) Assert.DoesNotContain(c, texte);
        Assert.Equal(100, f.Reponse!["valeurs"]!["pv"]!.GetValue<int>());
        Assert.Equal(50, f.Reponse!["valeurs"]!["composition"]!["lignes"]![0]!["lig_pv"]!.GetValue<int>());
        var libre = FiltreSensible.Filtrer(lisible, FiltreSensible.Cles([], Specialisation.ClesSensibles, outil.ClesSensibles), new HashSet<string>());
        Assert.Empty(libre.ClesRetirees);
        Assert.Equal("/fiche/element/3", Specialisation.Adresse(outil, new JsonObject { ["id"] = "3" }));
    }

    /// <summary>Lot 13 : deux pages de bibliothèque (décalage toujours transmis, suite et signal de troncature).</summary>
    [Fact]
    public async Task Bibliotheque_deux_pages_avec_suite_et_troncature()
    {
        var outil = Specialisation.Outil("rechercher_bibliotheque")!;
        var chemins = new List<string>();
        Task<ReponseInterne> Envoyer(string m, string chemin, string? corps, CancellationToken _)
        {
            chemins.Add(chemin);
            var decalage = int.Parse(chemin.Split("decalage=")[1].Split('&')[0]);
            var page = new JsonObject { ["elements"] = new JsonArray(new JsonObject { ["id"] = decalage + 1 }, new JsonObject { ["id"] = decalage + 2 }), ["tronque"] = decalage == 0 };
            return Task.FromResult(new ReponseInterne(200, page.ToJsonString()));
        }
        ExecutionOutil Executer(Dictionary<string, JsonNode?> a) => new(outil, a, [], Envoyer);

        var p1 = JsonNode.Parse((await SpecialisationMcpBtp.RechercherBibliothequeAsync(Executer(new() { ["recherche"] = "bet" }), default)).Corps)!;
        Assert.True(p1["tronque"]!.GetValue<bool>());
        Assert.Equal(2, p1["suite"]!.GetValue<int>());
        var p2 = JsonNode.Parse((await SpecialisationMcpBtp.RechercherBibliothequeAsync(Executer(new() { ["recherche"] = "bet", ["decalage"] = p1["suite"]!.DeepClone() }), default)).Corps)!;
        Assert.False(p2["tronque"]!.GetValue<bool>());
        Assert.Null(p2["suite"]);
        Assert.Equal(3, p2["elements"]![0]!["id"]!.GetValue<int>());
        Assert.Contains("decalage=0", chemins[0]);
        Assert.Contains("decalage=2", chemins[1]);
        Assert.Equal("elements", outil.CleListe);
    }

    /// <summary>Lot 13 : lister_vues enveloppe la route des vues (filtre par contexte) ; règle de visibilité du module Liste (vue personnelle d'un autre absente).</summary>
    [Fact]
    public void Lister_vues_par_contexte_et_visibilite_du_delegant()
    {
        var outil = Specialisation.Outil("lister_vues")!;
        Assert.True(ServiceMcp.Requete(outil, new Dictionary<string, JsonNode?> { ["contexte"] = "V_DEVIS", ["ignore"] = 1 }, out var chemin, out _, out _));
        Assert.Equal("/api/listes/vues?contexte=V_DEVIS", chemin);
        Assert.Equal("listes", outil.Noeud);

        var liste = new LogiBTP.Listes.Web.SpecialisationListe();
        var moi = new Utilisateur("moi", "COMMERCIAL", "G1");
        LogiBTP.Listes.Web.VueListe Vue(string proprietaire, string partage, string? groupe = null) =>
            new() { VliProprietaire = proprietaire, VliPartage = partage, VliGroupe = groupe };
        Assert.True(liste.PeutVoir(Vue("moi", "P"), moi));
        Assert.False(liste.PeutVoir(Vue("autre", "P"), moi));
        Assert.True(liste.PeutVoir(Vue("autre", "T"), moi));
        Assert.True(liste.PeutVoir(Vue("autre", "G", "G1"), moi));
        Assert.False(liste.PeutVoir(Vue("autre", "G", "G2"), moi));
    }

    [Fact]
    public void Liste_blanche_exacte_les_routes_de_masquage_ne_sont_jamais_couvertes()
    {
        // Outils de lecture : aucune route d'écriture à ouvrir ; un outil d'écriture sur une fiche ne couvre pas ses voisines.
        var plafond = Plafond() with { RoutesEcriture = [new("POST", "/api/fiches/{type}/{id}"), new("POST", "/api/documents")] };
        Assert.True(AgentsDroits.RoutePermise(plafond, "POST", "/api/fiches/{type}/{id:long}"));
        Assert.False(AgentsDroits.RoutePermise(plafond, "POST", "/api/fiches/{type}/{id}/confidentiel"));
        Assert.False(AgentsDroits.RoutePermise(plafond, "POST", "/api/fiches/{type}/{id}/secret"));
        Assert.False(AgentsDroits.RoutePermise(plafond, "POST", "/api/documents/{id:long}/valider"));
        Assert.False(AgentsDroits.RoutePermise(plafond, "POST", "/api/cas-test"));
    }

    [Fact]
    public void Adresses_des_resultats()
    {
        Assert.Equal("/document/42", SpecialisationMcpBtp.AdresseElement("V_DEVIS", "42"));
        Assert.Equal("/fiche/chantier/7", SpecialisationMcpBtp.AdresseElement(TypesFiche.Chantier, "7"));
        Assert.Equal("/fiche/salarie/3", SpecialisationMcpBtp.AdresseElement("interim", "3"));
        Assert.Null(SpecialisationMcpBtp.AdresseElement("pointage", "3"));
        var doc = Specialisation.Outil("lire_document")!;
        Assert.Equal("/document/12", Specialisation.Adresse(doc, new JsonObject { ["document"] = new JsonObject { ["ent_id"] = 12 } }));
        Assert.Equal("/fiche/personne/5", Specialisation.Adresse(Specialisation.Outil("designer_tiers")!, new JsonObject { ["per_id"] = 5 }));
        Assert.Equal("/fiche/marche/9", Specialisation.Adresse(Specialisation.Outil("lire_marche")!, new JsonObject { ["id"] = "9" }));
        Assert.Equal("https://demo.exemple.fr/document/12", ServiceMcp.Absolue("https://demo.exemple.fr", AdressesApp.UrlDocument(12)));
    }

    private static readonly Utilisateur AgentAdmin = new("admin", Profils.Admin) { Agent = new AgentRequete("D1", "Claude") };

    /// <summary>Droits d'essai : tout ou rien.</summary>
    private sealed class DroitsEssai(bool tout) : IDroits
    {
        public Task<string?> PorteeAsync(Utilisateur u, string noeud, string action, CancellationToken ct) => Task.FromResult(tout ? PorteesDroits.Tout : null);
        public Task<IReadOnlyList<ProfilDroits>> ProfilsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<ProfilDroits>>([]);
    }

    [Fact]
    public async Task Controles_par_identite_refuses_a_un_agent()
    {
        var acces = new HttpContextAccessor();
        // Agent au compte d'un administrateur, sans droits (plafond) : refusé avant toute lecture en base.
        Assert.False(await new SpecialisationStockBtp(acces).PeutGererAsync(null!, AgentAdmin, default));
        var execution = new SpecialisationExecutionBtp(acces);
        Assert.False(await execution.PeutValiderAsync(null!, null!, null, AgentAdmin, default));
        Assert.False(await execution.PeutControlerAsync(null!, null!, AgentAdmin, default));
        await Assert.ThrowsAsync<ExceptionMetier>(() => DelegationsControle.EnregistrerAsync(null!, 1, [], AgentAdmin, default));
        // Humain administrateur : inchangé.
        Assert.True(await new SpecialisationStockBtp(acces).PeutGererAsync(null!, new Utilisateur("admin", Profils.Admin), default));
        Assert.True(await execution.PeutValiderAsync(null!, null!, null, new Utilisateur("admin", Profils.Admin), default));

        // Plafond qui couvre l'action : l'identité reprend la main ; qui ne la couvre pas : refus.
        Assert.True(await AgentsBtp.CouvertAsync(AgentAdmin, "stock", ActionsDroits.Modifier,
            new ServiceCollection().AddSingleton<IDroits>(new DroitsEssai(true)).BuildServiceProvider(), default));
        Assert.False(await AgentsBtp.CouvertAsync(AgentAdmin, "stock", ActionsDroits.Modifier,
            new ServiceCollection().AddSingleton<IDroits>(new DroitsEssai(false)).BuildServiceProvider(), default));
        Assert.False(await AgentsBtp.CouvertAsync(AgentAdmin, "stock", ActionsDroits.Modifier, null, default));
        Assert.True(await AgentsBtp.CouvertAsync(new Utilisateur("x", "SAISIE"), "stock", ActionsDroits.Modifier, null, default));
    }

    [Fact]
    public void Particulier_designe_par_son_code_seul()
    {
        Assert.Equal(new TiersDesigne(4, "T4", null, null, true), DesignationTiersBtp.Designer(4, "T4", "Dupont Jean", "Lyon", false));
        Assert.Equal(new TiersDesigne(5, "T5", "SCI Dupont", "Lyon", false), DesignationTiersBtp.Designer(5, "T5", "SCI Dupont", "Lyon", true));
    }

    /// <summary>Base LOGIBTP_TEST_PG : recherche d'un tiers ; particulier introuvable par son nom, trouvé par son code exact. Transaction annulée.</summary>
    [Fact]
    public async Task Designation_des_tiers_en_base()
    {
        var connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
        if (string.IsNullOrEmpty(connexion)) return;
        await using var c = new NpgsqlConnection(connexion);
        await c.OpenAsync();
        await using var tx = await c.BeginTransactionAsync();
        async Task<long> Personne(string code, string raison, string niveau)
        {
            await using var k = new NpgsqlCommand("INSERT INTO personne (per_code, per_niv_code, per_raison_sociale) VALUES (@c, @n, @r) RETURNING per_id", c, tx);
            k.Parameters.AddWithValue("c", code); k.Parameters.AddWithValue("n", niveau); k.Parameters.AddWithValue("r", raison);
            return (long)(await k.ExecuteScalarAsync())!;
        }
        var morale = await Personne("ZZMCP01", "ZZ Métallerie Essai", "SOCIETE");
        var particulier = await Personne("ZZMCP02", "Zzdupont Jeanne", "PARTICULIER");
        await using (var k = new NpgsqlCommand("""
            WITH c AS (INSERT INTO coordonnee (coo_nature, coo_ligne1, coo_code_postal, coo_ville) VALUES ('ADRESSE', '1 rue A', '69100', 'Villeurbanne') RETURNING coo_id)
            INSERT INTO usage_coordonnee (uco_coo_id, uco_per_id, uco_principal) SELECT coo_id, @p, TRUE FROM c
            """, c, tx))
        {
            k.Parameters.AddWithValue("p", morale);
            await k.ExecuteNonQueryAsync();
        }
        var options = new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(c).UseSnakeCaseNamingConvention().Options;
        await using var db = new LogiBtpContext(options);
        await db.Database.UseTransactionAsync(tx);

        var m = Assert.Single(await DesignationTiersBtp.RechercherAsync(db, "zz metallerie", null, null, null, default));
        Assert.Equal(new TiersDesigne(morale, "ZZMCP01", "ZZ Métallerie Essai", "Villeurbanne", false), m);
        Assert.Empty(await DesignationTiersBtp.RechercherAsync(db, "Zzdupont", null, null, null, default));
        Assert.Equal(new TiersDesigne(particulier, "ZZMCP02", null, null, true),
            Assert.Single(await DesignationTiersBtp.RechercherAsync(db, "zzmcp02", null, null, null, default)));
        Assert.Equal(new TiersDesigne(particulier, "ZZMCP02", null, null, true),
            Assert.Single(await DesignationTiersBtp.RechercherAsync(db, null, particulier, null, null, default)));
        Assert.Empty(await DesignationTiersBtp.RechercherAsync(db, " ", null, null, null, default));
        await tx.RollbackAsync();
    }
}
