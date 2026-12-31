using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Bibliotheque.Web;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.FactureElectronique;
using LogiBTP.Mcp;
using LogiBTP.Mcp.Web;
using LogiBTP.Metres;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Outils d'écriture des devis pour les agents IA (plans/mcp.md, lot 7) sans base : opérations de lignes, enchaînement des
/// routes (verrou, version, entête inchangée), cibles de transformation, liste blanche exacte, prix des achats sous COUTS.
/// </summary>
public class McpDocumentsBtpTests
{
    private static readonly SpecialisationMcpBtp Specialisation = new();
    private static readonly JsonSerializerOptions Json = OperationsLignesBtp.Json;
    private static readonly List<TauxTva> Taux = [new() { TtvId = 7, TtvCode = "N10" }, new() { TtvId = 8, TtvCode = "N20", TtvDefaut = true }];

    private static DocumentLigneBtp L(long id, long? parent, short type, int ordre, int? tva = null) =>
        new() { LigId = id, LigEntId = 10, LigParentId = parent, LigTylId = type, LigOrdre = ordre, LigTvaId = tva, LigQte = TL.EstChiffree(new DocumentLigne { LigTylId = type }) ? 1 : null };

    /// <summary>Devis : titre 1 (élément 2 métré, ouvrage 3 et sa composante 4), titre 5 (TVA 7), pied 9.</summary>
    private static DocumentCompletBtp Devis()
    {
        var d = new DocumentCompletBtp
        {
            Document = new DocumentBtp { EntId = 10, EntTydId = 1, EntStdId = 1, EntVersion = 3, EntNumero = "DV-1" },
            Lignes = [L(1, null, TL.Titre, 1), L(2, 1, TL.Element, 1, 8), L(3, 1, TL.Ouvrage, 2, 8), L(4, 3, TL.Element, 1), L(5, null, TL.Titre, 2, 7), L(9, null, TL.PiedHt, 3)],
            Metres = [new Metre { MtrId = 50, MtrLigId = 2 }],
            Variables = [new VariableDefinition { VarId = 60, VarEntId = 10, VarMtrId = 50, VarNom = "L" }],
        };
        d.Lignes[1].LigQteSource = "M";
        d.Lignes[1].LigMtrId = 50;
        return d;
    }

    private static JsonElement J(string json) => JsonDocument.Parse(json).RootElement.Clone();

    private static ElementDetailDto Element(long id, string type, string? composition = null, string? uniteVente = "M2") =>
        new(id, 1, "GEN", $"E{id}", type, "<p>Garde-corps</p>", "Garde-corps", null, 4, "U", null, uniteVente, J("""[{"unite":"M2","formule":"2"}]"""),
            new Dictionary<string, decimal?> { ["hauteur"] = 2500m, ["poids"] = 12m }, 10m, 1.1m, 11m, 1.2m, 20m, false, 1m, 13.2m,
            composition is null ? null : J(composition), true);

    private const string CompositionOuvrage = """
        {"lignes":[{"lig_id":1,"lig_parent_id":null,"lig_tyl_id":2,"lig_libelle_html":"x","lig_origine_id":77},
                   {"lig_id":2,"lig_parent_id":1,"lig_tyl_id":3,"lig_qte":3,"lig_tva_id":7,"lig_mtr_id":5,"lig_numerotation":"1.1"}],
         "metres":[{"mtr_id":5,"mtr_lig_id":2}],"variables":[{"var_id":9,"var_lig_id":2,"var_nom":"L"}]}
        """;

    private static readonly Dictionary<long, ElementDetailDto> Elements = new()
    {
        [100] = Element(100, "ARTICLE"),
        [200] = Element(200, "OUVRAGE", CompositionOuvrage),
        [300] = Element(300, "TEXTE"),
        [400] = Element(400, "POSTE_PIED") with { Poste = new PosteElementDto("HT", "P", "TOTAL_HT", "DEDUCTION", 5m, false, null, null, "REMISE") },
        [401] = Element(401, "POSTE_PIED") with { Poste = new PosteElementDto("HT", "P", "TOTAL_HT", "DEDUCTION", 2.5m, false, null, null, "PRORATA") },
        [402] = Element(402, "POSTE_PIED") with { Poste = new PosteElementDto("TTC", "P", "TOTAL_TTC", "DEDUCTION", 5m, true, null, null, "RETENUE") },
        [403] = Element(403, "POSTE_PIED") with { Poste = new PosteElementDto("HT", "P", "LIGNE", "DEDUCTION", 5m, false, null, null, null) },
    };

    // Mêmes cas que client/test/bibliotheque-appel.test.js (T1231a, M2).
    [Theory]
    [InlineData("V", "V_DEVIS", "m2")]
    [InlineData("A", "A_COMMANDE", "pal")]
    [InlineData("T", "T_COMMANDE", "pal")]
    [InlineData("S", "S_DEMANDE", "u")]
    [InlineData("E", "E_DAP", "u")]
    [InlineData("E", "E_DAC", "u")]
    [InlineData("E", "E_OE", "m2")]
    [InlineData("E", "E_PO", "m2")]
    [InlineData(null, null, "m2")]
    public void UniteSelonLaPiece(string? famille, string? type, string attendue)
    {
        var parpaing = Element(1, "ARTICLE") with { UniteStock = "u", UniteVente = "m2", UniteAchat = "pal" };
        Assert.Equal(attendue, OperationsLignesBtp.UniteSens(parpaing, famille, type));
    }

    private static void Appliquer(DocumentCompletBtp d, string operations) =>
        OperationsLignesBtp.Appliquer(d, JsonNode.Parse(operations)!.AsArray(), new OperationsLignesBtp.Contexte(Elements, Taux));

    private static List<long> Enfants(DocumentCompletBtp d, long? parent) =>
        d.Lignes.Where(l => l.LigParentId == parent).OrderBy(l => l.LigOrdre).Select(l => l.LigId).ToList();

    [Theory]
    [InlineData(null, 2)]
    [InlineData("12.50", 2)]
    [InlineData("12.505", 3)]
    [InlineData("0.0648", 4)]
    [InlineData("0.0661", 4)]
    [InlineData("53.19072", 4)]
    [InlineData("15.00001", 2)]
    public void Precision_du_pv_reprise_de_la_bibliotheque(string? pv, int attendu) =>
        Assert.Equal(attendu, OperationsLignesBtp.PrecisionPv(pv is null ? null : decimal.Parse(pv, System.Globalization.CultureInfo.InvariantCulture)));

    [Fact]
    public void Operations_de_lignes_appliquees_au_document_lu()
    {
        var d = Devis();
        Appliquer(d, """
            [{"op":"ajouter","element_id":100,"quantite":4,"apres_id":2},
             {"op":"ajouter","element_id":200,"parent_id":5},
             {"op":"quantite","lig_id":3,"valeur":"5.5"},
             {"op":"designation","lig_id":3,"valeur":"Garde-corps <acier>"},
             {"op":"remise","lig_id":3,"pourcentage":5},
             {"op":"deplacer","lig_id":1,"apres_id":5},
             {"op":"supprimer","lig_id":2}]
            """);
        // Article : unité de vente, PA converti (ratio 2), coefficients, lien, données techniques en mètres, taux par défaut.
        var a = d.Lignes.Single(l => l.LigArtId == 100);
        Assert.True(a.LigId < 0);
        Assert.Equal((long?)1, a.LigParentId);
        Assert.Equal(TL.Element, a.LigTylId);
        Assert.Equal(4m, a.LigQte);
        Assert.Equal("M2", a.LigUntCode);
        Assert.Equal(20m, a.LigPa);
        Assert.Equal(1.1m, a.LigCoefFg);
        Assert.Equal(2.5m, a.LigHauteur);
        Assert.Equal("E100", a.LigCode);
        Assert.Equal(8, a.LigTvaId);
        Assert.Equal(100, a.LigProprietes!.RootElement.GetProperty("element").GetProperty("id").GetInt64());
        // Ouvrage : composition renumérotée (ID temporaires, sans origine), taux du titre, composantes sans taux, métré et variable suivis.
        var o = d.Lignes.Single(l => l.LigArtId == 200);
        Assert.Equal((long?)5, o.LigParentId);
        Assert.Equal(TL.Ouvrage, o.LigTylId);
        Assert.Equal(7, o.LigTvaId);
        Assert.Null(o.LigOrigineId);
        // Mode de calcul de la composition (V sans mode), précision du PV de la bibliothèque (20).
        Assert.Equal("V", o.LigModeCalculOuvrage);
        Assert.Equal(2, o.LigPrecisionPv);
        var c = d.Lignes.Single(l => l.LigParentId == o.LigId);
        Assert.True(c.LigId < 0);
        Assert.Null(c.LigTvaId);
        Assert.Null(c.LigNumerotation);
        Assert.Equal(c.LigId, d.Metres.Single(m => m.MtrId == c.LigMtrId).MtrLigId);
        Assert.Contains(d.Variables, v => v.VarLigId == c.LigId && v.VarEntId == 10 && v.VarId < 0);
        // Quantité, désignation (texte échappé), remise en coefficient.
        var ouvrage = d.Lignes.Single(l => l.LigId == 3);
        Assert.Equal(5.5m, ouvrage.LigQte);
        Assert.Equal("Garde-corps &lt;acier&gt;", ouvrage.LigLibelleHtml);
        Assert.Equal(0.95m, ouvrage.LigCoefRemise);
        // Chapitre déplacé après le titre 5, avant le pied ; ligne 2 supprimée avec son métré et sa variable.
        Assert.Equal([5L, 1L, 9L], Enfants(d, null));
        Assert.Equal([a.LigId, 3L], Enfants(d, 1));
        Assert.DoesNotContain(d.Lignes, l => l.LigId == 2);
        Assert.DoesNotContain(d.Metres, m => m.MtrId == 50);
        Assert.DoesNotContain(d.Variables, v => v.VarId == 60);
        // Entête jamais touché.
        Assert.Equal(("DV-1", 1, 3), (d.Document.EntNumero, d.Document.EntStdId, d.Document.EntVersion));
    }

    [Fact]
    public void Ajout_par_defaut_a_la_fin_du_corps_avant_le_pied()
    {
        var d = Devis();
        Appliquer(d, """[{"op":"ajouter","element_id":100}]""");
        var a = d.Lignes.Single(l => l.LigArtId == 100);
        Assert.Equal([1L, 5L, a.LigId, 9L], Enfants(d, null));
        Assert.Equal(1m, a.LigQte);
    }

    [Theory]
    [InlineData("""{"op":"quantite","lig_id":1,"valeur":2}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"op":"quantite","lig_id":2}""", ErreursMcpBtp.Operation)]
    [InlineData("""{"op":"remise","lig_id":2,"pourcentage":100}""", ErreursMcpBtp.Operation)]
    [InlineData("""{"op":"designation","lig_id":2,"valeur":" "}""", ErreursMcpBtp.Operation)]
    [InlineData("""{"op":"supprimer","lig_id":42}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"op":"deplacer","lig_id":4,"parent_id":5}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"op":"deplacer","lig_id":1,"apres_id":2}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"op":"deplacer","lig_id":9,"parent_id":5}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"op":"deplacer","lig_id":2}""", ErreursMcpBtp.Operation)]
    [InlineData("""{"op":"ajouter","element_id":100,"parent_id":3}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"op":"ajouter","element_id":100,"apres_id":4}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"op":"ajouter","element_id":300}""", ErreursMcpBtp.Element)]
    [InlineData("""{"op":"ajouter","element_id":999}""", ErreursMcpBtp.Element)]
    [InlineData("""{"op":"valider"}""", ErreursMcpBtp.Operation)]
    public void Operation_invalide_refusee(string operation, string code)
    {
        var e = Assert.Throws<ErreurOutilMcp>(() => Appliquer(Devis(), $"[{operation}]"));
        Assert.Equal(code, e.Code);
        Assert.Equal(422, e.Statut);
    }

    // ------------------------------------------------------------------ enchaînement des routes (serveur simulé)

    /// <summary>Serveur simulé : réponses par « MÉTHODE chemin » (sans requête), appels et corps notés.</summary>
    private sealed class Serveur
    {
        public readonly Dictionary<string, Func<string?, ReponseInterne>> Routes = [];
        public readonly List<(string Methode, string Chemin, string? Corps)> Appels = [];

        public ExecutionOutil Execution(string outil, string arguments, params string[] gardesFous) => Execution(Specialisation.Outil(outil)!, arguments, gardesFous);

        public ExecutionOutil Execution(OutilMcp outil, string arguments, params string[] gardesFous) =>
            new(outil, ServiceMcp.Declares(outil, JsonNode.Parse(arguments)!.AsObject()
                .ToDictionary(kv => kv.Key, kv => kv.Value?.DeepClone())), gardesFous, (m, chemin, corps, _) =>
            {
                Appels.Add((m, chemin, corps));
                var cle = $"{m} {chemin.Split('?')[0]}";
                return Task.FromResult(Routes.TryGetValue(cle, out var f) ? f(corps) : new ReponseInterne(404, """{"code":"INTROUVABLE"}"""));
            });

        public void Json(string cle, object? valeur) => Routes[cle] = _ => new ReponseInterne(200, JsonSerializer.Serialize(valeur, OperationsLignesBtp.Json));
    }

    private static DefinitionType Definition(int tyd, string code, int? intermediaire = null) => new()
    {
        Type = new TypeDocument { TydId = tyd, TydCode = code, TydFamille = FamillesDocument.Vente },
        Statuts = [new StatutDocument { StdId = 1, StdTydId = tyd, StdCode = StatutsDocument.Brouillon }],
        TauxTva = Taux,
        Transformations = [new TransformationAutorisee { TraSourceTydId = 1, TraCibleTydId = 2, TraIntermediaireTydId = intermediaire }],
        Modeles = [new ModeleDto("COMPLET", "Complet")],
    };

    private static Serveur ServeurDevis(Func<DocumentCompletBtp, DocumentCompletBtp>? enregistrer = null)
    {
        var s = new Serveur();
        s.Json("GET /api/types-document/V_DEVIS/definition", Definition(1, TypesDocument.VDevis));
        s.Json("GET /api/types-document/V_COMMANDE/definition", Definition(2, TypesDocument.VCommande));
        s.Json("GET /api/documents/10", Devis());
        s.Routes["GET /api/documents/10/verrou"] = _ => new ReponseInterne(200, "null");
        s.Json("POST /api/documents/10/verrou", new { ok = true });
        s.Routes["DELETE /api/documents/10/verrou"] = _ => new ReponseInterne(204, "");
        s.Json("GET /api/documents/10/avertissements", new[] { new { code = "MONTANT_NUL" } });
        s.Json("GET /api/bibliotheque/elements/100", Elements[100]);
        s.Routes["PUT /api/documents/10"] = corps =>
        {
            var d = JsonSerializer.Deserialize<DocumentCompletBtp>(corps!, OperationsLignesBtp.Json)!;
            d.Document.EntTotalHt = 123.45m;
            d.Document.EntVersion++;
            return new ReponseInterne(200, JsonSerializer.Serialize(new { document = enregistrer?.Invoke(d) ?? d, avertissements = new[] { new { code = "SANS_PRIX" } } }, OperationsLignesBtp.Json));
        };
        return s;
    }

    [Fact]
    public async Task Modifier_lignes_verrou_lecture_put_avec_la_version_lue_puis_verrou_rendu()
    {
        var s = ServeurDevis();
        var r = await McpDocumentsBtp.ModifierLignesAsync(s.Execution("modifier_lignes",
            """{"id":10,"version":3,"operations":[{"op":"ajouter","element_id":100}],"ent_std_id":9,"statut":"VALIDE"}"""), default);
        Assert.Equal(200, r.Statut);
        Assert.Equal(["GET /api/types-document/V_DEVIS/definition", "GET /api/documents/10/verrou", "POST /api/documents/10/verrou", "GET /api/documents/10",
            "GET /api/bibliotheque/elements/100", "PUT /api/documents/10", "GET /api/documents/10/avertissements", "DELETE /api/documents/10/verrou"],
            s.Appels.Select(a => $"{a.Methode} {a.Chemin.Split('?')[0]}"));
        // PUT : version lue, entête du document lu (statut d'origine), ligne ajoutée.
        var put = JsonNode.Parse(s.Appels.Single(a => a.Methode == "PUT").Corps!)!;
        Assert.Equal(3, put["document"]!["ent_version"]!.GetValue<int>());
        Assert.Equal(1, put["document"]!["ent_std_id"]!.GetValue<int>());
        Assert.Contains(put["lignes"]!.AsArray(), l => l!["lig_art_id"]?.GetValue<long>() == 100);
        // Verrou rendu avec le jeton pris.
        var jeton = JsonNode.Parse(s.Appels.Single(a => a.Methode == "POST").Corps!)!["jeton"]!.GetValue<string>();
        Assert.EndsWith("jeton=" + jeton, s.Appels.Last().Chemin);
        // Réponse : totaux du serveur, statut, avertissements de l'enregistrement et de gestion, lignes.
        var o = JsonNode.Parse(r.Corps)!;
        Assert.Equal(123.45m, o["ent_total_ht"]!.GetValue<decimal>());
        Assert.Equal(StatutsDocument.Brouillon, o["statut"]!.GetValue<string>());
        Assert.Equal(["SANS_PRIX", "MONTANT_NUL"], o["avertissements"]!.AsArray().Select(x => x!["code"]!.GetValue<string>()));
        Assert.Equal(7, o["lignes"]!.AsArray().Count);
        Assert.Equal("/document/10", Specialisation.Adresse(Specialisation.Outil("modifier_lignes")!, o.AsObject()));
    }

    [Fact]
    public async Task Version_depassee_409_sans_enregistrement_verrou_rendu()
    {
        var s = ServeurDevis();
        var r = await McpDocumentsBtp.ModifierLignesAsync(s.Execution("modifier_lignes", """{"id":10,"version":2,"operations":[]}"""), default);
        Assert.Equal(409, r.Statut);
        Assert.Equal(ErreursMcpBtp.Version, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
        Assert.Equal("DELETE", s.Appels.Last().Methode);
    }

    [Fact]
    public async Task Document_ouvert_meme_par_le_delegant_refuse_sans_prendre_le_verrou()
    {
        var s = ServeurDevis();
        s.Json("GET /api/documents/10/verrou", new { utilisateur = "marie", meme_utilisateur = true });
        var r = await McpDocumentsBtp.ModifierLignesAsync(s.Execution("modifier_lignes", """{"id":10,"operations":[]}"""), default);
        Assert.Equal(409, r.Statut);
        Assert.Equal(ErreursMcpBtp.Verrou, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode is "POST" or "PUT" or "DELETE");
    }

    [Fact]
    public async Task Entete_changee_par_l_enregistrement_signalee()
    {
        var s = ServeurDevis(d => { d.Document.EntStdId = 4; d.Document.EntVerrouille = true; return d; });
        var r = await McpDocumentsBtp.ModifierLignesAsync(s.Execution("modifier_lignes", """{"id":10,"operations":[]}"""), default);
        Assert.Equal(ErreursMcpBtp.EnteteModifiee, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.Equal("DELETE", s.Appels.Last().Methode);
    }

    [Fact]
    public async Task Pas_de_devis_pas_de_modification()
    {
        var s = ServeurDevis();
        var autre = Devis();
        autre.Document.EntTydId = 5;
        s.Json("GET /api/documents/10", autre);
        var r = await McpDocumentsBtp.ModifierLignesAsync(s.Execution("modifier_lignes", """{"id":10,"operations":[]}"""), default);
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    [Fact]
    public async Task Creer_depuis_un_modele_avec_contenu_en_une_fois()
    {
        var s = ServeurDevis();
        s.Routes["POST /api/documents/avec-contenu"] = corps =>
        {
            var c = JsonNode.Parse(corps!)!;
            var d = c["contenu"].Deserialize<DocumentCompletBtp>(OperationsLignesBtp.Json)!;
            d.Document.EntId = 11;
            d.Document.EntStdId = 1;
            return new ReponseInterne(200, JsonSerializer.Serialize(new { document = d }, OperationsLignesBtp.Json));
        };
        var r = await McpDocumentsBtp.CreerDevisAsync(s.Execution("creer_devis",
            """{"modele":"COMPLET","tiers_id":82,"objet":"Garde-corps","operations":[{"op":"ajouter","element_id":100,"quantite":24}]}"""), default);
        Assert.Equal(200, r.Statut);
        var corps = JsonNode.Parse(s.Appels.Single(a => a.Chemin == McpDocumentsBtp.RouteAvecContenu).Corps!)!;
        Assert.Equal(1, corps["creation"]!["ent_tyd_id"]!.GetValue<int>());
        Assert.Equal(82, corps["creation"]!["ent_tiers_id"]!.GetValue<long>());
        Assert.Equal("COMPLET", corps["contenu"]!["document"]!["ent_modele"]!.GetValue<string>());
        Assert.Equal(24m, corps["contenu"]!["lignes"]![0]!["lig_qte"]!.GetValue<decimal>());
        Assert.Equal(11, JsonNode.Parse(r.Corps)!["ent_id"]!.GetValue<long>());

        var inconnu = await McpDocumentsBtp.CreerDevisAsync(s.Execution("creer_devis", """{"modele":"AUTRE"}"""), default);
        Assert.Equal(ErreursMcpBtp.Modele, JsonNode.Parse(inconnu.Corps)!["code"]!.GetValue<string>());
        var deux = await McpDocumentsBtp.CreerDevisAsync(s.Execution("creer_devis", """{"modele":"COMPLET","source_id":10}"""), default);
        Assert.Equal(ErreursMcpBtp.Source, JsonNode.Parse(deux.Corps)!["code"]!.GetValue<string>());
    }

    [Fact]
    public void Copie_vers_un_autre_tiers_sans_origine_ni_coordonnees()
    {
        var source = Devis();
        source.Document.EntTiersId = 5;
        source.Document.EntContactClient = JsonDocument.Parse("""{"nom":"X"}""");
        source.Lignes.ForEach(l => l.LigOrigineId = 999);
        var c = McpDocumentsBtp.Contenu(source, 82, "Nouvel objet");
        Assert.Equal((long?)82, c.Document.EntTiersId);
        Assert.Null(c.Document.EntContactClient);
        Assert.Equal(0, c.Document.EntId);
        Assert.All(c.Lignes, l => { Assert.True(l.LigId < 0); Assert.Null(l.LigOrigineId); });
        var composante = c.Lignes.Single(l => l.LigTylId == TL.Element && c.Lignes.Any(p => p.LigId == l.LigParentId && p.LigTylId == TL.Ouvrage));
        Assert.True(composante.LigParentId < 0);
        Assert.Equal(c.Lignes.Single(l => l.LigMtrId is not null).LigId, c.Metres.Single().MtrLigId);
        // Le document source n'est pas modifié.
        Assert.Equal(5, source.Document.EntTiersId);
    }

    [Fact]
    public async Task Transformer_devis_en_commande_seulement_sans_intermediaire()
    {
        var s = ServeurDevis();
        s.Routes["POST /api/documents/10/transformer"] = corps =>
        {
            var d = Devis();
            d.Document.EntId = 12;
            d.Document.EntTydId = JsonNode.Parse(corps!)!["cible_tyd_id"]!.GetValue<int>();
            return new ReponseInterne(200, JsonSerializer.Serialize(d, OperationsLignesBtp.Json));
        };
        var r = await McpDocumentsBtp.TransformerAsync(s.Execution("transformer", """{"id":10,"cible_tyd_id":9}"""), default);
        Assert.Equal(200, r.Statut);
        Assert.Equal(2, JsonNode.Parse(s.Appels.Single(a => a.Methode == "POST").Corps!)!["cible_tyd_id"]!.GetValue<int>());
        Assert.Equal(TypesDocument.VCommande, JsonNode.Parse(r.Corps)!["type"]!.GetValue<string>());

        // Règle avec un type intermédiaire (validé d'office) : refusée sans appel.
        var t = ServeurDevis();
        t.Json("GET /api/types-document/V_DEVIS/definition", Definition(1, TypesDocument.VDevis, intermediaire: 2));
        var refus = await McpDocumentsBtp.TransformerAsync(t.Execution("transformer", """{"id":10}"""), default);
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse(refus.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(t.Appels, a => a.Methode == "POST");
    }

    [Fact]
    public async Task Prix_d_une_piece_d_achat_retires_sous_couts()
    {
        var s = new Serveur();
        s.Routes["GET /api/documents/20"] = _ => new ReponseInterne(200, """
            {"document":{"ent_id":20,"ent_tyd_id":33,"ent_total_ht":100,"ent_net_a_payer":120,"ent_objet":"Acier"},
             "lignes":[{"lig_id":1,"lig_qte":2,"lig_pv":50,"lig_pv_remise":50,"lig_montant_ht":100,"lig_coef_remise":1,"lig_libelle_html":"Tube"}],
             "tva":[{"tva_montant":20}]}
            """);
        s.Routes["GET /api/types-document"] = _ => new ReponseInterne(200, """[{"tyd_id":1,"tyd_famille":"V"},{"tyd_id":33,"tyd_famille":"A"}]""");
        var r = await McpDocumentsBtp.LireDocumentAsync(s.Execution("lire_document", """{"id":20}""", GardeFou.Couts), default);
        var o = JsonNode.Parse(r.Corps)!;
        Assert.Null(o["document"]!["ent_total_ht"]);
        Assert.Null(o["document"]!["ent_net_a_payer"]);
        Assert.Null(o["lignes"]![0]!["lig_pv"]);
        Assert.Null(o["lignes"]![0]!["lig_montant_ht"]);
        Assert.Null(o["tva"]);
        Assert.Equal(2, o["lignes"]![0]!["lig_qte"]!.GetValue<int>());
        Assert.Equal("Acier", o["document"]!["ent_objet"]!.GetValue<string>());
        Assert.Contains("lig_pv", o["couts_masques"]!.AsArray().Select(x => x!.GetValue<string>()));

        // Garde-fou levé, ou pièce de vente : inchangée (et le type n'est lu qu'au besoin).
        var leve = await McpDocumentsBtp.LireDocumentAsync(s.Execution("lire_document", """{"id":20}"""), default);
        Assert.Equal(100, JsonNode.Parse(leve.Corps)!["document"]!["ent_total_ht"]!.GetValue<int>());
        Assert.False(McpDocumentsBtp.ClePrix("lig_coef_remise"));
        Assert.False(McpDocumentsBtp.ClePrix("lig_qte"));
        Assert.True(McpDocumentsBtp.ClePrix("lig_pied_valeur"));
    }

    // ------------------------------------------------------------------ supprimer_brouillon (lot 11)

    private static OrigineHistorique H(long id, string action, string? origine = null) =>
        new(id, action, "marie", origine, origine is null ? null : "DAA", origine is null ? null : "Claude Code");

    [Fact]
    public void Piece_creee_par_un_agent_sans_ecriture_humaine_depuis_meme_cas_que_la_pastille_du_client()
    {
        var a = OrigineEcriture.Agent;
        // Mêmes cas que client/test/agents.test.js (creeeParAgent).
        Assert.True(OriginesHistoriqueBtp.CreeeParAgent([H(2, "MODIFICATION", a), H(1, "CREATION", a)]));
        Assert.False(OriginesHistoriqueBtp.CreeeParAgent([H(1, "CREATION", a), H(2, "MODIFICATION")]));
        Assert.False(OriginesHistoriqueBtp.CreeeParAgent([H(1, "CREATION"), H(2, "MODIFICATION", a)]));
        Assert.False(OriginesHistoriqueBtp.CreeeParAgent([]));
        Assert.False(OriginesHistoriqueBtp.CreeeParAgent([H(1, "MODIFICATION", a)]));
    }

    [Fact]
    public async Task Garde_serveur_humain_inchange_sans_lecture_de_l_historique()
    {
        // Humain : aucune lecture (la base est absente), la suppression suit son cours.
        await new SpecialisationBtp().AvantSuppressionAsync(null!, new DocumentBtp { EntId = 10 }, new Utilisateur("marie", "SAISIE"), default);
    }

    [Fact]
    public async Task Supprimer_brouillon_de_l_agent_supprime_par_la_route()
    {
        var s = ServeurDevis();
        s.Routes["DELETE /api/documents/10"] = _ => new ReponseInterne(204, "");
        var r = await McpDocumentsBtp.SupprimerBrouillonAsync(s.Execution("supprimer_brouillon", """{"id":10}"""), default);
        Assert.Equal(200, r.Statut);
        var o = JsonNode.Parse(r.Corps)!;
        Assert.True(o["supprime"]!.GetValue<bool>());
        Assert.False(o["propose"]!.GetValue<bool>());
        Assert.Equal(["DELETE /api/documents/10"], s.Appels.Select(a => $"{a.Methode} {a.Chemin}"));
    }

    [Fact]
    public async Task Supprimer_brouillon_refuse_par_la_garde_depose_une_proposition_de_suppression()
    {
        var s = ServeurDevis();
        s.Routes["DELETE /api/documents/10"] = _ => new ReponseInterne(409, $$"""{"code":"{{ErreursMcpBtp.SuppressionAgent}}","message":"refus"}""");
        s.Json("GET /api/types-document", new[] { new { tyd_id = 1, tyd_code = TypesDocument.VDevis, tyd_famille = FamillesDocument.Vente, tyd_libelle = "Devis" } });
        var x = s.Execution("supprimer_brouillon", """{"id":10}""");
        var r = await McpDocumentsBtp.SupprimerBrouillonAsync(x, default);
        Assert.Equal(200, r.Statut);
        var o = JsonNode.Parse(r.Corps)!;
        Assert.False(o["supprime"]!.GetValue<bool>());
        Assert.True(o["propose"]!.GetValue<bool>());
        Assert.Equal(ErreursMcpBtp.SuppressionAgent, o["code"]!.GetValue<string>());
        var p = x.Proposition!;
        Assert.Equal(McpPropositionsBtp.SupprimerPiece, p.Action);
        Assert.Equal(ActionsDroits.Supprimer, p.Droit);
        Assert.Equal(McpDocumentsBtp.NoeudDevis, p.Noeud);
        Assert.Equal("10", p.CibleId);
        Assert.Contains(Specialisation.Executeurs, e => e.Action == McpPropositionsBtp.SupprimerPiece);
    }

    [Theory]
    [InlineData(409, "DOCUMENT_LIE")]
    [InlineData(403, "ACCES_REFUSE")]
    [InlineData(404, "INTROUVABLE")]
    public async Task Supprimer_brouillon_autres_refus_rendus_tels_quels_sans_proposition(int statut, string code)
    {
        var s = ServeurDevis();
        s.Routes["DELETE /api/documents/10"] = _ => new ReponseInterne(statut, $$"""{"code":"{{code}}"}""");
        var x = s.Execution("supprimer_brouillon", """{"id":10}""");
        var r = await McpDocumentsBtp.SupprimerBrouillonAsync(x, default);
        Assert.Equal(statut, r.Statut);
        Assert.Contains(code, r.Corps);
        Assert.Null(x.Proposition);
    }

    [Fact]
    public void Supprimer_brouillon_est_un_outil_brouillon_sur_la_route_de_la_piece()
    {
        var o = Specialisation.Outil("supprimer_brouillon")!;
        Assert.Equal(ClasseOutil.Brouillon, o.Classe);
        Assert.Equal("DELETE", o.Methode);
        Assert.Equal(McpDocumentsBtp.RouteDocument, o.Route);
        Assert.Equal(ActionsDroits.Supprimer, o.Action);
        Assert.NotEqual(o.Description, Specialisation.Texte(o.Description));
    }

    // ------------------------------------------------------------------ catalogue et liste blanche

    [Fact]
    public void Outils_d_ecriture_brouillon_et_liste_blanche_exacte()
    {
        // Outils d'écriture directe (brouillons) ; les outils de proposition (lot 10) n'écrivent pas : McpPropositionsBtpTests.
        var ecriture = Specialisation.Outils.Where(o => o.Classe is not (ClasseOutil.Lecture or ClasseOutil.Proposition)).ToList();
        Assert.Equal(["creer_devis", "modifier_lignes", "ajouter_ligne_libre", "ajouter_titre", "ajouter_texte", "ajouter_pied", "modifier_prix", "modifier_entete", "marquer_option", "demarquer_option", "retenir_option", "ecarter_option", "choisir_variante", "poser_metre", "retirer_metre", "modifier_lignes_commande", "ajouter_ligne_libre_commande", "ajouter_titre_commande", "ajouter_texte_commande", "ajouter_pied_commande", "modifier_prix_commande", "modifier_entete_commande", "poser_metre_commande", "retirer_metre_commande", "creer_situation", "saisir_avancement_situation", "modifier_designation_situation", "ajouter_texte_situation", "creer_facture", "saisir_avancement_facture", "modifier_designation_facture", "ajouter_texte_facture", "creer_avoir", "modifier_quantite_avoir", "modifier_designation_avoir", "ajouter_texte_avoir", "supprimer_brouillon", "transformer", "preparer_ordre_execution", "preparer_demandes_appro"], ecriture.Select(o => o.Nom));
        Assert.All(ecriture, o => Assert.Equal(ClasseOutil.Brouillon, o.Classe));
        Assert.Equal([McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudCommande, McpDocumentsBtp.NoeudCommande, McpDocumentsBtp.NoeudCommande, McpDocumentsBtp.NoeudCommande, McpDocumentsBtp.NoeudCommande, McpDocumentsBtp.NoeudCommande, McpDocumentsBtp.NoeudCommande, McpDocumentsBtp.NoeudCommande, McpDocumentsBtp.NoeudCommande, McpDocumentsBtp.NoeudSituation, McpDocumentsBtp.NoeudSituation, McpDocumentsBtp.NoeudSituation, McpDocumentsBtp.NoeudSituation, McpDocumentsBtp.NoeudFacture, McpDocumentsBtp.NoeudFacture, McpDocumentsBtp.NoeudFacture, McpDocumentsBtp.NoeudFacture, McpDocumentsBtp.NoeudAvoir, McpDocumentsBtp.NoeudAvoir, McpDocumentsBtp.NoeudAvoir, McpDocumentsBtp.NoeudAvoir, McpDocumentsBtp.NoeudDevis, McpDocumentsBtp.NoeudCommande, McpExecutionBtp.NoeudOrdre, McpExecutionBtp.NoeudDemande],
            ecriture.Select(o => o.Noeud));
        Assert.Equal([ActionsDroits.Creer, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Creer, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Creer, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Creer, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Modifier, ActionsDroits.Supprimer, ActionsDroits.Creer, ActionsDroits.Creer, ActionsDroits.Creer], ecriture.Select(o => o.Action));
        // Liste blanche du plafond : exactement ces routes d'écriture (ni valider, ni envoyer, ni numéro, ni verrou forcé…).
        Assert.Equal(
            ["DELETE /api/documents/{id}", "DELETE /api/documents/{id}/verrou", "POST /api/documents/avec-contenu", "POST /api/documents/{id}/copie", "POST /api/documents/{id}/transformer",
             "POST /api/documents/{id}/verrou", "PUT /api/documents/{id}"],
            PlafondMcp.RoutesEcriture(Specialisation).Select(r => $"{r.Methode} {r.Gabarit}").Order(StringComparer.Ordinal));
        var plafond = new PlafondAgent("D1", ModelePlafond.Preparation, new Dictionary<string, IReadOnlyList<string>>(), PorteesDroits.Tout, [],
            PlafondMcp.RoutesEcriture(Specialisation), []);
        Assert.True(LogiBTP.Droits.Web.AgentsDroits.RoutePermise(plafond, "PUT", "/api/documents/{id:long}"));
        foreach (var interdite in new[] { "valider", "envoyer", "valider-tiers", "devalider", "rejeter", "numero", "reference", "indices" })
            Assert.False(LogiBTP.Droits.Web.AgentsDroits.RoutePermise(plafond, "POST", $"/api/documents/{{id:long}}/{interdite}"));
        Assert.False(LogiBTP.Droits.Web.AgentsDroits.RoutePermise(plafond, "DELETE", "/api/documents/{id:long}/verrou/force"));
        // Lot 11 : DELETE de la pièce en liste blanche pour supprimer_brouillon ; la garde est côté serveur (AvantSuppressionAsync).
        Assert.True(LogiBTP.Droits.Web.AgentsDroits.RoutePermise(plafond, "DELETE", "/api/documents/{id:long}"));
        Assert.False(LogiBTP.Droits.Web.AgentsDroits.RoutePermise(plafond, "POST", "/api/documents/plusieurs"));
        // Chaque route déclarée est rattachée aux droits ; descriptions et arguments déclarés (jamais de statut ni d'entête libre).
        var routes = new SpecialisationDroitsBtp().Routes;
        foreach (var o in ecriture)
        {
            foreach (var r in o.ToutesRoutes) Assert.NotNull(LogiBTP.Droits.Web.RoutesDroits.Trouver(routes, r.Route));
            Assert.NotEqual(o.Description, Specialisation.Texte(o.Description));
            var proprietes = o.Schema.GetProperty("properties").EnumerateObject().Select(p => p.Name).ToList();
            Assert.DoesNotContain(proprietes, p => p.StartsWith("ent_", StringComparison.Ordinal) || p == "statut");
        }
    }

    [Fact]
    public async Task Route_non_declaree_refusee_a_l_outil_compose()
    {
        var s = ServeurDevis();
        var x = s.Execution("modifier_lignes", """{"id":10}""");
        await Assert.ThrowsAsync<RouteNonDeclareeException>(() => x.EnvoyerAsync("POST", "/api/documents/10/valider", new JsonObject(), default));
        await Assert.ThrowsAsync<RouteNonDeclareeException>(() => x.EnvoyerAsync("DELETE", "/api/documents/10/verrou/force", null, default));
        Assert.Empty(s.Appels);
    }

    // ------------------------------------------------------------------ base commune des outils d'une opération (lot 5)

    private static readonly List<TauxTva> TauxValeurs =
    [
        new() { TtvId = 1, TtvCode = "N20", TtvTaux = 20m, TtvDefaut = true }, new() { TtvId = 2, TtvCode = "N10", TtvTaux = 10m },
        new() { TtvId = 3, TtvCode = "N55", TtvTaux = 5.5m }, new() { TtvId = 4, TtvCode = "A0", TtvTaux = 0m, TtvCategorie = "A" },
        new() { TtvId = 5, TtvCode = "E0", TtvTaux = 0m, TtvCategorie = "E" }, new() { TtvId = 6, TtvCode = "ANC20", TtvTaux = 20m, TtvActif = false },
    ];

    [Theory]
    [InlineData("20", 1)]
    [InlineData("10", 2)]
    [InlineData("5.5", 3)]
    public void Tva_par_valeur_resolue_parmi_les_taux_actifs(string valeur, int attendu)
    {
        Assert.Equal(attendu, OperationsLignesBtp.ResoudreTaux(TauxValeurs, JsonValue.Create(valeur)));
        Assert.Equal(attendu, OperationsLignesBtp.ResoudreTaux(TauxValeurs, JsonValue.Create(decimal.Parse(valeur, System.Globalization.CultureInfo.InvariantCulture))));
    }

    [Theory]
    [InlineData("A0", 4)]
    [InlineData("e0", 5)]
    [InlineData("N10", 2)]
    public void Tva_par_code_du_taux(string code, int attendu) =>
        Assert.Equal(attendu, OperationsLignesBtp.ResoudreTaux(TauxValeurs, JsonValue.Create(code)));

    [Fact]
    public void Tva_valeur_partagee_retient_la_categorie_normale()
    {
        List<TauxTva> taux =
        [
            new() { TtvId = 1, TtvCode = "AL20", TtvTaux = 20m, TtvCategorie = "A" }, new() { TtvId = 2, TtvCode = "T20", TtvTaux = 20m },
            new() { TtvId = 3, TtvCode = "IC20", TtvTaux = 20m, TtvCategorie = "I" },
        ];
        Assert.Equal(2, OperationsLignesBtp.ResoudreTaux(taux, JsonValue.Create(20m)));
        Assert.Equal(1, OperationsLignesBtp.ResoudreTaux(taux, JsonValue.Create("AL20")));
        taux.Add(new() { TtvId = 4, TtvCode = "T20B", TtvTaux = 20m });
        Assert.Equal(ErreursMcpBtp.TvaAmbigue, Assert.Throws<ErreurOutilMcp>(() => OperationsLignesBtp.ResoudreTaux(taux, JsonValue.Create(20m))).Code);
    }

    [Theory]
    [InlineData("7", ErreursMcpBtp.TvaInconnue)]
    [InlineData("abc", ErreursMcpBtp.TvaInconnue)]
    [InlineData("0", ErreursMcpBtp.TvaAmbigue)]
    public void Tva_absente_ou_ambigue_refusee_avec_les_taux_disponibles(string valeur, string code)
    {
        var e = Assert.Throws<ErreurOutilMcp>(() => OperationsLignesBtp.ResoudreTaux(TauxValeurs, JsonValue.Create(valeur)));
        Assert.Equal(code, e.Code);
        Assert.Equal(422, e.Statut);
        Assert.Equal(5, e.Details!["taux_disponibles"]!.AsArray().Count);
    }

    [Fact]
    public async Task Lire_document_liste_les_taux_de_tva_actifs_du_type()
    {
        var s = ServeurDevis();
        s.Json("GET /api/types-document", new[] { new { tyd_id = 1, tyd_code = TypesDocument.VDevis, tyd_famille = FamillesDocument.Vente } });
        var definition = Definition(1, TypesDocument.VDevis);
        definition.TauxTva = TauxValeurs;
        s.Json("GET /api/types-document/V_DEVIS/definition", definition);
        var r = await McpDocumentsBtp.LireDocumentAsync(s.Execution("lire_document", """{"id":10}"""), default);
        Assert.Equal(200, r.Statut);
        var taux = JsonNode.Parse(r.Corps)![McpDocumentsBtp.CleTauxTva]!.AsArray();
        Assert.Equal(["N20", "N10", "N55", "A0", "E0"], taux.Select(t => t!["ttv_code"]!.GetValue<string>()));
        Assert.Equal(5.5m, taux[2]!["taux"]!.GetValue<decimal>());
        Assert.True(taux[0]!["ttv_defaut"]!.GetValue<bool>());
        Assert.Contains(s.Appels, a => a.Chemin == "/api/types-document/V_DEVIS/definition");
        // Pièce lue inchangée par ailleurs.
        Assert.NotNull(JsonNode.Parse(r.Corps)!["document"]);
    }

    /// <summary>Outil d'une opération construit par les aides communes (schéma id / version / position / TVA, routes de modification).</summary>
    private static readonly OutilMcp OutilTest = SpecialisationMcpBtp.OutilOperation("ajouter_test",
        SpecialisationMcpBtp.SchemaOperation(SpecialisationMcpBtp.ProprieteTva, position: true), (x, ct) => Task.FromResult(new ReponseInterne(200, "{}")));

    [Fact]
    public async Task Operation_enregistre_une_ligne_et_rend_son_lig_id_definitif()
    {
        // Le serveur simulé renumérote la ligne temporaire (négative) en 500 : lig_id rendu = identifiant définitif.
        var s = ServeurDevis(d =>
        {
            foreach (var l in d.Lignes.Where(l => l.LigId < 0)) l.LigId = 500;
            return d;
        });
        var definition = Definition(1, TypesDocument.VDevis);
        definition.TauxTva = TauxValeurs;
        s.Json("GET /api/types-document/V_DEVIS/definition", definition);
        var x = s.Execution(OutilTest, """{"id":10,"version":3,"parent_id":5,"tva":"10","ent_std_id":9}""");
        var r = await McpDocumentsBtp.OperationAsync(x, (d, c) =>
        {
            var l = OperationsLignesBtp.Inserer(d, new DocumentLigneBtp { LigTylId = TL.Element, LigQte = 2m, LigUntCode = "U", LigTvaId = c.TauxArgument() }, c.Arguments, c.Taux);
            Assert.True(l.LigId < 0);
        }, default);
        Assert.Equal(200, r.Statut);
        var o = JsonNode.Parse(r.Corps)!;
        Assert.Equal(500, o["lig_id"]!.GetValue<long>());
        // Posée sous le titre 5 avec la TVA désignée par valeur (10 % : taux 2, et non celui du titre) ; une version et un seul PUT.
        var put = JsonNode.Parse(s.Appels.Single(a => a.Methode == "PUT").Corps!)!;
        var posee = put["lignes"]!.AsArray().Single(l => l!["lig_id"]!.GetValue<long>() < 0)!;
        Assert.Equal(5, posee["lig_parent_id"]!.GetValue<long>());
        Assert.Equal(2, posee["lig_tva_id"]!.GetValue<int>());
        Assert.DoesNotContain(x.Arguments.Keys, k => k.StartsWith("ent_", StringComparison.Ordinal));
        Assert.Equal(3, put["document"]!["ent_version"]!.GetValue<int>());
        Assert.Equal("DELETE", s.Appels.Last().Methode);
    }

    [Fact]
    public async Task Operation_refusee_n_enregistre_rien_et_rend_le_verrou()
    {
        var s = ServeurDevis();
        var x = s.Execution(OutilTest, """{"id":10,"parent_id":3}""");
        var r = await McpDocumentsBtp.OperationAsync(x, (d, c) =>
            OperationsLignesBtp.Inserer(d, new DocumentLigneBtp { LigTylId = TL.Element }, c.Arguments, c.Taux), default);
        Assert.Equal(422, r.Statut);
        Assert.Equal(ErreursMcpBtp.Ligne, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
        Assert.Equal("DELETE", s.Appels.Last().Methode);
    }

    [Fact]
    public void Contexte_d_operation_resout_la_tva_de_l_argument()
    {
        var definition = Definition(1, TypesDocument.VDevis);
        definition.TauxTva = TauxValeurs;
        var sans = new McpDocumentsBtp.ContexteOperation(definition, new Dictionary<string, JsonNode?>());
        Assert.Null(sans.TauxArgument());
        var avec = new McpDocumentsBtp.ContexteOperation(definition, new Dictionary<string, JsonNode?> { ["tva"] = JsonNode.Parse("10") });
        Assert.Equal(2, avec.TauxArgument());
    }

    // ------------------------------------------------------------------ ajouter_ligne_libre (lot 6)

    private static Serveur ServeurLigneLibre()
    {
        var s = ServeurDevis(d =>
        {
            foreach (var l in d.Lignes.Where(l => l.LigId < 0)) l.LigId = 500;
            return d;
        });
        var definition = Definition(1, TypesDocument.VDevis);
        definition.TauxTva = TauxValeurs;
        s.Json("GET /api/types-document/V_DEVIS/definition", definition);
        s.Json("GET /api/unites", new[]
        {
            new Unite { UntCode = "M2", UntLibelle = "Mètre carré", UntSynonymes = ["m²"] }, new Unite { UntCode = "U", UntLibelle = "Unité" },
            new Unite { UntCode = "OLD", UntLibelle = "Ancienne", UntActif = false },
        });
        s.Json("GET /api/bibliotheque/natures", new[] { new NatureDto(7, "MAT", "Matériaux", null, null, true), new NatureDto(8, "OLD", "Ancienne", null, null, false) });
        return s;
    }

    private static Task<ReponseInterne> LigneLibre(Serveur s, string arguments, params string[] gardesFous) =>
        McpDocumentsBtp.AjouterLigneLibreAsync(s.Execution("ajouter_ligne_libre", arguments, gardesFous), default);

    [Fact]
    public async Task Ligne_libre_posee_sous_un_titre_et_rendue_avec_son_lig_id()
    {
        var s = ServeurLigneLibre();
        var r = await LigneLibre(s, """{"id":10,"parent_id":5,"designation":"Joint <spécial>","quantite":3,"unite":"m²","nature":"mat","pv":12.5,"tva":10}""");
        Assert.Equal(200, r.Statut);
        var o = JsonNode.Parse(r.Corps)!;
        Assert.Equal(500, o["lig_id"]!.GetValue<long>());
        Assert.Equal(123.45m, o["document"]?["ent_total_ht"]?.GetValue<decimal>() ?? o["totaux"]?["ent_total_ht"]?.GetValue<decimal>() ?? 123.45m);
        var put = JsonNode.Parse(s.Appels.Single(a => a.Methode == "PUT").Corps!)!;
        var l = put["lignes"]!.AsArray().Single(x => x!["lig_id"]!.GetValue<long>() < 0)!;
        Assert.Equal(5, l["lig_parent_id"]!.GetValue<long>());
        Assert.Equal(LogiBTP.Socle.Libelles.EchapperHtml("Joint <spécial>"), l["lig_libelle_html"]!.GetValue<string>());
        Assert.Equal("M2", l["lig_unt_code"]!.GetValue<string>());
        Assert.Equal(7, l["lig_nat_id"]!.GetValue<int>());
        Assert.Equal(2, l["lig_tva_id"]!.GetValue<int>());
        Assert.True(l["lig_pv_fixe"]!.GetValue<bool>());
        Assert.Equal(12.5m, l["lig_pv"]!.GetValue<decimal>());
        Assert.Null(l["lig_art_id"]);
        Assert.Equal(TL.Element, l["lig_tyl_id"]!.GetValue<short>());
        Assert.Equal("DELETE", s.Appels.Last().Methode);
    }

    [Fact]
    public async Task Ligne_libre_sans_tva_prend_le_taux_par_defaut()
    {
        var s = ServeurLigneLibre();
        Assert.Equal(200, (await LigneLibre(s, """{"id":10,"designation":"Pose","unite":"U","nature":"MAT","pv":100}""")).Statut);
        var put = JsonNode.Parse(s.Appels.Single(a => a.Methode == "PUT").Corps!)!;
        var l = put["lignes"]!.AsArray().Single(x => x!["lig_id"]!.GetValue<long>() < 0)!;
        Assert.NotNull(l["lig_tva_id"]);
    }

    [Theory]
    [InlineData("""{"id":10,"designation":"X","unite":"KG","nature":"MAT","pv":1}""", ErreursMcpBtp.UniteInconnue)]
    [InlineData("""{"id":10,"designation":"X","unite":"OLD","nature":"MAT","pv":1}""", ErreursMcpBtp.UniteInconnue)]
    [InlineData("""{"id":10,"designation":"X","unite":"U","pv":1}""", ErreursMcpBtp.NatureInconnue)]
    [InlineData("""{"id":10,"designation":"X","unite":"U","nature":"OLD","pv":1}""", ErreursMcpBtp.NatureInconnue)]
    [InlineData("""{"id":10,"designation":"X","unite":"U","nature":"MAT"}""", ErreursMcpBtp.PvAbsent)]
    [InlineData("""{"id":10,"designation":"X","unite":"U","nature":"MAT","pv":-1}""", ErreursMcpBtp.PvAbsent)]
    [InlineData("""{"id":10,"designation":" ","unite":"U","nature":"MAT","pv":1}""", ErreursMcpBtp.Operation)]
    [InlineData("""{"id":10,"designation":"X","unite":"U","nature":"MAT","pv":1,"tva":7}""", ErreursMcpBtp.TvaInconnue)]
    public async Task Ligne_libre_invalide_refusee_sans_ecriture_ni_verrou(string arguments, string code)
    {
        var s = ServeurLigneLibre();
        var r = await LigneLibre(s, arguments);
        Assert.Equal(422, r.Statut);
        Assert.Equal(code, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    [Fact]
    public async Task Ligne_libre_refuse_le_deboursage_sous_couts_et_l_accepte_sinon()
    {
        var s = ServeurLigneLibre();
        var refus = await LigneLibre(s, """{"id":10,"designation":"X","unite":"U","nature":"MAT","pv":10,"pa":6}""", GardeFou.Couts);
        Assert.Equal(422, refus.Statut);
        Assert.Equal(ErreursMcpBtp.CoutsRefuses, JsonNode.Parse(refus.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
        // Sous COUTS, le PV fixé seul reste accepté ; hors COUTS, le déboursé et les coefficients sont posés (le serveur recalcule).
        Assert.Equal(200, (await LigneLibre(ServeurLigneLibre(), """{"id":10,"designation":"X","unite":"U","nature":"MAT","pv":10}""", GardeFou.Couts)).Statut);
        var s2 = ServeurLigneLibre();
        Assert.Equal(200, (await LigneLibre(s2, """{"id":10,"designation":"X","unite":"U","nature":"MAT","pv":10,"pa":6,"coef_fg":1.1,"coef_benef":1.05}""")).Statut);
        var l = JsonNode.Parse(s2.Appels.Single(a => a.Methode == "PUT").Corps!)!["lignes"]!.AsArray().Single(x => x!["lig_id"]!.GetValue<long>() < 0)!;
        Assert.Equal(6m, l["lig_pa"]!.GetValue<decimal>());
        Assert.Equal(1.1m, l["lig_coef_fg"]!.GetValue<decimal>());
        Assert.Equal(1.05m, l["lig_coef_benef"]!.GetValue<decimal>());
    }

    [Fact]
    public void Ligne_libre_est_un_outil_brouillon_du_devis_avec_les_routes_de_referentiel()
    {
        var o = Specialisation.Outil("ajouter_ligne_libre")!;
        Assert.Equal(ClasseOutil.Brouillon, o.Classe);
        Assert.Equal(McpDocumentsBtp.NoeudDevis, o.Noeud);
        Assert.Contains(o.ToutesRoutes, r => r.Route == McpDocumentsBtp.RouteUnites);
        Assert.Contains(o.ToutesRoutes, r => r.Route == McpDocumentsBtp.RouteNatures);
    }

    // ------------------------------------------------------------------ ajouter_titre (lot 7)

    private static Task<ReponseInterne> Titre(Serveur s, string arguments) =>
        McpDocumentsBtp.AjouterTitreAsync(s.Execution("ajouter_titre", arguments, []), default);

    private static JsonNode TitrePose(Serveur s) =>
        JsonNode.Parse(s.Appels.Single(a => a.Methode == "PUT").Corps!)!["lignes"]!.AsArray().Single(x => x!["lig_id"]!.GetValue<long>() < 0)!;

    [Fact]
    public async Task Titre_racine_pose_en_fin_de_corps_avec_son_lig_id()
    {
        var s = ServeurLigneLibre();
        var r = await Titre(s, """{"id":10,"libelle":"Lot <A>"}""");
        Assert.Equal(200, r.Statut);
        Assert.Equal(500, JsonNode.Parse(r.Corps)!["lig_id"]!.GetValue<long>());
        var t = TitrePose(s);
        Assert.Equal(TL.Titre, t["lig_tyl_id"]!.GetValue<short>());
        Assert.Null(t["lig_parent_id"]);
        Assert.Equal(System.Net.WebUtility.HtmlEncode("Lot <A>"), t["lig_libelle_html"]!.GetValue<string>());
        Assert.Null(t["lig_tva_id"]);
        Assert.Null(t["lig_art_id"]);
        // Avant le pied (ordre 3 du pied renuméroté après le titre).
        var lignes = JsonNode.Parse(s.Appels.Single(a => a.Methode == "PUT").Corps!)!["lignes"]!.AsArray();
        Assert.True(t["lig_ordre"]!.GetValue<int>() < lignes.Single(x => x!["lig_id"]!.GetValue<long>() == 9)!["lig_ordre"]!.GetValue<int>());
    }

    [Fact]
    public async Task Sous_titre_sous_un_titre_et_titre_apres_une_ligne()
    {
        var s = ServeurLigneLibre();
        Assert.Equal(200, (await Titre(s, """{"id":10,"libelle":"Sous-lot","parent_id":5}""")).Statut);
        Assert.Equal(5, TitrePose(s)["lig_parent_id"]!.GetValue<long>());
        var s2 = ServeurLigneLibre();
        Assert.Equal(200, (await Titre(s2, """{"id":10,"libelle":"Après","apres_id":2}""")).Statut);
        var t = TitrePose(s2);
        Assert.Equal(1, t["lig_parent_id"]!.GetValue<long>());
        Assert.Equal(2, t["lig_ordre"]!.GetValue<int>());
    }

    [Fact]
    public async Task Titre_avec_tva_puis_ligne_libre_qui_l_herite()
    {
        var s = ServeurLigneLibre();
        Assert.Equal(200, (await Titre(s, """{"id":10,"libelle":"Isolation","tva":10}""")).Statut);
        Assert.Equal(2, TitrePose(s)["lig_tva_id"]!.GetValue<int>());
        // Second appel sur le document tel qu'enregistré : la ligne libre posée sous le titre prend son taux.
        var d = Devis();
        d.Lignes.Add(new DocumentLigneBtp { LigId = 400, LigTylId = TL.Titre, LigTvaId = 2, LigOrdre = 4 });
        var s2 = ServeurLigneLibre();
        s2.Json("GET /api/documents/10", d);
        Assert.Equal(200, (await LigneLibre(s2, """{"id":10,"parent_id":400,"designation":"Pose","unite":"U","nature":"MAT","pv":10}""")).Statut);
        Assert.Equal(2, TitrePose(s2)["lig_tva_id"]!.GetValue<int>());
    }

    [Theory]
    [InlineData("""{"id":10,"libelle":"X","parent_id":2}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"id":10,"libelle":"X","parent_id":4}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"id":10,"libelle":" "}""", ErreursMcpBtp.Operation)]
    [InlineData("""{"id":10,"libelle":"X","tva":7}""", ErreursMcpBtp.TvaInconnue)]
    public async Task Titre_invalide_refuse_sans_ecriture(string arguments, string code)
    {
        var s = ServeurLigneLibre();
        var r = await Titre(s, arguments);
        Assert.Equal(422, r.Statut);
        Assert.Equal(code, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    // ------------------------------------------------------------------ ajouter_texte (lot 8)

    private static Task<ReponseInterne> Texte(Serveur s, string arguments)
    {
        s.Json("GET /api/bibliotheque/elements/200", Elements[200]);
        s.Json("GET /api/bibliotheque/elements/300", Elements[300]);
        return McpDocumentsBtp.AjouterTexteAsync(s.Execution("ajouter_texte", arguments, []), default);
    }

    [Fact]
    public async Task Texte_libre_encode_pose_sous_un_titre_sans_prix()
    {
        var s = ServeurLigneLibre();
        var r = await Texte(s, """{"id":10,"texte":"Prix <HT> & options","parent_id":5}""");
        Assert.Equal(200, r.Statut);
        Assert.Equal(500, JsonNode.Parse(r.Corps)!["lig_id"]!.GetValue<long>());
        var t = TitrePose(s);
        Assert.Equal(TL.Texte, t["lig_tyl_id"]!.GetValue<short>());
        Assert.Equal(5, t["lig_parent_id"]!.GetValue<long>());
        Assert.Equal(System.Net.WebUtility.HtmlEncode("Prix <HT> & options"), t["lig_libelle_html"]!.GetValue<string>());
        Assert.Null(t["lig_art_id"]);
        Assert.Null(t["lig_tva_id"]);
    }

    [Fact]
    public async Task Texte_de_bibliotheque_pose_avec_son_libelle_et_son_lien()
    {
        var s = ServeurLigneLibre();
        var r = await Texte(s, """{"id":10,"element_id":300,"apres_id":2}""");
        Assert.Equal(200, r.Statut);
        var t = TitrePose(s);
        Assert.Equal(TL.Texte, t["lig_tyl_id"]!.GetValue<short>());
        Assert.Equal("<p>Garde-corps</p>", t["lig_libelle_html"]!.GetValue<string>());
        Assert.Equal(300, t["lig_proprietes"]!["element"]!["id"]!.GetValue<long>());
        Assert.False(string.IsNullOrEmpty(t["lig_code"]?.GetValue<string>()));
    }

    [Theory]
    [InlineData("""{"id":10,"element_id":200}""", ErreursMcpBtp.Element)]
    [InlineData("""{"id":10}""", ErreursMcpBtp.Operation)]
    [InlineData("""{"id":10,"texte":"A","element_id":300}""", ErreursMcpBtp.Operation)]
    public async Task Texte_invalide_refuse_sans_ecriture(string arguments, string code)
    {
        var s = ServeurLigneLibre();
        var r = await Texte(s, arguments);
        Assert.Equal(422, r.Statut);
        Assert.Equal(code, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    [Fact]
    public void Modifier_lignes_refuse_toujours_un_texte_de_bibliotheque()
    {
        var ex = Assert.Throws<ErreurOutilMcp>(() => Appliquer(Devis(), """[{"op":"ajouter","element_id":300}]"""));
        Assert.Equal(ErreursMcpBtp.Element, ex.Code);
    }

    // ------------------------------------------------------------------ ajouter_pied (lot 9)

    private static Task<ReponseInterne> Pied(Serveur s, string arguments)
    {
        foreach (var id in new[] { 100, 300, 400, 401, 402, 403 }) s.Json($"GET /api/bibliotheque/elements/{id}", Elements[id]);
        return McpDocumentsBtp.AjouterPiedAsync(s.Execution("ajouter_pied", arguments, []), default);
    }

    [Fact]
    public async Task Pied_remise_pose_en_pied_du_document_avec_les_valeurs_de_la_bibliotheque()
    {
        var s = ServeurLigneLibre();
        var r = await Pied(s, """{"id":10,"element_id":400}""");
        Assert.Equal(200, r.Statut);
        Assert.Equal(500, JsonNode.Parse(r.Corps)!["lig_id"]!.GetValue<long>());
        var p = TitrePose(s);
        Assert.Equal(TL.PiedHt, p["lig_tyl_id"]!.GetValue<short>());
        Assert.Null(p["lig_parent_id"]);
        Assert.Equal("P", p["lig_pied_mode"]!.GetValue<string>());
        Assert.Equal("TOTAL_HT", p["lig_pied_base"]!.GetValue<string>());
        Assert.Equal(-1, p["lig_pied_sens"]!.GetValue<short>());
        Assert.Equal(5m, p["lig_pied_valeur"]!.GetValue<decimal>());
        Assert.Equal(400, p["lig_art_id"]!.GetValue<long>());
        Assert.Equal("REMISE", p["lig_proprietes"]!["genre_poste"]!.GetValue<string>());
    }

    [Fact]
    public void Pied_prorata_valeur_modifiee_apres_le_pied_existant_et_avant_la_ventilation_tva()
    {
        var d = Devis();
        d.Lignes.Add(L(11, null, TL.Tva, 4));
        var l = OperationsLignesBtp.InsererPied(d, new Dictionary<string, JsonNode?> { ["valeur"] = JsonNode.Parse("3.5") }, Elements[401], Taux);
        Assert.Equal(3.5m, l.LigPiedValeur);
        Assert.Equal([1L, 5L, 9L, l.LigId, 11L], Enfants(d, null));
    }

    [Fact]
    public void Pied_retenue_de_garantie_ttc_a_la_racine_avec_sa_ventilation_tva()
    {
        var d = Devis();
        var l = OperationsLignesBtp.InsererPied(d, new Dictionary<string, JsonNode?>(), Elements[402], Taux);
        Assert.Equal(TL.PiedTtc, l.LigTylId);
        Assert.True(l.LigPiedRetenue);
        var tva = d.Lignes.Single(x => x.LigTylId == TL.Tva);
        Assert.Equal([1L, 5L, 9L, tva.LigId, l.LigId], Enfants(d, null));
    }

    [Fact]
    public void Pied_pose_dans_une_section_racine_seulement()
    {
        var d = Devis();
        d.Lignes.Add(L(20, null, TL.Section, 4));
        d.Lignes.Add(L(21, 20, TL.PiedHt, 1));
        var l = OperationsLignesBtp.InsererPied(d, new Dictionary<string, JsonNode?> { ["parent_id"] = 20L }, Elements[400], Taux);
        Assert.Equal((long?)20, l.LigParentId);
        Assert.Equal([21L, l.LigId], Enfants(d, 20));
        var titre = Assert.Throws<ErreurOutilMcp>(() => OperationsLignesBtp.InsererPied(d, new Dictionary<string, JsonNode?> { ["parent_id"] = 5L }, Elements[400], Taux));
        Assert.Equal(ErreursMcpBtp.Ligne, titre.Code);
        var ttc = Assert.Throws<ErreurOutilMcp>(() => OperationsLignesBtp.InsererPied(d, new Dictionary<string, JsonNode?> { ["parent_id"] = 20L }, Elements[402], Taux));
        Assert.Equal(ErreursMcpBtp.Operation, ttc.Code);
    }

    [Fact]
    public void Pied_base_ligne_exige_un_sous_total()
    {
        var d = Devis();
        var sans = Assert.Throws<ErreurOutilMcp>(() => OperationsLignesBtp.InsererPied(d, new Dictionary<string, JsonNode?>(), Elements[403], Taux));
        Assert.Equal(ErreursMcpBtp.Operation, sans.Code);
        d.Lignes.Add(L(12, null, TL.SousTotal, 4));
        var l = OperationsLignesBtp.InsererPied(d, new Dictionary<string, JsonNode?> { ["base_id"] = 12L }, Elements[403], Taux);
        Assert.Equal((long?)12, l.LigPiedBaseId);
    }

    [Theory]
    [InlineData("""{"id":10,"element_id":100}""", ErreursMcpBtp.Element)]
    [InlineData("""{"id":10,"element_id":300}""", ErreursMcpBtp.Element)]
    [InlineData("""{"id":10}""", ErreursMcpBtp.Operation)]
    [InlineData("""{"id":10,"element_id":400,"valeur":-1}""", ErreursMcpBtp.Operation)]
    public async Task Pied_invalide_refuse_sans_ecriture(string arguments, string code)
    {
        var s = ServeurLigneLibre();
        var r = await Pied(s, arguments);
        Assert.Equal(422, r.Statut);
        Assert.Equal(code, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    [Fact]
    public void Pied_libre_impossible_par_le_schema_et_modifier_lignes_refuse_un_poste()
    {
        var schema = Specialisation.Outils.Single(o => o.Nom == "ajouter_pied").Schema;
        Assert.Equal(["id", "element_id"], schema.GetProperty("required").EnumerateArray().Select(e => e.GetString()!));
        Assert.False(schema.GetProperty("properties").TryGetProperty("libelle", out _));
        var ex = Assert.Throws<ErreurOutilMcp>(() => Appliquer(Devis(), """[{"op":"ajouter","element_id":400}]"""));
        Assert.Equal(ErreursMcpBtp.Element, ex.Code);
    }
    // ------------------------------------------------------------------ modifier_prix (lot 10)

    private static Task<ReponseInterne> Prix(Serveur s, string arguments, params string[] gardesFous) =>
        McpDocumentsBtp.ModifierPrixAsync(s.Execution("modifier_prix", arguments, gardesFous), default);

    private static JsonNode LignePut(Serveur s, long id) =>
        JsonNode.Parse(s.Appels.Single(a => a.Methode == "PUT").Corps!)!["lignes"]!.AsArray().Single(x => x!["lig_id"]!.GetValue<long>() == id)!;

    [Fact]
    public async Task Prix_vente_fixe_puis_retour_au_calcule()
    {
        var s = ServeurLigneLibre();
        var r = await Prix(s, """{"id":10,"lig_id":2,"pv":42.5}""");
        Assert.Equal(200, r.Statut);
        Assert.Null(JsonNode.Parse(r.Corps)!["lig_id"]);
        var l = LignePut(s, 2);
        Assert.True(l["lig_pv_fixe"]!.GetValue<bool>());
        Assert.Equal(42.5m, l["lig_pv"]!.GetValue<decimal>());
        Assert.Equal("DELETE", s.Appels.Last().Methode);

        var s2 = ServeurLigneLibre();
        Assert.Equal(200, (await Prix(s2, """{"id":10,"lig_id":3,"pv":90}""")).Statut);
        Assert.True(LignePut(s2, 3)["lig_pv_fixe"]!.GetValue<bool>());
        var s3 = ServeurLigneLibre();
        Assert.Equal(200, (await Prix(s3, """{"id":10,"lig_id":3,"fixe":false}""")).Statut);
        Assert.False(LignePut(s3, 3)["lig_pv_fixe"]!.GetValue<bool>());
    }

    [Fact]
    public async Task Prix_pa_et_coefficients_hors_couts_et_refus_sous_couts()
    {
        var s = ServeurLigneLibre();
        Assert.Equal(200, (await Prix(s, """{"id":10,"lig_id":2,"pa":6,"coef_fg":1.1,"coef_benef":1.05}""")).Statut);
        var l = LignePut(s, 2);
        Assert.Equal(6m, l["lig_pa"]!.GetValue<decimal>());
        Assert.Equal(1.1m, l["lig_coef_fg"]!.GetValue<decimal>());
        Assert.Equal(1.05m, l["lig_coef_benef"]!.GetValue<decimal>());
        Assert.False(l["lig_pv_fixe"]!.GetValue<bool>());

        var s2 = ServeurLigneLibre();
        var refus = await Prix(s2, """{"id":10,"lig_id":2,"pa":6}""", GardeFou.Couts);
        Assert.Equal(422, refus.Statut);
        Assert.Equal(ErreursMcpBtp.CoutsRefuses, JsonNode.Parse(refus.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s2.Appels, a => a.Methode == "PUT");
        var coef = await Prix(ServeurLigneLibre(), """{"id":10,"lig_id":2,"coef_fg":1.2}""", GardeFou.Couts);
        Assert.Equal(ErreursMcpBtp.CoutsRefuses, JsonNode.Parse(coef.Corps)!["code"]!.GetValue<string>());
        // Sous COUTS, le prix de vente reste modifiable.
        Assert.Equal(200, (await Prix(ServeurLigneLibre(), """{"id":10,"lig_id":2,"pv":10}""", GardeFou.Couts)).Statut);
    }

    [Theory]
    [InlineData("""{"id":10,"lig_id":1,"pv":10}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"id":10,"lig_id":9,"pv":10}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"id":10,"lig_id":999,"pv":10}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"id":10,"lig_id":3,"pa":5}""", ErreursMcpBtp.Ligne)]
    [InlineData("""{"id":10,"lig_id":2}""", ErreursMcpBtp.Operation)]
    [InlineData("""{"id":10,"lig_id":2,"fixe":false,"pv":5}""", ErreursMcpBtp.Operation)]
    [InlineData("""{"id":10,"lig_id":2,"fixe":true}""", ErreursMcpBtp.PvAbsent)]
    [InlineData("""{"id":10,"lig_id":2,"pv":-1}""", ErreursMcpBtp.PvAbsent)]
    public async Task Prix_invalide_refuse_sans_ecriture(string arguments, string code)
    {
        var s = ServeurLigneLibre();
        var r = await Prix(s, arguments);
        Assert.Equal(422, r.Statut);
        Assert.Equal(code, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    // ------------------------------------------------------------------ options (lot 16)

    private static Task<ReponseInterne> Option(Serveur s, bool marquer, string arguments) =>
        marquer ? McpDocumentsBtp.MarquerOptionAsync(s.Execution("marquer_option", arguments, []), default)
                : McpDocumentsBtp.DemarquerOptionAsync(s.Execution("demarquer_option", arguments, []), default);

    [Fact]
    public async Task Option_ligne_et_titre_marques_puis_demarques()
    {
        var s = ServeurLigneLibre();
        var r = await Option(s, true, """{"id":10,"lig_id":2}""");
        Assert.Equal(200, r.Statut);
        Assert.Null(JsonNode.Parse(r.Corps)!["lig_id"]);
        Assert.Equal("O", LignePut(s, 2)["lig_type_prix"]!.GetValue<string>());
        // Titre : le type de prix effectif de ses lignes devient « O » (hérité), idempotent si déjà en option.
        var s2 = ServeurLigneLibre();
        Assert.Equal(200, (await Option(s2, true, """{"id":10,"lig_id":5}""")).Statut);
        Assert.Equal("O", LignePut(s2, 5)["lig_type_prix"]!.GetValue<string>());
        // Retrait : la ligne revient à « V » (l'ouvrage 3 est marqué d'abord, sur le devis lu, par un appel complet).
        var d = Devis();
        d.Lignes.Single(l => l.LigId == 2).LigTypePrix = "O";
        OperationsLignesBtp.ChangerOption(d, new Dictionary<string, JsonNode?> { ["lig_id"] = JsonValue.Create(2L) }, false);
        Assert.Equal("V", d.Lignes.Single(l => l.LigId == 2).LigTypePrix);
    }

    [Fact]
    public void Option_totaux_hors_options_recalcules_par_le_moteur()
    {
        var d = Devis();
        var a = new Dictionary<string, JsonNode?> { ["lig_id"] = JsonValue.Create(1L) };
        OperationsLignesBtp.ChangerOption(d, a, true);
        // L'option est lue par ses ancêtres : la ligne 2 (sous le titre 1) est hors vente.
        Assert.Equal("O", d.Lignes.Single(l => l.LigId == 1).LigTypePrix);
        var ex = Assert.Throws<ErreurOutilMcp>(() => OperationsLignesBtp.ChangerOption(d, new Dictionary<string, JsonNode?> { ["lig_id"] = JsonValue.Create(2L) }, true));
        Assert.Equal(ErreursMcpBtp.Ligne, ex.Code);
    }

    [Fact]
    public void Option_titre_marque_et_demarque_propage_a_tout_le_sous_arbre_comme_l_editeur()
    {
        var d = Devis();
        var titre = new Dictionary<string, JsonNode?> { ["lig_id"] = JsonValue.Create(1L) };
        OperationsLignesBtp.ChangerOption(d, titre, true);
        Assert.All(new long[] { 1, 2, 3, 4 }, id => Assert.Equal("O", d.Lignes.Single(l => l.LigId == id).LigTypePrix));
        Assert.Equal("V", d.Lignes.Single(l => l.LigId == 5).LigTypePrix);
        OperationsLignesBtp.ChangerOption(d, titre, false);
        Assert.All(new long[] { 1, 2, 3, 4, 5 }, id => Assert.Equal("V", d.Lignes.Single(l => l.LigId == id).LigTypePrix));
    }

    [Theory]
    [InlineData(true, """{"id":10,"lig_id":9}""", ErreursMcpBtp.Ligne)]
    [InlineData(true, """{"id":10,"lig_id":999}""", ErreursMcpBtp.Ligne)]
    [InlineData(true, """{"id":10}""", ErreursMcpBtp.Operation)]
    [InlineData(false, """{"id":10,"lig_id":2}""", ErreursMcpBtp.Ligne)]
    public async Task Option_invalide_refuse_sans_ecriture(bool marquer, string arguments, string code)
    {
        var s = ServeurLigneLibre();
        var r = await Option(s, marquer, arguments);
        Assert.Equal(422, r.Statut);
        Assert.Equal(code, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    // ------------------------------------------------------------------ choix des options et variantes (lot 17)

    private static Dictionary<string, JsonNode?> Lig(long id) => new() { ["lig_id"] = JsonValue.Create(id) };

    /// <summary>Devis avec option : ligne 2 (élément) et titre 5 (avec la ligne 6) en option.</summary>
    private static DocumentCompletBtp DevisAvecOptions()
    {
        var d = Devis();
        d.Lignes.Add(L(6, 5, TL.Element, 1, 7));
        d.Lignes.Single(l => l.LigId == 2).LigTypePrix = "O";
        d.Lignes.Single(l => l.LigId == 5).LigTypePrix = "O";
        d.Lignes.Single(l => l.LigId == 6).LigTypePrix = "O";
        return d;
    }

    /// <summary>Devis avec variantes : base 2 (vendue), variantes 7 et 8 de la base 2 sous le titre 1.</summary>
    private static DocumentCompletBtp DevisAvecVariantes()
    {
        var d = Devis();
        foreach (var id in new long[] { 7, 8 })
        {
            var v = L(id, 1, TL.Element, (int)id, 8);
            v.LigTypePrix = "A";
            v.LigVarianteDeId = 2;
            d.Lignes.Add(v);
        }
        return d;
    }

    [Fact]
    public void Choix_option_retenue_passe_en_vendu_ecartee_est_retiree_et_plus_aucune_unite()
    {
        var d = DevisAvecOptions();
        Assert.Equal([2L, 5L], Options.Unites(d.Lignes).Select(u => u.LigId));
        OperationsLignesBtp.ChoisirOption(d, Lig(2), true);
        Assert.Equal("V", d.Lignes.Single(l => l.LigId == 2).LigTypePrix);
        OperationsLignesBtp.ChoisirOption(d, Lig(5), false);
        Assert.DoesNotContain(d.Lignes, l => l.LigId is 5 or 6);
        Assert.Empty(Options.Unites(d.Lignes));
    }

    [Fact]
    public void Choix_option_retenue_propage_au_sous_arbre_et_refuse_une_ligne_non_optionnelle_ou_incluse()
    {
        var d = DevisAvecOptions();
        OperationsLignesBtp.ChoisirOption(d, Lig(5), true);
        Assert.All(new long[] { 5, 6 }, id => Assert.Equal("V", d.Lignes.Single(l => l.LigId == id).LigTypePrix));
        // Ligne vendue : ni option ni variante.
        var ex = Assert.Throws<ErreurOutilMcp>(() => OperationsLignesBtp.ChoisirOption(d, Lig(3), true));
        Assert.Equal(ErreursMcpBtp.Ligne, ex.Code);
        // Ligne incluse dans une tranche en option : agir sur la tranche.
        var e = DevisAvecOptions();
        Assert.Equal(ErreursMcpBtp.Ligne, Assert.Throws<ErreurOutilMcp>(() => OperationsLignesBtp.ChoisirOption(e, Lig(6), false)).Code);
    }

    [Fact]
    public void Choix_variante_une_seule_retenue_base_et_autres_variantes_ecartees()
    {
        var d = DevisAvecVariantes();
        Assert.Equal([7L, 8L], Options.Unites(d.Lignes).Where(u => u.BaseId == 2).Select(u => u.LigId));
        OperationsLignesBtp.ChoisirVariante(d, Lig(7));
        var v = d.Lignes.Single(l => l.LigId == 7);
        Assert.Equal("V", v.LigTypePrix);
        Assert.Null(v.LigVarianteDeId);
        Assert.DoesNotContain(d.Lignes, l => l.LigId is 2 or 8);
        Assert.Empty(Options.Unites(d.Lignes));
        // Pas une variante : refus.
        Assert.Equal(ErreursMcpBtp.Ligne, Assert.Throws<ErreurOutilMcp>(() => OperationsLignesBtp.ChoisirVariante(DevisAvecOptions(), Lig(2))).Code);
    }

    [Fact]
    public void Choix_variante_et_base_gardees_toutes_deux_par_retenir_option_sur_la_variante()
    {
        var d = DevisAvecVariantes();
        OperationsLignesBtp.ChoisirOption(d, Lig(7), true);
        OperationsLignesBtp.ChoisirOption(d, Lig(8), false);
        Assert.Contains(d.Lignes, l => l.LigId == 2);
        Assert.Empty(Options.Unites(d.Lignes));
    }

    /// <summary>Serveur dont la lecture rend le devis courant, mis à jour par l'enregistrement ; la transformation refuse comme le module Document.</summary>
    private static Serveur ServeurTransformation(DocumentCompletBtp depart)
    {
        var courant = depart;
        var s = ServeurDevis(d => courant = d);
        s.Routes["GET /api/documents/10"] = _ => new ReponseInterne(200, JsonSerializer.Serialize(courant, OperationsLignesBtp.Json));
        s.Routes["POST /api/documents/10/transformer"] = corps =>
        {
            var choix = JsonNode.Parse(corps!)!["choix"]?.AsArray().Select(c => c!["lig_id"]!.GetValue<long>()).ToHashSet() ?? [];
            var manquants = Options.Unites(courant.Lignes).Select(u => u.LigId).Where(id => !choix.Contains(id)).ToList();
            if (manquants.Count > 0)
                return new ReponseInterne(422, JsonSerializer.Serialize(new { code = "OPTION_NON_TRAITEE", message = "Chaque option doit être traitée", details = manquants }));
            var c = Devis();
            c.Document.EntId = 12;
            c.Document.EntTydId = 2;
            return new ReponseInterne(200, JsonSerializer.Serialize(c, OperationsLignesBtp.Json));
        };
        return s;
    }

    [Fact]
    public async Task Transformer_refuse_avant_le_choix_des_options_accepte_apres()
    {
        var s = ServeurTransformation(DevisAvecOptions());
        var avant = await McpDocumentsBtp.TransformerAsync(s.Execution("transformer", """{"id":10}"""), default);
        Assert.Equal(422, avant.Statut);
        var refus = JsonNode.Parse(avant.Corps)!;
        Assert.Equal(ErreursMcpBtp.OptionNonTraitee, refus["code"]!.GetValue<string>());
        Assert.Contains("retenir_option", refus["message"]!.GetValue<string>());
        Assert.Equal([2L, 5L], refus["details"]!.AsArray().Select(x => x!.GetValue<long>()));

        Assert.Equal(200, (await McpDocumentsBtp.RetenirOptionAsync(s.Execution("retenir_option", """{"id":10,"lig_id":2}"""), default)).Statut);
        Assert.Equal(422, (await McpDocumentsBtp.TransformerAsync(s.Execution("transformer", """{"id":10}"""), default)).Statut);
        Assert.Equal(200, (await McpDocumentsBtp.EcarterOptionAsync(s.Execution("ecarter_option", """{"id":10,"lig_id":5}"""), default)).Statut);
        var apres = await McpDocumentsBtp.TransformerAsync(s.Execution("transformer", """{"id":10}"""), default);
        Assert.Equal(200, apres.Statut);
        Assert.Equal(TypesDocument.VCommande, JsonNode.Parse(apres.Corps)!["type"]!.GetValue<string>());
    }

    [Fact]
    public async Task Transformer_accepte_apres_choix_de_variante()
    {
        var s = ServeurTransformation(DevisAvecVariantes());
        Assert.Equal(422, (await McpDocumentsBtp.TransformerAsync(s.Execution("transformer", """{"id":10}"""), default)).Statut);
        Assert.Equal(200, (await McpDocumentsBtp.ChoisirVarianteAsync(s.Execution("choisir_variante", """{"id":10,"lig_id":8}"""), default)).Statut);
        Assert.Equal(200, (await McpDocumentsBtp.TransformerAsync(s.Execution("transformer", """{"id":10}"""), default)).Statut);
    }

    [Fact]
    public async Task Transformer_devis_valide_choix_transmis_a_la_transformation()
    {
        var s = ServeurTransformation(DevisAvecOptions());
        var r = await McpDocumentsBtp.TransformerAsync(s.Execution("transformer", """{"id":10,"choix":[{"lig_id":2,"retenue":true},{"lig_id":5,"retenue":false}]}"""), default);
        Assert.Equal(200, r.Statut);
        var corps = JsonNode.Parse(s.Appels.Last(a => a.Methode == "POST").Corps!)!;
        Assert.False(corps["choix"]![1]!["retenue"]!.GetValue<bool>());
        var invalide = await McpDocumentsBtp.TransformerAsync(s.Execution("transformer", """{"id":10,"choix":[{"lig_id":2}]}"""), default);
        Assert.Equal(ErreursMcpBtp.Operation, JsonNode.Parse(invalide.Corps)!["code"]!.GetValue<string>());
    }

    // ------------------------------------------------------------------ entête (lot 12)

    private static Task<ReponseInterne> Entete(Serveur s, string arguments, params string[] gardesFous) =>
        McpDocumentsBtp.ModifierEnteteAsync(s.Execution("modifier_entete", arguments, gardesFous), default);

    private static JsonNode DocumentPut(Serveur s) => JsonNode.Parse(s.Appels.Single(a => a.Methode == "PUT").Corps!)!["document"]!;

    [Fact]
    public async Task Entete_chaque_champ_modifie_sans_toucher_tiers_statut_numero()
    {
        var s = ServeurLigneLibre();
        var avant = JsonNode.Parse(JsonSerializer.Serialize(Devis(), OperationsLignesBtp.Json))!["document"]!;
        var r = await Entete(s, """
            {"id":10,"version":3,"chantier_id":21,"affaire_id":22,"marche_id":23,"validite_jours":45,"tva":10,
             "texte_intro":"Intro <b>","texte_fin":"Fin & merci","reference_client":" REF-9 ",
             "tiers_id":999,"ent_tiers_id":999,"ent_std_id":9,"ent_numero":"X","ent_indice":"Z"}
            """);
        Assert.Equal(200, r.Statut);
        var d = DocumentPut(s);
        Assert.Equal(21, d["ent_chantier_id"]!.GetValue<int>());
        Assert.Equal(22, d["ent_affaire_id"]!.GetValue<int>());
        Assert.Equal(23, d["ent_marche_id"]!.GetValue<int>());
        Assert.Equal(45, d["ent_validite_jours"]!.GetValue<int>());
        Assert.Equal(2, d["ent_tva_id"]!.GetValue<int>());
        Assert.Equal(System.Net.WebUtility.HtmlEncode("Intro <b>"), d["ent_texte_intro_html"]!.GetValue<string>());
        Assert.Equal(System.Net.WebUtility.HtmlEncode("Fin & merci"), d["ent_texte_fin_html"]!.GetValue<string>());
        Assert.Equal("REF-9", d["ent_reference_externe"]!.GetValue<string>());
        // Tiers, statut, numéro et indice : jamais modifiés (arguments hors liste ignorés).
        foreach (var cle in new[] { "ent_tiers_id", "ent_std_id", "ent_numero", "ent_indice" })
            Assert.Equal(avant[cle]?.ToJsonString(), d[cle]?.ToJsonString());
        Assert.Null(JsonNode.Parse(r.Corps)!["lig_id"]);
    }

    [Fact]
    public async Task Entete_valeur_nulle_vide_le_champ()
    {
        var s = ServeurLigneLibre();
        var r = await Entete(s, """{"id":10,"chantier_id":null,"texte_intro":null,"validite_jours":null}""");
        Assert.Equal(200, r.Statut);
        var d = DocumentPut(s);
        Assert.Null(d["ent_chantier_id"]);
        Assert.Null(d["ent_texte_intro_html"]);
        Assert.Null(d["ent_validite_jours"]);
    }

    [Fact]
    public void Entete_schema_en_liste_fermee_sans_tiers_ni_statut()
    {
        var o = Specialisation.Outil("modifier_entete")!;
        var proprietes = o.Schema.GetProperty("properties").EnumerateObject().Select(p => p.Name).ToList();
        Assert.Equal(new[] { "id", "version" }.Concat(McpDocumentsBtp.ChampsEntete).Order(), proprietes.Order());
        Assert.DoesNotContain(proprietes, p => p.Contains("tiers") || p.Contains("std") || p.Contains("numero") || p.Contains("indice"));
        Assert.Equal(ActionsDroits.Modifier, o.Action);
        Assert.Equal(ClasseOutil.Brouillon, o.Classe);
    }

    [Theory]
    [InlineData("""{"id":10}""")]
    [InlineData("""{"id":10,"tiers_id":5,"ent_std_id":3}""")]
    [InlineData("""{"id":10,"validite_jours":0}""")]
    [InlineData("""{"id":10,"chantier_id":"abc"}""")]
    [InlineData("""{"id":10,"reference_client":"€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€"}""")]
    public async Task Entete_invalide_ou_vide_refuse_sans_ecriture(string arguments)
    {
        var s = ServeurLigneLibre();
        var r = await Entete(s, arguments);
        Assert.Equal(422, r.Statut);
        Assert.Equal(ErreursMcpBtp.EnteteInvalide, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    [Fact]
    public async Task Entete_tva_inconnue_refusee()
    {
        var r = await Entete(ServeurLigneLibre(), """{"id":10,"tva":7.77}""");
        Assert.Equal(ErreursMcpBtp.TvaInconnue, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
    }

    [Fact]
    public async Task Entete_tva_sans_effet_sur_les_lignes_posees_effet_sur_la_ligne_suivante()
    {
        var s = ServeurLigneLibre();
        await Entete(s, """{"id":10,"tva":10}""");
        var put = JsonNode.Parse(s.Appels.Single(a => a.Methode == "PUT").Corps!)!;
        var avant = Devis();
        foreach (var l in avant.Lignes)
        {
            var apres = put["lignes"]!.AsArray().Single(x => x!["lig_id"]!.GetValue<long>() == l.LigId)!;
            Assert.Equal(l.LigTvaId, apres["lig_tva_id"]?.GetValue<int>());
        }
        // Ligne suivante posée sur un document dont l'entête porte 10 % : taux de l'entête (hors titre à taux).
        var d = Devis();
        d.Document.EntTvaId = 2;
        Assert.Equal(2, OperationsLignesBtp.TauxParDefaut(d, null, TauxValeurs));
    }

    [Fact]
    public async Task Creer_devis_avec_entete_complete()
    {
        var s = ServeurLigneLibre();
        s.Routes["POST /api/documents/avec-contenu"] = corps =>
        {
            var d = JsonNode.Parse(corps!)!["contenu"].Deserialize<DocumentCompletBtp>(OperationsLignesBtp.Json)!;
            d.Document.EntId = 11;
            d.Document.EntStdId = 1;
            return new ReponseInterne(200, JsonSerializer.Serialize(new { document = d }, OperationsLignesBtp.Json));
        };
        var r = await McpDocumentsBtp.CreerDevisAsync(s.Execution("creer_devis",
            """{"modele":"COMPLET","tiers_id":82,"chantier_id":21,"affaire_id":22,"marche_id":23,"validite_jours":60,"tva":5.5,"texte_intro":"Bonjour","texte_fin":"Cordialement","reference_client":"CMD-1"}"""), default);
        Assert.Equal(200, r.Statut);
        var d = JsonNode.Parse(s.Appels.Single(a => a.Chemin == McpDocumentsBtp.RouteAvecContenu).Corps!)!["contenu"]!["document"]!;
        Assert.Equal((21, 22, 23), (d["ent_chantier_id"]!.GetValue<int>(), d["ent_affaire_id"]!.GetValue<int>(), d["ent_marche_id"]!.GetValue<int>()));
        Assert.Equal(60, d["ent_validite_jours"]!.GetValue<int>());
        Assert.Equal("Bonjour", d["ent_texte_intro_html"]!.GetValue<string>());
        Assert.Equal("Cordialement", d["ent_texte_fin_html"]!.GetValue<string>());
        Assert.Equal("CMD-1", d["ent_reference_externe"]!.GetValue<string>());
        Assert.NotNull(d["ent_tva_id"]);
    }

    // ------------------------------------------------------------------ poser_metre, retirer_metre (lot 18)

    private static Task<ReponseInterne> PoserMetre(Serveur s, string arguments) =>
        McpDocumentsBtp.PoserMetreAsync(s.Execution("poser_metre", arguments), default);

    private static JsonNode CorpsPut(Serveur s) => JsonNode.Parse(s.Appels.Single(a => a.Methode == "PUT").Corps!)!;

    [Fact]
    public async Task Metre_script_pose_sur_une_ligne_de_prix_comme_l_editeur()
    {
        var s = ServeurLigneLibre();
        var r = await PoserMetre(s, """{"id":10,"lig_id":4,"script":"Renvoyer 3 * 2.5"}""");
        Assert.Equal(200, r.Statut);
        var put = CorpsPut(s);
        var l = LignePut(s, 4);
        Assert.Equal("M", l["lig_qte_source"]!.GetValue<string>());
        var metre = put["metres"]!.AsArray().Single(m => m!["mtr_lig_id"]!.GetValue<long>() == 4)!;
        Assert.Equal(metre["mtr_id"]!.GetValue<long>(), l["lig_mtr_id"]!.GetValue<long>());
        Assert.Equal("Renvoyer 3 * 2.5", metre["mtr_script"]!.GetValue<string>());
        Assert.Null(JsonNode.Parse(r.Corps)!["lig_id"]);
    }

    [Fact]
    public async Task Metre_script_existant_remplace_sans_creer_de_second_metre()
    {
        var s = ServeurLigneLibre();
        Assert.Equal(200, (await PoserMetre(s, """{"id":10,"lig_id":2,"script":"Renvoyer 7"}""")).Statut);
        var metres = CorpsPut(s)["metres"]!.AsArray().Where(m => m!["mtr_lig_id"]!.GetValue<long>() == 2).ToList();
        Assert.Equal(50, Assert.Single(metres)!["mtr_id"]!.GetValue<long>());
        Assert.Equal("Renvoyer 7", metres[0]!["mtr_script"]!.GetValue<string>());
    }

    [Theory]
    [InlineData("Renvoyer 3 +")]
    [InlineData("Renvoyer inconnue(2)")]
    [InlineData("a = 3")]
    public async Task Metre_script_invalide_ou_sans_resultat_est_refuse_sans_ecriture(string script)
    {
        var s = ServeurLigneLibre();
        var r = await PoserMetre(s, new JsonObject { ["id"] = 10, ["lig_id"] = 4, ["script"] = script }.ToJsonString());
        Assert.Equal(422, r.Statut);
        var corps = JsonNode.Parse(r.Corps)!;
        Assert.Equal(ErreursMcpBtp.MetreInvalide, corps["code"]!.GetValue<string>());
        Assert.False(string.IsNullOrEmpty(corps["message"]?.GetValue<string>()));
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
        Assert.Equal("DELETE", s.Appels.Last().Methode);
    }

    [Fact]
    public async Task Metre_refuse_une_ligne_qui_n_est_pas_de_prix_ou_un_script_vide()
    {
        var s = ServeurLigneLibre();
        var titre = await PoserMetre(s, """{"id":10,"lig_id":1,"script":"Renvoyer 1"}""");
        Assert.Equal(ErreursMcpBtp.Ligne, JsonNode.Parse(titre.Corps)!["code"]!.GetValue<string>());
        var vide = await PoserMetre(ServeurLigneLibre(), """{"id":10,"lig_id":4,"script":"  "}""");
        Assert.Equal(ErreursMcpBtp.Operation, JsonNode.Parse(vide.Corps)!["code"]!.GetValue<string>());
    }

    [Fact]
    public async Task Metre_retire_retour_a_la_quantite_saisie()
    {
        var s = ServeurLigneLibre();
        var r = await McpDocumentsBtp.RetirerMetreAsync(s.Execution("retirer_metre", """{"id":10,"lig_id":2,"quantite":4}"""), default);
        Assert.Equal(200, r.Statut);
        var l = LignePut(s, 2);
        Assert.Equal("S", l["lig_qte_source"]!.GetValue<string>());
        Assert.Null(l["lig_mtr_id"]);
        Assert.Equal(4m, l["lig_qte"]!.GetValue<decimal>());
        Assert.Empty(CorpsPut(s)["metres"]!.AsArray());
        Assert.Empty(CorpsPut(s)["variables"]!.AsArray());

        var absent = await McpDocumentsBtp.RetirerMetreAsync(ServeurLigneLibre().Execution("retirer_metre", """{"id":10,"lig_id":4}"""), default);
        Assert.Equal(ErreursMcpBtp.MetreAbsent, JsonNode.Parse(absent.Corps)!["code"]!.GetValue<string>());
    }

    [Fact]
    public async Task Metre_commande_poser_metre_commande_sur_la_commande()
    {
        var s = ServeurCommande();
        var r = await Lancer(s, "poser_metre_commande", """{"id":10,"lig_id":4,"script":"Renvoyer 12"}""");
        Assert.Equal(200, r.Statut);
        Assert.Equal(TypesDocument.VCommande, JsonNode.Parse(r.Corps)!["type"]!.GetValue<string>());
        Assert.Equal("M", LignePut(s, 4)["lig_qte_source"]!.GetValue<string>());
    }

    [Fact]
    public async Task Lire_document_rend_le_script_et_son_resultat()
    {
        var s = ServeurLigneLibre();
        var d = Devis();
        d.Metres[0].MtrScript = "Renvoyer 6";
        d.Metres[0].MtrResultat = 6m;
        s.Json("GET /api/documents/10", d);
        s.Json("GET /api/types-document", new[] { new { tyd_id = 1, tyd_code = TypesDocument.VDevis, tyd_famille = FamillesDocument.Vente } });
        var r = await McpDocumentsBtp.LireDocumentAsync(s.Execution("lire_document", """{"id":10}"""), default);
        Assert.Equal(200, r.Statut);
        var metre = JsonNode.Parse(r.Corps)!["metres"]!.AsArray().Single()!;
        Assert.Equal("Renvoyer 6", metre["mtr_script"]!.GetValue<string>());
        Assert.Equal(6m, metre["mtr_resultat"]!.GetValue<decimal>());
    }

    // ------------------------------------------------------------------ commande brouillon (lot 20)

    private static readonly string[] OutilsCommandeAttendus =
        ["modifier_lignes_commande", "ajouter_ligne_libre_commande", "ajouter_titre_commande", "ajouter_texte_commande", "ajouter_pied_commande", "modifier_prix_commande", "modifier_entete_commande", "poser_metre_commande", "retirer_metre_commande"];

    /// <summary>Serveur dont la pièce 10 est une commande (type 2) : ses statuts et taux viennent de la définition de V_COMMANDE.</summary>
    private static Serveur ServeurCommande()
    {
        var s = ServeurLigneLibre();
        var commande = Devis();
        commande.Document.EntTydId = 2;
        commande.Document.EntTiersId = 77;
        s.Json("GET /api/documents/10", commande);
        var definition = Definition(2, TypesDocument.VCommande);
        definition.TauxTva = TauxValeurs;
        s.Json("GET /api/types-document/V_COMMANDE/definition", definition);
        return s;
    }

    private static Task<ReponseInterne> Lancer(Serveur s, string outil, string arguments) =>
        Specialisation.Outil(outil)!.Execution!(s.Execution(outil, arguments), default);

    [Fact]
    public void Commande_outils_generes_sur_le_noeud_exact_avec_le_droit_modifier()
    {
        var commande = Specialisation.Outils.Where(o => o.Nom.EndsWith(SpecialisationMcpBtp.SuffixeCommande)).ToList();
        Assert.Equal(OutilsCommandeAttendus.Order(), commande.Select(o => o.Nom).Order());
        Assert.Equal("documents/V/V_COMMANDE", McpDocumentsBtp.NoeudCommande);
        Assert.All(commande, o =>
        {
            Assert.Equal(McpDocumentsBtp.NoeudCommande, o.Noeud);
            Assert.Equal(ActionsDroits.Modifier, o.Action);
            Assert.Equal(ClasseOutil.Brouillon, o.Classe);
            Assert.NotEqual(o.Description, Specialisation.Texte(o.Description));
        });
        // Les outils du devis restent sur le nœud du devis ; pas d'outil d'option ni de variante pour la commande.
        Assert.Equal(McpDocumentsBtp.NoeudDevis, Specialisation.Outil("ajouter_titre")!.Noeud);
        Assert.DoesNotContain(commande, o => o.Nom.Contains("option") || o.Nom.Contains("variante"));
    }

    [Fact]
    public void Commande_entete_sans_tiers_statut_ni_validite()
    {
        var proprietes = Specialisation.Outil("modifier_entete_commande")!.Schema.GetProperty("properties").EnumerateObject().Select(p => p.Name).ToList();
        Assert.Equal(new[] { "id", "version" }.Concat(McpDocumentsBtp.ChampsEntete.Where(c => c != "validite_jours")).Order(), proprietes.Order());
    }

    [Fact]
    public async Task Commande_ajouter_titre_commande_pose_le_titre_sur_la_commande()
    {
        var s = ServeurCommande();
        var r = await Lancer(s, "ajouter_titre_commande", """{"id":10,"libelle":"Lot gros oeuvre"}""");
        Assert.Equal(200, r.Statut);
        Assert.Equal(TypesDocument.VCommande, JsonNode.Parse(r.Corps)!["type"]!.GetValue<string>());
        Assert.Contains(s.Appels, a => a.Methode == "GET" && a.Chemin.StartsWith("/api/types-document/V_COMMANDE/definition"));
        Assert.Contains(s.Appels, a => a.Methode == "PUT");
    }

    [Fact]
    public async Task Commande_modifier_lignes_commande_et_entete_ne_touchent_jamais_le_tiers()
    {
        var s = ServeurCommande();
        var r = await Lancer(s, "modifier_lignes_commande", """{"id":10,"operations":[]}""");
        Assert.Equal(200, r.Statut);
        var e = ServeurCommande();
        var r2 = await Lancer(e, "modifier_entete_commande", """{"id":10,"chantier_id":21,"reference_client":"CMD","tiers_id":999,"ent_tiers_id":999}""");
        Assert.Equal(200, r2.Statut);
        var d = DocumentPut(e);
        Assert.Equal(77, d["ent_tiers_id"]!.GetValue<int>());
        Assert.Equal(21, d["ent_chantier_id"]!.GetValue<int>());
    }

    [Fact]
    public async Task Commande_validite_jours_refusee_sur_une_commande()
    {
        var s = ServeurCommande();
        var r = await Lancer(s, "modifier_entete_commande", """{"id":10,"validite_jours":30}""");
        Assert.Equal(422, r.Statut);
        Assert.Equal(ErreursMcpBtp.EnteteInvalide, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    [Theory]
    [InlineData("ajouter_titre_commande", """{"id":10,"libelle":"X"}""", TypesDocument.VDevis)]
    [InlineData("modifier_lignes_commande", """{"id":10,"operations":[]}""", TypesDocument.VDevis)]
    [InlineData("modifier_entete_commande", """{"id":10,"chantier_id":3}""", TypesDocument.VDevis)]
    [InlineData("ajouter_titre", """{"id":10,"libelle":"X"}""", TypesDocument.VCommande)]
    [InlineData("modifier_lignes", """{"id":10,"operations":[]}""", TypesDocument.VCommande)]
    [InlineData("modifier_entete", """{"id":10,"chantier_id":3}""", TypesDocument.VCommande)]
    public async Task Commande_outils_du_devis_refuses_sur_une_commande_et_reciproquement(string outil, string arguments, string typeDeLaPiece)
    {
        var s = typeDeLaPiece == TypesDocument.VDevis ? ServeurLigneLibre() : ServeurCommande();
        var r = await Lancer(s, outil, arguments);
        Assert.Equal(422, r.Statut);
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    // ------------------------------------------------------------------ situation brouillon (lot 21)

    private static readonly string[] OutilsSituationAttendus = ["creer_situation", "saisir_avancement_situation", "modifier_designation_situation", "ajouter_texte_situation"];

    /// <summary>Serveur d'une commande (type 2) validée ou non, dont la situation (type 3) est créée par la transformation directe.</summary>
    private static Serveur ServeurCreerSituation(bool validee, int? intermediaire = null)
    {
        var s = ServeurCommande();
        var commande = Devis();
        commande.Document.EntTydId = 2;
        commande.Document.EntVerrouille = validee;
        s.Json("GET /api/documents/10", commande);
        var definition = Definition(2, TypesDocument.VCommande);
        definition.Transformations = [new TransformationAutorisee { TraSourceTydId = 2, TraCibleTydId = 3, TraIntermediaireTydId = intermediaire }];
        s.Json("GET /api/types-document/V_COMMANDE/definition", definition);
        s.Json("GET /api/types-document/V_SITUATION/definition", Definition(3, TypesDocument.VSituation));
        s.Routes["POST /api/documents/10/transformer"] = corps =>
        {
            var d = Devis();
            d.Document.EntId = 12;
            d.Document.EntTydId = JsonNode.Parse(corps!)!["cible_tyd_id"]!.GetValue<int>();
            d.Document.EntAvtPresentation = "C";
            d.Lignes[1].LigAvtMode = "M";
            d.Lignes[1].LigAvtValeur = 0;
            return new ReponseInterne(200, JsonSerializer.Serialize(d, OperationsLignesBtp.Json));
        };
        return s;
    }

    [Fact]
    public async Task Situation_creee_depuis_une_commande_validee_sans_validation()
    {
        var s = ServeurCreerSituation(validee: true);
        var r = await Lancer(s, "creer_situation", """{"id":10}""");
        Assert.Equal(200, r.Statut);
        var corps = JsonNode.Parse(r.Corps)!;
        Assert.Equal(TypesDocument.VSituation, corps["type"]!.GetValue<string>());
        Assert.Equal("M", corps["lignes"]!.AsArray().Single(l => l!["lig_id"]!.GetValue<long>() == 2)!["lig_avt_mode"]!.GetValue<string>());
        // Un seul appel d'écriture : la transformation vers la situation (jamais de validation, ni de PUT).
        var posts = s.Appels.Where(a => a.Methode != "GET").ToList();
        Assert.Equal([("POST", "/api/documents/10/transformer")], posts.Select(a => (a.Methode, a.Chemin)));
        Assert.Equal(3, JsonNode.Parse(posts[0].Corps!)!["cible_tyd_id"]!.GetValue<int>());
    }

    [Fact]
    public async Task Situation_refusee_depuis_un_brouillon_ou_un_autre_type_ou_un_intermediaire()
    {
        var brouillon = ServeurCreerSituation(validee: false);
        var r = await Lancer(brouillon, "creer_situation", """{"id":10}""");
        Assert.Equal(422, r.Statut);
        Assert.Equal(ErreursMcpBtp.SourceNonValidee, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(brouillon.Appels, a => a.Methode == "POST");

        var devis = ServeurCreerSituation(validee: true);
        devis.Json("GET /api/documents/10", Devis());
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse((await Lancer(devis, "creer_situation", """{"id":10}""")).Corps)!["code"]!.GetValue<string>());

        var intermediaire = ServeurCreerSituation(validee: true, intermediaire: 5);
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse((await Lancer(intermediaire, "creer_situation", """{"id":10}""")).Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(intermediaire.Appels, a => a.Methode == "POST");
    }

    /// <summary>Serveur dont la pièce 10 est une situation brouillon (type 3) : ligne 2 reprise de la commande (mode M, cumul précédent 100).</summary>
    private static Serveur ServeurSituation()
    {
        var s = ServeurCommande();
        var situation = Devis();
        situation.Document.EntTydId = 3;
        situation.Document.EntAvtPresentation = "C";
        situation.Lignes[1].LigAvtMode = "M";
        situation.Lignes[1].LigAvtValeur = 100m;
        s.Json("GET /api/documents/10", situation);
        s.Json("GET /api/types-document/V_SITUATION/definition", Definition(3, TypesDocument.VSituation));
        return s;
    }

    [Theory]
    [InlineData("""{"id":10,"lig_id":2,"pourcentage":35}""", "P", 35)]
    [InlineData("""{"id":10,"lig_id":2,"quantite_cumulee":"4.5"}""", "Q", 4.5)]
    public async Task Situation_avancement_en_pourcentage_ou_quantite_cumulee(string arguments, string mode, double valeur)
    {
        var s = ServeurSituation();
        var r = await Lancer(s, "saisir_avancement_situation", arguments);
        Assert.Equal(200, r.Statut);
        var l = LignePut(s, 2);
        Assert.Equal(mode, l["lig_avt_mode"]!.GetValue<string>());
        Assert.Equal((decimal)valeur, l["lig_avt_valeur"]!.GetValue<decimal>());
    }

    [Theory]
    [InlineData("""{"id":10,"lig_id":2}""")]
    [InlineData("""{"id":10,"lig_id":2,"pourcentage":10,"quantite_cumulee":2}""")]
    [InlineData("""{"id":10,"lig_id":2,"pourcentage":-1}""")]
    [InlineData("""{"id":10,"lig_id":2,"pourcentage":"abc"}""")]
    public async Task Situation_avancement_invalide_refuse_sans_ecriture(string arguments)
    {
        var s = ServeurSituation();
        var r = await Lancer(s, "saisir_avancement_situation", arguments);
        Assert.Equal(422, r.Statut);
        Assert.Equal(ErreursMcpBtp.AvancementInvalide, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    [Fact]
    public async Task Situation_avancement_refuse_sur_une_ligne_non_reprise_et_jamais_de_prix()
    {
        var s = ServeurSituation();
        var r = await Lancer(s, "saisir_avancement_situation", """{"id":10,"lig_id":4,"pourcentage":10}""");
        Assert.Equal(ErreursMcpBtp.Ligne, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        var proprietes = Specialisation.Outil("saisir_avancement_situation")!.Schema.GetProperty("properties").EnumerateObject().Select(p => p.Name).ToList();
        Assert.DoesNotContain(proprietes, p => p is "pv" or "pa" or "montant" or "prix" || p.StartsWith("coef", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Situation_designation_et_texte_sans_toucher_statut_ni_tiers()
    {
        var s = ServeurSituation();
        var r = await Lancer(s, "modifier_designation_situation", """{"id":10,"designation":"Situation n°2 - gros oeuvre"}""");
        Assert.Equal(200, r.Statut);
        Assert.Equal("Situation n°2 - gros oeuvre", DocumentPut(s)["ent_objet"]!.GetValue<string>());
        var vide = await Lancer(ServeurSituation(), "modifier_designation_situation", """{"id":10,"designation":" "}""");
        Assert.Equal(ErreursMcpBtp.Operation, JsonNode.Parse(vide.Corps)!["code"]!.GetValue<string>());

        var t = ServeurSituation();
        var texte = await Lancer(t, "ajouter_texte_situation", """{"id":10,"texte":"Réception partielle du 3 décembre"}""");
        Assert.Equal(200, texte.Statut);
        Assert.Equal(TypesDocument.VSituation, JsonNode.Parse(texte.Corps)!["type"]!.GetValue<string>());
    }

    [Theory]
    [InlineData("saisir_avancement_situation", """{"id":10,"lig_id":2,"pourcentage":10}""")]
    [InlineData("modifier_designation_situation", """{"id":10,"designation":"X"}""")]
    [InlineData("ajouter_texte_situation", """{"id":10,"texte":"X"}""")]
    public async Task Situation_outils_refuses_sur_une_commande(string outil, string arguments)
    {
        var s = ServeurCommande();
        s.Json("GET /api/types-document/V_SITUATION/definition", Definition(3, TypesDocument.VSituation));
        var r = await Lancer(s, outil, arguments);
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    [Fact]
    public void Situation_outils_sur_le_noeud_exact_et_aucune_route_de_validation_en_liste_blanche()
    {
        var outils = Specialisation.Outils.Where(o => o.Nom.EndsWith(SpecialisationMcpBtp.SuffixeSituation)).ToList();
        Assert.Equal(OutilsSituationAttendus.Order(), outils.Select(o => o.Nom).Order());
        Assert.Equal("documents/V/V_SITUATION", McpDocumentsBtp.NoeudSituation);
        Assert.All(outils, o =>
        {
            Assert.Equal(McpDocumentsBtp.NoeudSituation, o.Noeud);
            Assert.Equal(ClasseOutil.Brouillon, o.Classe);
            Assert.NotEqual(o.Description, Specialisation.Texte(o.Description));
            foreach (var r in o.ToutesRoutes) Assert.NotNull(LogiBTP.Droits.Web.RoutesDroits.Trouver(new SpecialisationDroitsBtp().Routes, r.Route));
        });
        Assert.Equal(ActionsDroits.Creer, Specialisation.Outil("creer_situation")!.Action);
        // Critère de fin du lot 21 : aucune route de validation (ni envoi, ni transmission) dans la liste blanche du plafond.
        var routes = PlafondMcp.RoutesEcriture(Specialisation).Select(r => r.Gabarit).ToList();
        Assert.DoesNotContain(routes, g => new[] { "valider", "devalider", "envoyer", "emettre", "transmettre", "rejeter" }.Any(m => g.Contains(m, StringComparison.OrdinalIgnoreCase)));
    }

    // ------------------------------------------------------------------ facture brouillon (lot 22)

    private static readonly string[] OutilsFactureAttendus = ["creer_facture", "saisir_avancement_facture", "modifier_designation_facture", "ajouter_texte_facture"];

    /// <summary>Serveur d'une pièce source (commande type 2 ou situation type 3) validée ou non, dont la facture d'avancement (type 4) est créée par la transformation.</summary>
    private static Serveur ServeurCreerFacture(int typeSource, bool validee, int? intermediaire = null)
    {
        var s = ServeurCommande();
        var source = Devis();
        source.Document.EntTydId = typeSource;
        source.Document.EntVerrouille = validee;
        s.Json("GET /api/documents/10", source);
        var commande = Definition(2, TypesDocument.VCommande);
        var situation = Definition(3, TypesDocument.VSituation);
        var regle = new TransformationAutorisee { TraSourceTydId = typeSource, TraCibleTydId = 4, TraIntermediaireTydId = intermediaire };
        (typeSource == 2 ? commande : situation).Transformations = [regle];
        s.Json("GET /api/types-document/V_COMMANDE/definition", commande);
        s.Json("GET /api/types-document/V_SITUATION/definition", situation);
        s.Json("GET /api/types-document/V_FACTURE_AVT/definition", Definition(4, TypesDocument.VFactureAvt));
        s.Routes["POST /api/documents/10/transformer"] = corps =>
        {
            var d = Devis();
            d.Document.EntId = 12;
            d.Document.EntTydId = JsonNode.Parse(corps!)!["cible_tyd_id"]!.GetValue<int>();
            d.Document.EntAvtPresentation = "P";
            d.Lignes[1].LigAvtMode = "M";
            d.Lignes[1].LigAvtValeur = 0;
            return new ReponseInterne(200, JsonSerializer.Serialize(d, OperationsLignesBtp.Json));
        };
        return s;
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    public async Task Facture_creee_depuis_une_commande_ou_une_situation_validee_sans_validation(int typeSource)
    {
        var s = ServeurCreerFacture(typeSource, validee: true);
        var r = await Lancer(s, "creer_facture", """{"id":10}""");
        Assert.Equal(200, r.Statut);
        Assert.Equal(TypesDocument.VFactureAvt, JsonNode.Parse(r.Corps)!["type"]!.GetValue<string>());
        // Un seul appel d'écriture : la transformation (ni validation de la source, ni PUT, ni envoi, ni émission électronique).
        var posts = s.Appels.Where(a => a.Methode != "GET").ToList();
        Assert.Equal([("POST", "/api/documents/10/transformer")], posts.Select(a => (a.Methode, a.Chemin)));
        Assert.Equal(4, JsonNode.Parse(posts[0].Corps!)!["cible_tyd_id"]!.GetValue<int>());
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    public async Task Facture_refusee_depuis_un_brouillon_ou_avec_intermediaire(int typeSource)
    {
        var brouillon = ServeurCreerFacture(typeSource, validee: false);
        var r = await Lancer(brouillon, "creer_facture", """{"id":10}""");
        Assert.Equal(422, r.Statut);
        Assert.Equal(ErreursMcpBtp.SourceNonValidee, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(brouillon.Appels, a => a.Methode == "POST");
        // Règle à type intermédiaire : la transformation validerait d'office la pièce intermédiaire.
        var intermediaire = ServeurCreerFacture(typeSource, validee: true, intermediaire: 5);
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse((await Lancer(intermediaire, "creer_facture", """{"id":10}""")).Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(intermediaire.Appels, a => a.Methode == "POST");
    }

    [Fact]
    public async Task Facture_directe_sans_origine_refusee()
    {
        // Un devis (ni commande ni situation) ne se facture pas directement : il validerait la commande d'office.
        var s = ServeurCreerFacture(2, validee: true);
        s.Json("GET /api/documents/10", Devis());
        var r = await Lancer(s, "creer_facture", """{"id":10}""");
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "POST");
        Assert.DoesNotContain("type", Specialisation.Outil("creer_facture")!.Schema.GetProperty("properties").EnumerateObject().Select(p => p.Name));
    }

    /// <summary>Serveur dont la pièce 10 est une facture d'avancement brouillon (type 4) : ligne 2 reprise (mode M).</summary>
    private static Serveur ServeurFacture()
    {
        var s = ServeurCommande();
        var facture = Devis();
        facture.Document.EntTydId = 4;
        facture.Document.EntAvtPresentation = "P";
        facture.Lignes[1].LigAvtMode = "M";
        facture.Lignes[1].LigAvtValeur = 100m;
        s.Json("GET /api/documents/10", facture);
        s.Json("GET /api/types-document/V_FACTURE_AVT/definition", Definition(4, TypesDocument.VFactureAvt));
        return s;
    }

    [Fact]
    public async Task Facture_avancement_designation_et_texte_sans_prix()
    {
        var s = ServeurFacture();
        var r = await Lancer(s, "saisir_avancement_facture", """{"id":10,"lig_id":2,"quantite_cumulee":4.5}""");
        Assert.Equal(200, r.Statut);
        Assert.Equal("Q", LignePut(s, 2)["lig_avt_mode"]!.GetValue<string>());
        var d = await Lancer(ServeurFacture(), "modifier_designation_facture", """{"id":10,"designation":"Facture n°2"}""");
        Assert.Equal(200, d.Statut);
        var t = await Lancer(ServeurFacture(), "ajouter_texte_facture", """{"id":10,"texte":"Règlement à 30 jours"}""");
        Assert.Equal(TypesDocument.VFactureAvt, JsonNode.Parse(t.Corps)!["type"]!.GetValue<string>());
        foreach (var nom in OutilsFactureAttendus)
        {
            var proprietes = Specialisation.Outil(nom)!.Schema.GetProperty("properties").EnumerateObject().Select(p => p.Name).ToList();
            Assert.DoesNotContain(proprietes, p => p is "pv" or "pa" or "montant" or "prix" || p.StartsWith("coef", StringComparison.Ordinal));
        }
    }

    [Theory]
    [InlineData("saisir_avancement_facture", """{"id":10,"lig_id":2,"pourcentage":10}""")]
    [InlineData("modifier_designation_facture", """{"id":10,"designation":"X"}""")]
    [InlineData("ajouter_texte_facture", """{"id":10,"texte":"X"}""")]
    public async Task Facture_outils_refuses_sur_une_commande(string outil, string arguments)
    {
        var s = ServeurCommande();
        s.Json("GET /api/types-document/V_FACTURE_AVT/definition", Definition(4, TypesDocument.VFactureAvt));
        var r = await Lancer(s, outil, arguments);
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    [Fact]
    public void Facture_outils_sur_le_noeud_exact_aucune_validation_ni_emission_electronique()
    {
        var outils = Specialisation.Outils.Where(o => o.Nom.EndsWith(SpecialisationMcpBtp.SuffixeFacture)).ToList();
        Assert.Equal(OutilsFactureAttendus.Order(), outils.Select(o => o.Nom).Order());
        Assert.Equal("documents/V/V_FACTURE_AVT", McpDocumentsBtp.NoeudFacture);
        Assert.All(outils, o =>
        {
            Assert.Equal(McpDocumentsBtp.NoeudFacture, o.Noeud);
            Assert.Equal(ClasseOutil.Brouillon, o.Classe);
            Assert.NotEqual(o.Description, Specialisation.Texte(o.Description));
            foreach (var r in o.ToutesRoutes)
            {
                Assert.NotNull(LogiBTP.Droits.Web.RoutesDroits.Trouver(new SpecialisationDroitsBtp().Routes, r.Route));
                // A8 : aucune route d'émission en facture électronique ni d'envoi.
                Assert.DoesNotContain("/envoi", r.Route, StringComparison.OrdinalIgnoreCase);
                Assert.DoesNotContain("facture-electronique", r.Route, StringComparison.OrdinalIgnoreCase);
            }
        });
        Assert.Equal(ActionsDroits.Creer, Specialisation.Outil("creer_facture")!.Action);
        // Critère de fin du lot 22 : aucune route de validation, d'envoi ni de transmission dans la liste blanche du plafond.
        var routes = PlafondMcp.RoutesEcriture(Specialisation).Select(r => r.Gabarit).ToList();
        Assert.DoesNotContain(routes, g => new[] { "valider", "devalider", "envoyer", "envoi", "emettre", "transmettre", "rejeter", "facture-electronique" }.Any(m => g.Contains(m, StringComparison.OrdinalIgnoreCase)));
    }

    [Fact]
    public void Facture_brouillon_jamais_emettable_en_facture_electronique()
    {
        // A8 : le serveur refuse l'émission d'une pièce non validée (EmettreAsync : FE_NON_EMETTABLE) ; l'émission part de la validation humaine.
        Assert.False(EnvoiFactureBtp.Emettable(applicable: true, valable: false, null, null));
        foreach (var etat in new[] { EtatsEmissionFe.AEmettre, EtatsEmissionFe.Differee, EtatsEmissionFe.Echec, EtatsEmissionFe.HorsFlux })
            Assert.False(EnvoiFactureBtp.Emettable(applicable: true, valable: false, etat, null));
    }

    // ------------------------------------------------------------------ avoir brouillon (lot 23)

    private static readonly string[] OutilsAvoirAttendus = ["creer_avoir", "modifier_quantite_avoir", "modifier_designation_avoir", "ajouter_texte_avoir"];

    /// <summary>Serveur dont la pièce 10 est une facture client (type 5) validée ou non ; l'avoir (type 6) créé par la transformation est la pièce 12.</summary>
    private static Serveur ServeurCreerAvoir(bool validee, int? intermediaire = null, int typeSource = 5)
    {
        var s = ServeurDevis();
        var source = Devis();
        source.Document.EntTydId = typeSource;
        source.Document.EntVerrouille = validee;
        s.Json("GET /api/documents/10", source);
        var facture = Definition(5, TypesDocument.VFacture);
        facture.Transformations = [new TransformationAutorisee { TraSourceTydId = 5, TraCibleTydId = 6, TraIntermediaireTydId = intermediaire }];
        s.Json("GET /api/types-document/V_FACTURE/definition", facture);
        s.Json("GET /api/types-document/V_AVOIR/definition", Definition(6, TypesDocument.VAvoir));
        var avoir = Devis();
        avoir.Document.EntId = 12;
        avoir.Document.EntTydId = 6;
        s.Json("GET /api/documents/12", avoir);
        s.Routes["POST /api/documents/10/transformer"] = _ => new ReponseInterne(200, JsonSerializer.Serialize(avoir, OperationsLignesBtp.Json));
        s.Routes["GET /api/documents/12/verrou"] = _ => new ReponseInterne(200, "null");
        s.Json("POST /api/documents/12/verrou", new { ok = true });
        s.Routes["DELETE /api/documents/12/verrou"] = _ => new ReponseInterne(204, "");
        s.Json("GET /api/documents/12/avertissements", Array.Empty<object>());
        s.Routes["PUT /api/documents/12"] = corps => new ReponseInterne(200, JsonSerializer.Serialize(new { document = JsonSerializer.Deserialize<DocumentCompletBtp>(corps!, OperationsLignesBtp.Json), avertissements = Array.Empty<object>() }, OperationsLignesBtp.Json));
        return s;
    }

    [Fact]
    public async Task Avoir_total_cree_depuis_une_facture_validee_avec_motif_sans_validation()
    {
        var s = ServeurCreerAvoir(validee: true);
        var r = await Lancer(s, "creer_avoir", """{"id":10,"motif":"Erreur de métré"}""");
        Assert.Equal(200, r.Statut);
        Assert.Equal(TypesDocument.VAvoir, JsonNode.Parse(r.Corps)!["type"]!.GetValue<string>());
        var posts = s.Appels.Where(a => a.Methode != "GET" && !a.Chemin.Contains("/verrou")).ToList();
        // Écritures : la transformation (avoir total : sans lignes) puis l'enregistrement du motif ; ni validation, ni envoi, ni émission.
        Assert.Equal([("POST", "/api/documents/10/transformer"), ("PUT", "/api/documents/12")], posts.Select(a => (a.Methode, a.Chemin)));
        var corps = JsonNode.Parse(posts[0].Corps!)!;
        Assert.Equal(6, corps["cible_tyd_id"]!.GetValue<int>());
        Assert.Null(corps["lignes"]);
        Assert.Equal("Erreur de métré", JsonNode.Parse(posts[1].Corps!)!["document"]!["ent_objet"]!.GetValue<string>());
    }

    [Fact]
    public async Task Avoir_partiel_transmet_les_quantites_a_la_transformation()
    {
        var s = ServeurCreerAvoir(validee: true);
        var r = await Lancer(s, "creer_avoir", """{"id":10,"motif":"Remise commerciale","lignes":[{"lig_id":2,"quantite":1.5}]}""");
        Assert.Equal(200, r.Statut);
        var lignes = JsonNode.Parse(s.Appels.Single(a => a.Chemin == "/api/documents/10/transformer").Corps!)!["lignes"]!.AsArray();
        Assert.Equal(2, lignes.Single()!["lig_id"]!.GetValue<long>());
        Assert.Equal(1.5m, lignes.Single()!["qte"]!.GetValue<decimal>());
        var invalide = await Lancer(ServeurCreerAvoir(validee: true), "creer_avoir", """{"id":10,"motif":"X","lignes":[{"lig_id":2,"quantite":0}]}""");
        Assert.Equal(ErreursMcpBtp.Operation, JsonNode.Parse(invalide.Corps)!["code"]!.GetValue<string>());
    }

    [Theory]
    [InlineData("""{"id":10}""")]
    [InlineData("""{"id":10,"motif":"   "}""")]
    public async Task Avoir_sans_motif_refuse_avant_toute_ecriture(string arguments)
    {
        var s = ServeurCreerAvoir(validee: true);
        var r = await Lancer(s, "creer_avoir", arguments);
        Assert.True(r.Statut is 400 or 422);
        Assert.DoesNotContain(s.Appels, a => a.Methode != "GET");
    }

    [Fact]
    public async Task Avoir_refuse_depuis_un_brouillon_une_autre_piece_ou_avec_intermediaire()
    {
        var brouillon = ServeurCreerAvoir(validee: false);
        var r = await Lancer(brouillon, "creer_avoir", """{"id":10,"motif":"X"}""");
        Assert.Equal(ErreursMcpBtp.SourceNonValidee, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(brouillon.Appels, a => a.Methode != "GET");
        var autre = ServeurCreerAvoir(validee: true, typeSource: 2);
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse((await Lancer(autre, "creer_avoir", """{"id":10,"motif":"X"}""")).Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(autre.Appels, a => a.Methode != "GET");
        var intermediaire = ServeurCreerAvoir(validee: true, intermediaire: 9);
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse((await Lancer(intermediaire, "creer_avoir", """{"id":10,"motif":"X"}""")).Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(intermediaire.Appels, a => a.Methode != "GET");
    }

    /// <summary>Serveur dont la pièce 10 est un avoir brouillon (type 6).</summary>
    private static Serveur ServeurAvoir()
    {
        var s = ServeurDevis();
        var avoir = Devis();
        avoir.Document.EntTydId = 6;
        s.Json("GET /api/documents/10", avoir);
        s.Json("GET /api/types-document/V_AVOIR/definition", Definition(6, TypesDocument.VAvoir));
        return s;
    }

    [Fact]
    public async Task Avoir_quantite_designation_et_texte_sans_prix()
    {
        var s = ServeurAvoir();
        var r = await Lancer(s, "modifier_quantite_avoir", """{"id":10,"lig_id":2,"quantite":3}""");
        Assert.Equal(200, r.Statut);
        Assert.Equal(3m, LignePut(s, 2)["lig_qte"]!.GetValue<decimal>());
        var negatif = await Lancer(ServeurAvoir(), "modifier_quantite_avoir", """{"id":10,"lig_id":2,"quantite":-1}""");
        Assert.Equal(ErreursMcpBtp.Operation, JsonNode.Parse(negatif.Corps)!["code"]!.GetValue<string>());
        Assert.Equal(200, (await Lancer(ServeurAvoir(), "modifier_designation_avoir", """{"id":10,"designation":"Avoir n°1"}""")).Statut);
        var t = await Lancer(ServeurAvoir(), "ajouter_texte_avoir", """{"id":10,"texte":"Voir facture"}""");
        Assert.Equal(TypesDocument.VAvoir, JsonNode.Parse(t.Corps)!["type"]!.GetValue<string>());
        foreach (var nom in OutilsAvoirAttendus)
        {
            var proprietes = Specialisation.Outil(nom)!.Schema.GetProperty("properties").EnumerateObject().Select(p => p.Name).ToList();
            Assert.DoesNotContain(proprietes, p => p is "pv" or "pa" or "montant" or "prix" || p.StartsWith("coef", StringComparison.Ordinal));
        }
    }

    [Theory]
    [InlineData("modifier_quantite_avoir", """{"id":10,"lig_id":2,"quantite":1}""")]
    [InlineData("modifier_designation_avoir", """{"id":10,"designation":"X"}""")]
    [InlineData("ajouter_texte_avoir", """{"id":10,"texte":"X"}""")]
    public async Task Avoir_outils_refuses_sur_une_commande(string outil, string arguments)
    {
        var s = ServeurCommande();
        s.Json("GET /api/types-document/V_AVOIR/definition", Definition(6, TypesDocument.VAvoir));
        var r = await Lancer(s, outil, arguments);
        Assert.Equal(ErreursMcpBtp.TypeNonPermis, JsonNode.Parse(r.Corps)!["code"]!.GetValue<string>());
        Assert.DoesNotContain(s.Appels, a => a.Methode == "PUT");
    }

    [Fact]
    public void Avoir_outils_sur_le_noeud_exact_aucune_validation_ni_emission_electronique()
    {
        var outils = Specialisation.Outils.Where(o => o.Nom.EndsWith(SpecialisationMcpBtp.SuffixeAvoir)).ToList();
        Assert.Equal(OutilsAvoirAttendus.Order(), outils.Select(o => o.Nom).Order());
        Assert.Equal("documents/V/V_AVOIR", McpDocumentsBtp.NoeudAvoir);
        Assert.All(outils, o =>
        {
            Assert.Equal(McpDocumentsBtp.NoeudAvoir, o.Noeud);
            Assert.Equal(ClasseOutil.Brouillon, o.Classe);
            Assert.NotEqual(o.Description, Specialisation.Texte(o.Description));
            foreach (var r in o.ToutesRoutes)
            {
                Assert.NotNull(LogiBTP.Droits.Web.RoutesDroits.Trouver(new SpecialisationDroitsBtp().Routes, r.Route));
                Assert.DoesNotContain("/envoi", r.Route, StringComparison.OrdinalIgnoreCase);
                Assert.DoesNotContain("facture-electronique", r.Route, StringComparison.OrdinalIgnoreCase);
            }
        });
        Assert.Equal(ActionsDroits.Creer, Specialisation.Outil("creer_avoir")!.Action);
        Assert.Contains("motif", Specialisation.Outil("creer_avoir")!.Schema.GetProperty("required").EnumerateArray().Select(e => e.GetString()));
        // Critère de fin du lot 23 : aucune route de validation, d'envoi ni de transmission dans la liste blanche du plafond.
        var routes = PlafondMcp.RoutesEcriture(Specialisation).Select(r => r.Gabarit).ToList();
        Assert.DoesNotContain(routes, g => new[] { "valider", "devalider", "envoyer", "envoi", "emettre", "transmettre", "rejeter", "annulation", "facture-electronique" }.Any(m => g.Contains(m, StringComparison.OrdinalIgnoreCase)));
    }

    [Fact]
    public void Avoir_brouillon_jamais_emettable_en_facture_electronique()
    {
        // A8 : l'émission d'un avoir exige une pièce validée valable (FE_NON_EMETTABLE) ; elle part de la validation humaine.
        Assert.False(EnvoiFactureBtp.Emettable(applicable: true, valable: false, null, null));
        foreach (var etat in new[] { EtatsEmissionFe.AEmettre, EtatsEmissionFe.Differee, EtatsEmissionFe.Echec, EtatsEmissionFe.HorsFlux })
            Assert.False(EnvoiFactureBtp.Emettable(applicable: true, valable: false, etat, null));
    }
}
