using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Mcp;
using LogiBTP.Mcp.Web;
using LogiBTP.Socle;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Module MCP spécialisé par le cœur (plans/mcp.md, lots 5 et 6) : nœud de gestion « agents », activation par société
/// (<see cref="ModulesFacultatifs.Mcp"/>, db/308), catalogue des outils de lecture (chacun appelle une route /api
/// existante, sous les droits de l'agent : aucune règle dupliquée), nœuds retenus et clés sensibles par garde-fou,
/// contenus libres, adresse absolue de chaque résultat (<see cref="AdressesApp"/>), descriptions du dictionnaire
/// (<c>McpTextes.json</c>, ressource incorporée ; pas de suffixe de culture : il en ferait un assemblage satellite).
/// </summary>
public sealed partial class SpecialisationMcpBtp : SpecialisationMcp
{
    /// <summary>Nœud de droits des routes /api/mcp (gestion des délégations de l'utilisateur).</summary>
    public const string NoeudAgents = "agents";

    /// <summary>Pagination de l'outil « rechercher » (taille d'une page de liste, au plus).</summary>
    public const int TaillePageMax = 200;

    public override string Noeud => NoeudAgents;

    public override string? Module => ModulesFacultatifs.Mcp;

    private static JsonElement Schema(string json) => JsonDocument.Parse(json).RootElement.Clone();

    private static readonly JsonElement SchemaRechercher = Schema($$"""
        {"type":"object","required":["vue_id"],"properties":{
          "vue_id":{"type":"integer","description":"Identifiant de la vue de liste enregistrée"},
          "recherche":{"type":"string"},
          "filtres":{"type":"array","items":{"type":"object"},"description":"Filtres ajoutés à ceux de la vue (colonne, operateur, valeur)"},
          "tri":{"type":"array","items":{"type":"object"},"description":"Tri (colonne, sens)"},
          "apres":{"type":"array","items":{"type":["string","null"]},"description":"Curseur : « suite » de la page précédente"},
          "taille":{"type":"integer","minimum":1,"maximum":{{TaillePageMax}} } } }
        """);

    private static readonly JsonElement SchemaId = Schema("""{"type":"object","required":["id"],"properties":{"id":{"type":"integer"}}}""");

    private static readonly JsonElement SchemaBibliotheque = Schema("""
        {"type":"object","required":["recherche"],"properties":{
          "recherche":{"type":"string"},"type":{"type":"string","enum":["ARTICLE","OUVRAGE","ENSEMBLE"]},"bib":{"type":"integer"},
          "decalage":{"type":"integer","minimum":0,"description":"Page suivante : valeur de « suite » de la réponse précédente (0 par défaut)"}}}
        """);

    private static readonly JsonElement SchemaVues = Schema("""
        {"type":"object","properties":{
          "contexte":{"type":"string","description":"Type d'élément des vues (celui du champ _type de rechercher, ex. V_DEVIS, chantier)"}}}
        """);

    /// <summary>
    /// Recherche de bibliothèque paginée : le décalage est toujours transmis (la route rend alors { elements, tronque }) ;
    /// <c>suite</c> = décalage de la page suivante si des éléments restent, sinon nul (contrat de <c>rechercher</c>).
    /// </summary>
    public static async Task<ReponseInterne> RechercherBibliothequeAsync(ExecutionOutil x, CancellationToken ct)
    {
        var decalage = Math.Max(0, OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("decalage")) ?? 0);
        var args = new Dictionary<string, JsonNode?>(x.Arguments) { ["decalage"] = decalage };
        if (!ServiceMcp.Requete(x.Outil, args, out var chemin, out _, out var manquant))
            return new ReponseInterne(422, new JsonObject { ["code"] = ErreurMcp.McpOutilParametre, ["details"] = manquant }.ToJsonString());
        var r = await x.EnvoyerAsync("GET", chemin, null, ct);
        if (r.Statut >= 400) return r;
        if (JsonNode.Parse(r.Corps) is not JsonObject page || page["elements"] is not JsonArray elements) return r;
        page["suite"] = page["tronque"]?.GetValue<bool>() == true ? decalage + elements.Count : null;
        return new ReponseInterne(r.Statut, page.ToJsonString());
    }

    /// <summary>Codes de champs de la fiche d'un tiers rendus sensibles (la fiche porte des codes de champs, pas des colonnes).</summary>
    private static readonly string[] ChampsTiersSensibles = ["iban", "bic", "commentaire", "rel_commentaire", "cli_encours_max", "rel_contact_ind_id", "cli_charge_ind_id"];

    /// <summary>Codes de champs de coûts de la fiche d'un élément (prix d'achat, de revient, coefficients) ; la composition est filtrée par les clés de lignes.</summary>
    private static readonly string[] ChampsElementCouts = ["pa_fixe", "dernier_pa", "pmp", "pa", "coef_fg", "pr", "coef_benef", "commentaire_prix"];

    private static string? CleInsensible(JsonObject o, string nom) => o.Select(kv => kv.Key).FirstOrDefault(k => string.Equals(k, nom, StringComparison.OrdinalIgnoreCase));

    private static JsonNode? Lire(JsonObject o, string nom) => CleInsensible(o, nom) is { } c ? o[c] : null;

    private static async Task<(ReponseInterne Reponse, JsonObject? Fiche)> LireFicheAsync(ExecutionOutil x, CancellationToken ct)
    {
        if (!ServiceMcp.Requete(x.Outil, new Dictionary<string, JsonNode?>(x.Arguments), out var chemin, out _, out var manquant))
            return (new ReponseInterne(422, new JsonObject { ["code"] = ErreurMcp.McpOutilParametre, ["details"] = manquant }.ToJsonString()), null);
        var r = await x.EnvoyerAsync("GET", chemin, null, ct);
        return (r, r.Statut < 400 ? JsonNode.Parse(r.Corps) as JsonObject : null);
    }

    /// <summary>
    /// Fiche d'un tiers (lot 14). Sous TIERS ou RGPD, un particulier n'expose que son code (règle de designer_tiers, Q6) ;
    /// un tiers non retrouvé par la désignation (inactif) est traité comme un particulier (prudence).
    /// </summary>
    public static async Task<ReponseInterne> LireTiersAsync(ExecutionOutil x, CancellationToken ct)
    {
        var (r, fiche) = await LireFicheAsync(x, ct);
        if (fiche is null || !(x.GardesFous.Contains(GardeFou.Rgpd) || x.GardesFous.Contains(GardeFou.Tiers))) return r;
        var id = Texte(x.Arguments.GetValueOrDefault("id"));
        var d = await x.EnvoyerAsync("GET", $"{McpPropositionsBtp.RouteDesignation}?id={Uri.EscapeDataString(id ?? "")}&limite=1", null, ct);
        var particulier = true;
        if (d.Statut < 400 && JsonNode.Parse(d.Corps) is JsonArray { Count: > 0 } liste && liste[0] is JsonObject t)
            particulier = Lire(t, "particulier")?.GetValue<bool>() ?? true;
        if (!particulier) return r;
        var code = Lire(fiche, "valeurs") is JsonObject v ? Lire(v, "code") : null;
        return new ReponseInterne(r.Statut, new JsonObject
        {
            ["id"] = Lire(fiche, "id")?.DeepClone(),
            ["valeurs"] = new JsonObject { ["code"] = code?.DeepClone() },
            ["particulier"] = true,
        }.ToJsonString());
    }

    /// <summary>Fiche d'un élément de bibliothèque (lot 14) : composition d'un ouvrage rendue lisible (objet) pour que les prix de ses lignes soient retirés sous COUTS.</summary>
    public static async Task<ReponseInterne> LireElementAsync(ExecutionOutil x, CancellationToken ct)
    {
        var (r, fiche) = await LireFicheAsync(x, ct);
        if (fiche is null) return r;
        ElementsBibliotheque.RendreCompositionLisible(fiche);
        return new ReponseInterne(r.Statut, fiche.ToJsonString());
    }

    private static readonly JsonElement SchemaStock = Schema("""
        {"type":"object","required":["lieu"],"properties":{
          "lieu":{"type":"integer"},"date":{"type":"string","format":"date-time"},"zeros":{"type":"boolean"}}}
        """);

    private static readonly JsonElement SchemaVide = Schema("""{"type":"object","properties":{}}""");

    private static readonly JsonElement SchemaTiers = Schema($$"""
        {"type":"object","properties":{
          "recherche":{"type":"string"},"id":{"type":"integer"},"casquette":{"type":"string"},
          "limite":{"type":"integer","minimum":1,"maximum":{{DesignationTiersBtp.LimiteMax}} } } }
        """);

    /// <summary>Opérations de lignes (OperationsLignesBtp) : schéma commun de creer_devis et modifier_lignes.</summary>
    private static readonly string SchemaOperations = $$"""
        {"type":"array","maxItems":{{OperationsLignesBtp.OperationsMax}},"items":{"type":"object","required":["op"],"properties":{
          "op":{"type":"string","enum":[{{string.Join(",", OperationsLignesBtp.Operations.Select(o => $"\"{o}\""))}}]},
          "element_id":{"type":"integer","description":"ajouter : élément de la bibliothèque (article, ouvrage, ensemble)"},
          "quantite":{"type":"number","description":"ajouter : quantité (1 par défaut)"},
          "lig_id":{"type":"integer","description":"quantite, designation, remise, supprimer, deplacer : ligne visée"},
          "valeur":{"type":["number","string"],"description":"quantite : nouvelle quantité ; designation : nouveau libellé (texte)"},
          "pourcentage":{"type":"number","minimum":0,"exclusiveMaximum":100,"description":"remise : remise en %"},
          "parent_id":{"type":"integer","description":"ajouter, deplacer : titre ou section qui reçoit la ligne (à la fin)"},
          "apres_id":{"type":"integer","description":"ajouter, deplacer : placer après cette ligne (même parent)"} } } }
        """;

    /// <summary>Champs d'entête de la liste fermée (lot 12 des compléments) : jamais le tiers, le statut, le numéro ni l'indice. Valeur nulle : champ vidé.</summary>
    private static readonly string ProprietesEntete = $$"""
        "chantier_id":{"type":["integer","null"],"description":"Chantier (lire_chantier) ; cohérence avec l'affaire et le marché contrôlée par le serveur"},
        "affaire_id":{"type":["integer","null"],"description":"Affaire"},
        "marche_id":{"type":["integer","null"],"description":"Marché (lire_marche)"},
        "validite_jours":{"type":["integer","null"],"minimum":1,"maximum":{{McpDocumentsBtp.ValiditeMaxJours}},"description":"Durée de validité du devis en jours"},
        "tva":{"type":["number","string","null"],"description":"Taux de TVA par défaut de l'entête, en valeur (20, 10, 5.5), parmi taux_tva_disponibles de lire_document ; ne s'applique qu'aux lignes posées ensuite, jamais aux lignes déjà posées"},
        "texte_intro":{"type":["string","null"],"maxLength":{{McpDocumentsBtp.TexteEnteteMax}},"description":"Texte d'introduction (texte brut)"},
        "texte_fin":{"type":["string","null"],"maxLength":{{McpDocumentsBtp.TexteEnteteMax}},"description":"Texte de fin (texte brut)"},
        "reference_client":{"type":["string","null"],"maxLength":{{McpDocumentsBtp.ReferenceClientMax}},"description":"Référence du client"}
        """;

    private static readonly JsonElement SchemaModifierEntete = SchemaOperation(ProprietesEntete, position: false);

    /// <summary>Entête d'une commande : celui du devis sans la durée de validité (propre au devis).</summary>
    private static readonly JsonElement SchemaModifierEnteteCommande = SchemaOperation(
        string.Join(Environment.NewLine, ProprietesEntete.Split(["\r\n", "\n"], StringSplitOptions.None).Where(l => !l.Contains("\"validite_jours\""))), position: false);

    private static readonly JsonElement SchemaCreerDevis = Schema($$"""
        {"type":"object","properties":{
          {{ProprietesEntete}},
          "source_id":{"type":"integer","description":"Devis à copier (ent_id)"},
          "modele":{"type":"string","description":"Code du modèle de saisie (lister_modeles), si pas de devis source"},
          "tiers_id":{"type":"integer","description":"Client désigné par designer_tiers (per_id)"},
          "objet":{"type":"string"},
          "operations":{{SchemaOperations}} } }
        """);

    private static readonly JsonElement SchemaModifierLignesCommande = Schema($$"""
        {"type":"object","required":["id","operations"],"properties":{
          "id":{"type":"integer","description":"Commande client brouillon (ent_id)"},
          "version":{"type":"integer","description":"ent_version lue : refus 409 si la commande a changé depuis"},
          "operations":{{SchemaOperations}} } }
        """);

    private static readonly JsonElement SchemaModifierLignes = Schema($$"""
        {"type":"object","required":["id","operations"],"properties":{
          "id":{"type":"integer","description":"Devis brouillon (ent_id)"},
          "version":{"type":"integer","description":"ent_version lue : refus 409 si le devis a changé depuis"},
          "operations":{{SchemaOperations}} } }
        """);

    /// <summary>
    /// Schéma d'un outil d'une opération sur une pièce (lots 6 à 12) : <c>id</c> (pièce) et <c>version</c> (empreinte lue)
    /// communs, <paramref name="proprietes"/> propres à l'opération (fragment JSON « "nom":{…},… », sans accolades), et
    /// <c>parent_id</c> / <c>apres_id</c> si l'opération pose une ligne (<paramref name="position"/>). Jamais d'entête ni de statut libres.
    /// </summary>
    internal static JsonElement SchemaOperation(string proprietes, bool position, params string[] requis)
    {
        var obligatoires = string.Join(",", new[] { "id" }.Concat(requis).Select(r => $"\"{r}\""));
        var emplacement = position ? ProprietesPosition + "," : "";
        return Schema($$"""
            {"type":"object","required":[{{obligatoires}}],"properties":{
              "id":{"type":"integer","description":"Pièce brouillon (ent_id)"},
              "version":{"type":"integer","description":"ent_version lue : refus 409 si la pièce a changé depuis"},
              {{emplacement}}
              {{proprietes}} } }
            """);
    }

    private const string ProprietesPosition = """
        "parent_id":{"type":"integer","description":"Titre ou section qui reçoit la ligne (à la fin) ; lig_id rendu par un appel précédent"},
        "apres_id":{"type":"integer","description":"Placer après cette ligne (même parent)"}
        """;

    /// <summary>Taux de TVA d'une ligne, par valeur (propriété de schéma commune des outils de lignes : taux listés par lire_document).</summary>
    internal const string ProprieteTva = """
        "tva":{"type":["number","string"],"description":"Taux de TVA en valeur (20, 10, 5.5 : la catégorie normale l'emporte) ou en code (AL20, IC20), parmi taux_tva_disponibles de lire_document ; sans valeur, taux par défaut de la tranche"}
        """;

    /// <summary>
    /// Outil d'une opération sur un devis brouillon : droit Modifier sur le nœud du devis, classe BROUILLON, routes de la modification
    /// de lignes ; exécution par <see cref="McpDocumentsBtp.OperationAsync"/>. Le nom donne la clé de texte <c>mcp_btp.outils.&lt;nom&gt;</c>.
    /// </summary>
    internal static OutilMcp OutilOperation(string nom, JsonElement schema, Func<ExecutionOutil, CancellationToken, Task<ReponseInterne>> execution,
        params RouteOutil[] routesSupplementaires) => OutilOperationSur(nom, McpDocumentsBtp.NoeudDevis, schema, execution, routesSupplementaires);

    /// <summary>Suffixe des outils d'une commande client brouillon (L20) : même définition que ceux du devis, autre type de pièce.</summary>
    public const string SuffixeCommande = "_commande";

    /// <summary>
    /// Outil d'une opération sur le nœud <paramref name="noeud"/> (droit Modifier, classe BROUILLON). Un outil de commande est la déclinaison
    /// d'un outil du devis : même schéma et même exécution, paramétrée par le type de pièce ; la pièce d'un autre type est refusée (TYPE_NON_PERMIS).
    /// </summary>
    private static OutilMcp OutilOperationSur(string nom, string noeud, JsonElement schema, Func<ExecutionOutil, CancellationToken, Task<ReponseInterne>> execution,
        params RouteOutil[] routesSupplementaires) =>
        new(nom, $"mcp_btp.outils.{nom}", schema, "PUT", McpDocumentsBtp.RouteDocument, noeud, ActionsDroits.Modifier, ClasseOutil.Brouillon)
        {
            TypeElement = "document", CleIdentifiant = "ent_id", Execution = execution, Routes = [.. RoutesModification, .. routesSupplementaires],
        };

    private static readonly JsonElement SchemaLigneLibre = SchemaOperation($$"""
        "designation":{"type":"string","maxLength":{{OperationsLignesBtp.DesignationMax}},"description":"Libellé de la ligne (texte brut)"},
        "quantite":{"type":"number","description":"Quantité (1 par défaut)"},
        "unite":{"type":"string","description":"Unité du référentiel des unités (code, ex. M2, ML, U, H, FT) : refus si inconnue"},
        "nature":{"type":"string","description":"Code d'une nature active de la bibliothèque (obligatoire : rentabilité, ordres d'exécution)"},
        "pv":{"type":"number","minimum":0,"description":"Prix de vente unitaire HT fixé"},
        "pa":{"type":"number","minimum":0,"description":"Déboursé unitaire (facultatif ; refusé si le garde-fou COUTS est actif)"},
        "coef_fg":{"type":"number","description":"Coefficient de frais généraux (facultatif ; refusé sous COUTS)"},
        "coef_benef":{"type":"number","description":"Coefficient de bénéfice (facultatif ; refusé sous COUTS)"},
        {{ProprieteTva}}
        """, position: true, "designation", "unite", "nature", "pv");

    private static readonly JsonElement SchemaTitre = SchemaOperation($$"""
        "libelle":{"type":"string","maxLength":{{OperationsLignesBtp.DesignationMax}},"description":"Libellé du titre (texte brut)"},
        {{ProprieteTva}}
        """, position: true, "libelle");

    private static readonly JsonElement SchemaTexte = SchemaOperation($$"""
        "texte":{"type":"string","maxLength":{{OperationsLignesBtp.DesignationMax}},"description":"Texte libre (texte brut), sans prix ; exclusif avec element_id"},
        "element_id":{"type":"integer","description":"Texte de la bibliothèque (élément de type TEXTE actif) ; exclusif avec texte"}
        """, position: true);

    private static readonly JsonElement SchemaPied = SchemaOperation("""
        "element_id":{"type":"integer","description":"Poste de pied de la bibliothèque (élément de type POSTE_PIED actif : remise, prorata, retenue de garantie…) ; jamais de pied libre"},
        "parent_id":{"type":"integer","description":"Section racine dont le pied reçoit le poste ; sans lui, pied du document. Un poste TTC se pose toujours à la racine"},
        "valeur":{"type":"number","minimum":0,"description":"Taux (%), montant ou coefficient du poste, selon son mode ; sans valeur, celle de la bibliothèque"},
        "base_id":{"type":"integer","description":"Sous-total de pied (lig_id) servant de base, pour un poste dont la base est une ligne"}
        """, position: false, "element_id");

    private static readonly JsonElement SchemaOption = SchemaOperation("""
        "lig_id":{"type":"integer","description":"Titre, ouvrage ou ligne de prix (lig_id lu par lire_document ou rendu par un outil d'ajout)"}
        """, position: false, "lig_id");

    private static readonly JsonElement SchemaChoix = SchemaOperation("""
        "lig_id":{"type":"integer","description":"Tranche, ouvrage ou ligne de prix en option ou en variante, la plus haute du bloc (lig_id lu par lire_document : type de prix O ou A)"}
        """, position: false, "lig_id");

    private static readonly JsonElement SchemaPoserMetre = SchemaOperation($$"""
        "lig_id":{"type":"integer","description":"Ligne de prix ou ouvrage (lig_id lu par lire_document ou rendu par un outil d'ajout)"},
        "script":{"type":"string","maxLength":{{OperationsLignesBtp.ScriptMax}},"description":"Script du métré (langage du module Métré : déclarations, instructions, « Renvoyer » = quantité de la ligne)"}
        """, position: false, "lig_id", "script");

    private static readonly JsonElement SchemaRetirerMetre = SchemaOperation("""
        "lig_id":{"type":"integer","description":"Ligne de prix ou ouvrage qui porte un métré (metres de lire_document)"},
        "quantite":{"type":"number","description":"Quantité saisie reprise ; sans elle, la quantité saisie de la ligne est conservée"}
        """, position: false, "lig_id");

    private static readonly JsonElement SchemaTransformer = Schema("""
        {"type":"object","required":["id"],"properties":{"id":{"type":"integer"},
          "choix":{"type":"array","description":"Devis validé seulement : choix des options et variantes, une entrée par unité (type de prix O ou A, la plus haute du bloc) et par ligne de base d'une variante : retenue true (passe en prix vendu) ou false (non reprise). Inutile si le devis n'a ni option ni variante, ou si elles ont été traitées sur le brouillon.",
            "items":{"type":"object","required":["lig_id","retenue"],"properties":{"lig_id":{"type":"integer"},"retenue":{"type":"boolean"}}}}}}
        """);

    private static readonly JsonElement SchemaPrix = SchemaOperation("""
        "lig_id":{"type":"integer","description":"Ligne de prix ou ouvrage (lig_id lu par lire_document ou rendu par un outil d'ajout)"},
        "pv":{"type":"number","minimum":0,"description":"Prix de vente unitaire HT fixé (pose le blocage du prix de vente)"},
        "fixe":{"type":"boolean","description":"false : retour au prix calculé (sans pv) ; true : maintient le prix de vente fixé"},
        "pa":{"type":"number","minimum":0,"description":"Déboursé unitaire d'une ligne de prix (refusé sur un ouvrage et si le garde-fou COUTS est actif)"},
        "coef_fg":{"type":"number","exclusiveMinimum":0,"description":"Coefficient de frais généraux (refusé sous COUTS)"},
        "coef_benef":{"type":"number","exclusiveMinimum":0,"description":"Coefficient de bénéfice (refusé sous COUTS)"}
        """, position: false, "lig_id");

    private static readonly JsonElement SchemaOrdre = Schema("""
        {"type":"object","required":["marche_id"],"properties":{
          "marche_id":{"type":"integer","description":"Marché (mar_id, lire_marche) dont les commandes valables sont filtrées"},
          "service":{"type":"string","description":"Code du service porteur (ex. FAB_METAL, ATELIER : sous-services compris), d'après la nature des éléments"},
          "famille":{"type":"string","description":"Code de famille de bibliothèque (sous-familles comprises) : repli des lignes sans service porteur, ou critère seul"},
          "chapitre":{"type":"string","description":"Texte du libellé (ou numérotation exacte) d'un titre englobant"},
          "etiquette":{"type":"string","description":"Étiquette de la ligne ou d'un titre englobant"},
          "apercu":{"type":"boolean","description":"Vrai : aperçu seul (lignes retenues et écartées avec leur motif), rien n'est créé"} } }
        """);

    private static readonly JsonElement SchemaVentilation = Schema("""
        {"type":"object","required":["id"],"properties":{
          "id":{"type":"integer","description":"Demande d'approvisionnement E_DAP (ent_id)"},
          "proche_mini":{"type":"number","minimum":0,"maximum":100,"description":"Réappro : autres articles du dépôt à au plus ce % au-dessus de leur mini (20 par défaut)"},
          "deposer":{"type":"boolean","description":"Vrai : dépose la ventilation dans la file des propositions (réservations, demande de stock, commandes) ; un humain l'accepte"},
          "jours":{"type":"integer","minimum":1,"maximum":30,"description":"Échéance de la proposition en jours (7 par défaut)"} } }
        """);

    // Outils de proposition (lot 10) : lecture de la cible, puis proposition déposée ; rien n'est exécuté par l'agent.
    private static readonly JsonElement SchemaValidation = Schema("""
        {"type":"object","required":["id"],"properties":{
          "id":{"type":"integer","description":"Pièce à faire valider (ent_id)"},
          "commentaire":{"type":"string","description":"Remarque pour l'humain qui décide"},
          "jours":{"type":"integer","minimum":1,"maximum":30,"description":"Échéance de la proposition en jours (7 par défaut)"} } }
        """);

    private static readonly JsonElement SchemaEnvoi = Schema("""
        {"type":"object","required":["id"],"properties":{
          "id":{"type":"integer","description":"Pièce à envoyer par courriel (ent_id)"},
          "destinataires":{"type":"array","maxItems":20,"items":{"type":"string"},"description":"Adresses ; sans elles, les destinataires par défaut de la pièce"},
          "objet":{"type":"string"},"message":{"type":"string","description":"Texte ajouté avant le modèle du courriel"},
          "jours":{"type":"integer","minimum":1,"maximum":30} } }
        """);

    private static readonly JsonElement SchemaTiersProvisoire = Schema("""
        {"type":"object","required":["raison_sociale"],"properties":{
          "raison_sociale":{"type":"string"},"siret":{"type":"string","description":"14 chiffres"},
          "casquette":{"type":"string","description":"CLIENT, FOURNISSEUR, SOUS_TRAITANT…"},
          "jours":{"type":"integer","minimum":1,"maximum":30} } }
        """);

    private static readonly JsonElement SchemaArticleProvisoire = Schema("""
        {"type":"object","required":["code","libelle","unite"],"properties":{
          "code":{"type":"string","description":"Au plus 30 caractères, ni espace ni « : » ; mis en majuscules"},
          "libelle":{"type":"string"},"unite":{"type":"string","description":"Unité de stock (code du référentiel des unités)"},
          "bib":{"type":"integer","description":"Bibliothèque ; par défaut celle par défaut"},
          "jours":{"type":"integer","minimum":1,"maximum":30} } }
        """);

    /// <summary>Routes d'une modification de lignes : verrou (état, prise, libération), lecture, enregistrement, définition du type, élément, avertissements.</summary>
    private static readonly RouteOutil[] RoutesModification =
    [
        new("GET", McpDocumentsBtp.RouteVerrou), new("POST", McpDocumentsBtp.RouteVerrou), new("DELETE", McpDocumentsBtp.RouteVerrou),
        new("GET", McpDocumentsBtp.RouteDocument), new("PUT", McpDocumentsBtp.RouteDocument), new("GET", McpDocumentsBtp.RouteDefinition),
        new("GET", McpDocumentsBtp.RouteElement), new("GET", McpDocumentsBtp.RouteAvertissements), new("POST", McpDocumentsBtp.RouteAvecContenu),
    ];

    /// <summary>Clés de coûts d'un élément de bibliothèque rendu par la recherche (ElementRechercheDto).</summary>
    private static readonly string[] CoutsBibliotheque = ["pa", "pr", "coef_fg", "coef_benef"];

    /// <summary>Clés de valorisation de l'état du stock (EtatStock, LigneEtatStock) : coûts (PMP, dernier PA).</summary>
    private static readonly string[] CoutsStock = ["valeur", "valeur_unitaire", "pmp", "dernier_pa", "prix_inventaire", "valeur_inventaire"];

    /// <summary>
    /// Outils d'une commande client brouillon (L20, Q18 b) : <c>&lt;outil&gt;_commande</c>, nœud <c>documents/V/V_COMMANDE</c>, droit Modifier.
    /// Lignes, ligne libre, titre, texte, pied, prix et entête ; ni options ni variantes (traitées sur le devis avant la transformation) ;
    /// l'entête d'une commande ne touche jamais le tiers (figé, issu du devis) et n'a pas de durée de validité.
    /// </summary>
    private static readonly OutilMcp[] OutilsCommande = GenererOutilsCommande();

    private static OutilMcp[] GenererOutilsCommande()
    {
        const string type = TypesDocument.VCommande;
        OutilMcp Op(string nom, JsonElement schema, Func<ExecutionOutil, CancellationToken, string, Task<ReponseInterne>> f, params RouteOutil[] routes) =>
            OutilOperationSur(nom + SuffixeCommande, McpDocumentsBtp.NoeudCommande, schema, (x, ct) => f(x, ct, type), routes);
        return
        [
            new("modifier_lignes" + SuffixeCommande, "mcp_btp.outils.modifier_lignes" + SuffixeCommande, SchemaModifierLignesCommande, "PUT", McpDocumentsBtp.RouteDocument,
                McpDocumentsBtp.NoeudCommande, ActionsDroits.Modifier, ClasseOutil.Brouillon)
            {
                TypeElement = "document", CleIdentifiant = "ent_id", Execution = (x, ct) => McpDocumentsBtp.ModifierLignesAsync(x, ct, type), Routes = RoutesModification,
            },
            Op("ajouter_ligne_libre", SchemaLigneLibre, McpDocumentsBtp.AjouterLigneLibreAsync, new RouteOutil("GET", McpDocumentsBtp.RouteUnites), new RouteOutil("GET", McpDocumentsBtp.RouteNatures)),
            Op("ajouter_titre", SchemaTitre, McpDocumentsBtp.AjouterTitreAsync),
            Op("ajouter_texte", SchemaTexte, McpDocumentsBtp.AjouterTexteAsync),
            Op("ajouter_pied", SchemaPied, McpDocumentsBtp.AjouterPiedAsync),
            Op("modifier_prix", SchemaPrix, McpDocumentsBtp.ModifierPrixAsync),
            Op("modifier_entete", SchemaModifierEnteteCommande, McpDocumentsBtp.ModifierEnteteAsync),
            Op("poser_metre", SchemaPoserMetre, McpDocumentsBtp.PoserMetreAsync),
            Op("retirer_metre", SchemaRetirerMetre, McpDocumentsBtp.RetirerMetreAsync),
        ];
    }

    // ------------------------------------------------------------------ situation brouillon (lot 21, A1 / A2 / A7)

    /// <summary>Suffixe des outils d'une situation de travaux brouillon (L21).</summary>
    public const string SuffixeSituation = "_situation";

    private static readonly JsonElement SchemaCreerSituation = Schema("""
        {"type":"object","required":["id"],"properties":{"id":{"type":"integer","description":"Commande client VALIDÉE (ent_id) dont on tire la situation brouillon ; retenues et pieds sont repris de la commande, jamais saisis"}}}
        """);

    private static readonly JsonElement SchemaAvancement = SchemaOperation("""
        "lig_id":{"type":"integer","description":"Ligne d'avancement de la situation (lig_id lu par lire_document : lig_avt_mode renseigné)"},
        "pourcentage":{"type":"number","minimum":0,"description":"Avancement cumulé de la ligne en % du marché (exclusif avec quantite_cumulee)"},
        "quantite_cumulee":{"type":"number","minimum":0,"description":"Quantité cumulée exécutée depuis le début du marché (exclusif avec pourcentage)"}
        """, position: false, "lig_id");

    private static readonly JsonElement SchemaDesignation = SchemaOperation($$"""
        "designation":{"type":"string","maxLength":{{OperationsLignesBtp.DesignationMax}},"description":"Désignation (objet) de la situation, texte brut"}
        """, position: false, "designation");

    /// <summary>
    /// Outils d'une situation de travaux brouillon (L21) : création depuis une commande validée, avancement d'une ligne (% ou quantité cumulée,
    /// jamais un prix), désignation, texte. Nœud <c>documents/V/V_SITUATION</c> ; aucune route de validation.
    /// </summary>
    private static readonly OutilMcp[] OutilsSituation =
    [
        new("creer" + SuffixeSituation, "mcp_btp.outils.creer" + SuffixeSituation, SchemaCreerSituation, "POST", McpDocumentsBtp.RouteTransformer, McpDocumentsBtp.NoeudSituation,
            ActionsDroits.Creer, ClasseOutil.Brouillon)
        {
            TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpDocumentsBtp.CreerSituationAsync,
            Routes = [new("GET", McpDocumentsBtp.RouteDocument), new("GET", McpDocumentsBtp.RouteDefinition), new("GET", McpDocumentsBtp.RouteAvertissements)],
        },
        OutilOperationSur("saisir_avancement" + SuffixeSituation, McpDocumentsBtp.NoeudSituation, SchemaAvancement, (x, ct) => McpDocumentsBtp.SaisirAvancementAsync(x, ct)),
        OutilOperationSur("modifier_designation" + SuffixeSituation, McpDocumentsBtp.NoeudSituation, SchemaDesignation, (x, ct) => McpDocumentsBtp.ModifierDesignationAsync(x, ct)),
        OutilOperationSur("ajouter_texte" + SuffixeSituation, McpDocumentsBtp.NoeudSituation, SchemaTexte, (x, ct) => McpDocumentsBtp.AjouterTexteAsync(x, ct, TypesDocument.VSituation)),
    ];

    // ------------------------------------------------------------------ facture brouillon (lot 22, A3 / A7 / A8)

    /// <summary>Suffixe des outils d'une facture (d'avancement) brouillon (L22).</summary>
    public const string SuffixeFacture = "_facture";

    private static readonly JsonElement SchemaCreerFacture = Schema("""
        {"type":"object","required":["id"],"properties":{"id":{"type":"integer","description":"Commande client ou situation de travaux VALIDÉE (ent_id) dont on tire la facture brouillon ; jamais un brouillon, jamais de facture sans origine"}}}
        """);

    /// <summary>
    /// Outils d'une facture d'avancement brouillon (L22) : création depuis une commande ou une situation validée, avancement d'une ligne (% ou
    /// quantité cumulée, jamais un prix), désignation, texte. Nœud <c>documents/V/V_FACTURE_AVT</c> ; aucune route de validation.
    /// </summary>
    private static readonly OutilMcp[] OutilsFacture =
    [
        new("creer" + SuffixeFacture, "mcp_btp.outils.creer" + SuffixeFacture, SchemaCreerFacture, "POST", McpDocumentsBtp.RouteTransformer, McpDocumentsBtp.NoeudFacture,
            ActionsDroits.Creer, ClasseOutil.Brouillon)
        {
            TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpDocumentsBtp.CreerFactureAsync,
            Routes = [new("GET", McpDocumentsBtp.RouteDocument), new("GET", McpDocumentsBtp.RouteDefinition), new("GET", McpDocumentsBtp.RouteAvertissements)],
        },
        OutilOperationSur("saisir_avancement" + SuffixeFacture, McpDocumentsBtp.NoeudFacture, SchemaAvancement, (x, ct) => McpDocumentsBtp.SaisirAvancementAsync(x, ct, TypesDocument.VFactureAvt)),
        OutilOperationSur("modifier_designation" + SuffixeFacture, McpDocumentsBtp.NoeudFacture, SchemaDesignation, (x, ct) => McpDocumentsBtp.ModifierDesignationAsync(x, ct, TypesDocument.VFactureAvt)),
        OutilOperationSur("ajouter_texte" + SuffixeFacture, McpDocumentsBtp.NoeudFacture, SchemaTexte, (x, ct) => McpDocumentsBtp.AjouterTexteAsync(x, ct, TypesDocument.VFactureAvt)),
    ];

    // ------------------------------------------------------------------ avoir brouillon (lot 23, A4 / A7 / A8)

    /// <summary>Suffixe des outils d'un avoir brouillon (L23).</summary>
    public const string SuffixeAvoir = "_avoir";

    private static readonly JsonElement SchemaCreerAvoir = Schema($$"""
        {"type":"object","required":["id","motif"],"properties":{
          "id":{"type":"integer","description":"Facture client VALIDÉE (ent_id) dont on tire l'avoir brouillon ; jamais un brouillon"},
          "motif":{"type":"string","maxLength":{{OperationsLignesBtp.DesignationMax}},"description":"Motif de l'avoir (obligatoire, texte brut) : il devient l'objet de l'avoir"},
          "lignes":{"type":"array","description":"Avoir partiel : lignes de prix reprises avec leur quantité ; sans lignes, avoir total (reliquat de la facture)","items":{"type":"object","required":["lig_id","quantite"],"properties":{
            "lig_id":{"type":"integer","description":"Ligne de prix de la facture (lire_document)"},
            "quantite":{"type":"number","exclusiveMinimum":0,"description":"Quantité créditée"} } } } } }
        """);

    private static readonly JsonElement SchemaQuantiteAvoir = SchemaOperation("""
        "lig_id":{"type":"integer","description":"Ligne de prix de l'avoir (lire_document)"},
        "quantite":{"type":"number","exclusiveMinimum":0,"description":"Nouvelle quantité créditée (le serveur refuse au-delà du reliquat de la facture), jamais un prix"}
        """, position: false, "lig_id", "quantite");

    /// <summary>
    /// Outils d'un avoir brouillon (L23) : création depuis une facture validée avec motif obligatoire, quantité d'une ligne, désignation, texte, jamais
    /// de prix. Nœud <c>documents/V/V_AVOIR</c> ; aucune route de validation.
    /// </summary>
    private static readonly OutilMcp[] OutilsAvoir =
    [
        new("creer" + SuffixeAvoir, "mcp_btp.outils.creer" + SuffixeAvoir, SchemaCreerAvoir, "POST", McpDocumentsBtp.RouteTransformer, McpDocumentsBtp.NoeudAvoir,
            ActionsDroits.Creer, ClasseOutil.Brouillon)
        {
            TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpDocumentsBtp.CreerAvoirAsync,
            Routes = [.. RoutesModification],
        },
        OutilOperationSur("modifier_quantite" + SuffixeAvoir, McpDocumentsBtp.NoeudAvoir, SchemaQuantiteAvoir, (x, ct) => McpDocumentsBtp.ModifierQuantiteAsync(x, ct)),
        OutilOperationSur("modifier_designation" + SuffixeAvoir, McpDocumentsBtp.NoeudAvoir, SchemaDesignation, (x, ct) => McpDocumentsBtp.ModifierDesignationAsync(x, ct, TypesDocument.VAvoir)),
        OutilOperationSur("ajouter_texte" + SuffixeAvoir, McpDocumentsBtp.NoeudAvoir, SchemaTexte, (x, ct) => McpDocumentsBtp.AjouterTexteAsync(x, ct, TypesDocument.VAvoir)),
    ];

    public override IReadOnlyList<OutilMcp> Outils { get; } =
    [
        new("rechercher", "mcp_btp.outils.rechercher", SchemaRechercher, "POST", "/api/listes/lot", "listes", ActionsDroits.Consulter, ClasseOutil.Lecture)
        {
            ParametreLimite = "taille", LimiteMax = TaillePageMax, CleListe = "lignes", TypeElement = "liste", CleIdentifiant = "_id",
        },
        // Lot 7 : pièce d'achat sous COUTS, prix et montants retirés (outil composé : type de la pièce lu).
        new("lire_document", "mcp_btp.outils.lire_document", SchemaId, "GET", McpDocumentsBtp.RouteDocument, "documents", ActionsDroits.Consulter, ClasseOutil.Lecture)
        {
            TypeElement = "document", Routes = [new("GET", McpDocumentsBtp.RouteTypes), new("GET", McpDocumentsBtp.RouteDefinition)], Execution = McpDocumentsBtp.LireDocumentAsync,
        },
        new("lire_marche", "mcp_btp.outils.lire_marche", SchemaId, "GET", $"/api/fiches/{TypesFiche.Marche}/{{id}}", $"fiches/{TypesFiche.Marche}",
            ActionsDroits.Consulter, ClasseOutil.Lecture) { TypeElement = $"fiche/{TypesFiche.Marche}", CleIdentifiant = "id" },
        new("lire_chantier", "mcp_btp.outils.lire_chantier", SchemaId, "GET", $"/api/fiches/{TypesFiche.Chantier}/{{id}}", $"fiches/{TypesFiche.Chantier}",
            ActionsDroits.Consulter, ClasseOutil.Lecture) { TypeElement = $"fiche/{TypesFiche.Chantier}", CleIdentifiant = "id" },
        // Lot 14 : fiches par type (nœud exact), garde-fous propres à chaque outil ; les pièces d'un chantier / affaire / tiers passent par rechercher + vue filtrée.
        new("lire_tiers", "mcp_btp.outils.lire_tiers", SchemaId, "GET", $"/api/fiches/{TypesFiche.Personne}/{{id}}", $"fiches/{TypesFiche.Personne}",
            ActionsDroits.Consulter, ClasseOutil.Lecture)
        {
            TypeElement = $"fiche/{TypesFiche.Personne}", CleIdentifiant = "id", Execution = LireTiersAsync, Routes = [new("GET", McpPropositionsBtp.RouteDesignation)],
            ClesSensibles = new Dictionary<string, IReadOnlyList<string>> { [GardeFou.Tiers] = ChampsTiersSensibles, [GardeFou.Rgpd] = ChampsTiersSensibles },
        },
        new("lire_affaire", "mcp_btp.outils.lire_affaire", SchemaId, "GET", $"/api/fiches/{TypesFiche.Affaire}/{{id}}", $"fiches/{TypesFiche.Affaire}",
            ActionsDroits.Consulter, ClasseOutil.Lecture) { TypeElement = $"fiche/{TypesFiche.Affaire}", CleIdentifiant = "id" },
        new("lire_element", "mcp_btp.outils.lire_element", SchemaId, "GET", $"/api/fiches/{TypesFiche.Element}/{{id}}", $"fiches/{TypesFiche.Element}",
            ActionsDroits.Consulter, ClasseOutil.Lecture)
        {
            TypeElement = $"fiche/{TypesFiche.Element}", CleIdentifiant = "id", Execution = LireElementAsync,
            ClesSensibles = new Dictionary<string, IReadOnlyList<string>> { [GardeFou.Couts] = ChampsElementCouts },
        },
        new("rechercher_bibliotheque", "mcp_btp.outils.rechercher_bibliotheque", SchemaBibliotheque, "GET", "/api/bibliotheque/elements", "bibliotheque",
            ActionsDroits.Consulter, ClasseOutil.Lecture)
        {
            CleListe = "elements", TypeElement = TypesFiche.Element, CleIdentifiant = "id", Execution = RechercherBibliothequeAsync,
            ClesSensibles = new Dictionary<string, IReadOnlyList<string>> { [GardeFou.Couts] = CoutsBibliotheque },
        },
        // Lot 13 : vues de liste visibles du délégant (règle du module Liste), filtrées par contexte.
        new("lister_vues", "mcp_btp.outils.lister_vues", SchemaVues, "GET", "/api/listes/vues", "listes", ActionsDroits.Consulter, ClasseOutil.Lecture)
        {
            TypeElement = "vue_liste", CleIdentifiant = "vli_id",
        },
        new("lire_stock", "mcp_btp.outils.lire_stock", SchemaStock, "GET", "/api/stock/lieux/{lieu}/etat", "stock", ActionsDroits.Consulter, ClasseOutil.Lecture)
        {
            CleListe = "lignes", TypeElement = "stock", CleIdentifiant = "ele_id",
            ClesSensibles = new Dictionary<string, IReadOnlyList<string>> { [GardeFou.Couts] = CoutsStock },
        },
        new("lister_modeles", "mcp_btp.outils.lister_modeles", SchemaVide, "GET", "/api/modeles-document", "documents", ActionsDroits.Consulter, ClasseOutil.Lecture)
        {
            TypeElement = "modele_document", CleIdentifiant = "code",
        },
        new("designer_tiers", "mcp_btp.outils.designer_tiers", SchemaTiers, "GET", "/api/designation/tiers", "documents", ActionsDroits.Consulter, ClasseOutil.Lecture)
        {
            ParametreLimite = "limite", LimiteMax = DesignationTiersBtp.LimiteMax, TypeElement = $"fiche/{TypesFiche.Personne}", CleIdentifiant = "per_id",
        },
        // Lot 7 : écritures des devis, toujours en brouillon (outils composés, McpDocumentsBtp ; liste blanche = leurs routes d'écriture).
        new("creer_devis", "mcp_btp.outils.creer_devis", SchemaCreerDevis, "POST", McpDocumentsBtp.RouteAvecContenu, McpDocumentsBtp.NoeudDevis,
            ActionsDroits.Creer, ClasseOutil.Brouillon)
        {
            TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpDocumentsBtp.CreerDevisAsync,
            Routes = [new("POST", McpDocumentsBtp.RouteCopie), .. RoutesModification],
        },
        new("modifier_lignes", "mcp_btp.outils.modifier_lignes", SchemaModifierLignes, "PUT", McpDocumentsBtp.RouteDocument, McpDocumentsBtp.NoeudDevis,
            ActionsDroits.Modifier, ClasseOutil.Brouillon)
        {
            TypeElement = "document", CleIdentifiant = "ent_id", Execution = (x, ct) => McpDocumentsBtp.ModifierLignesAsync(x, ct), Routes = RoutesModification,
        },
        // Lot 6 (plans/mcp-complements.md) : ligne libre à prix de vente fixé ; unités et natures lues par leurs routes de référentiel.
        OutilOperation("ajouter_ligne_libre", SchemaLigneLibre, (x, ct) => McpDocumentsBtp.AjouterLigneLibreAsync(x, ct),
            new RouteOutil("GET", McpDocumentsBtp.RouteUnites), new RouteOutil("GET", McpDocumentsBtp.RouteNatures)),
        // Lot 7 (plans/mcp-complements.md) : titre ou sous-titre, TVA facultative portée par le titre.
        OutilOperation("ajouter_titre", SchemaTitre, (x, ct) => McpDocumentsBtp.AjouterTitreAsync(x, ct)),
        // Lot 8 : ligne de texte libre ou de bibliothèque (TEXTE) ; l'élément est lu par la route déjà déclarée de la modification de lignes.
        OutilOperation("ajouter_texte", SchemaTexte, (x, ct) => McpDocumentsBtp.AjouterTexteAsync(x, ct)),
        // Lot 9 : poste de pied de bibliothèque (remise, prorata, retenue) en pied du document ou d'une section, valeur modifiable (L9).
        OutilOperation("ajouter_pied", SchemaPied, (x, ct) => McpDocumentsBtp.AjouterPiedAsync(x, ct)),
        // Lot 10 : prix de vente fixé ou calculé, déboursé et coefficients (refusés sous COUTS).
        OutilOperation("modifier_prix", SchemaPrix, (x, ct) => McpDocumentsBtp.ModifierPrixAsync(x, ct)),
        // Lot 12 : entête (liste fermée), tiers jamais modifié.
        OutilOperation("modifier_entete", SchemaModifierEntete, (x, ct) => McpDocumentsBtp.ModifierEnteteAsync(x, ct)),
        // Lot 16 : option (type de prix « O » de la ligne ou du titre) posée ou retirée.
        OutilOperation("marquer_option", SchemaOption, McpDocumentsBtp.MarquerOptionAsync),
        OutilOperation("demarquer_option", SchemaOption, McpDocumentsBtp.DemarquerOptionAsync),
        // Lot 17 : choix des options et variantes (retenue = prix vendu, écartée = retirée) ; débloque transformer.
        OutilOperation("retenir_option", SchemaChoix, McpDocumentsBtp.RetenirOptionAsync),
        OutilOperation("ecarter_option", SchemaChoix, McpDocumentsBtp.EcarterOptionAsync),
        OutilOperation("choisir_variante", SchemaChoix, McpDocumentsBtp.ChoisirVarianteAsync),
        // Lot 18 : métré en script d'une ligne de prix (évalué et refusé s'il est invalide par le moteur du serveur) ; retour à la quantité saisie.
        OutilOperation("poser_metre", SchemaPoserMetre, (x, ct) => McpDocumentsBtp.PoserMetreAsync(x, ct)),
        OutilOperation("retirer_metre", SchemaRetirerMetre, (x, ct) => McpDocumentsBtp.RetirerMetreAsync(x, ct)),
        // Lot 20 : mêmes outils pour une commande client brouillon (nœud exact V_COMMANDE), générés depuis les définitions du devis.
        .. OutilsCommande,
        // Lot 21 : situation brouillon depuis une commande validée (A1, A2, A7, A8).
        .. OutilsSituation,
        // Lot 22 : facture brouillon depuis une commande ou une situation validée (A3, A7, A8).
        .. OutilsFacture,
        // Lot 23 : avoir brouillon depuis une facture validée (A4, A7, A8).
        .. OutilsAvoir,
        // Lot 11 : suppression d'un brouillon de l'agent ; garde côté serveur (DELETE de la liste blanche), proposition sinon.
        new("supprimer_brouillon", "mcp_btp.outils.supprimer_brouillon", SchemaId, "DELETE", McpDocumentsBtp.RouteDocument, McpDocumentsBtp.NoeudDevis,
            ActionsDroits.Supprimer, ClasseOutil.Brouillon)
        {
            TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpDocumentsBtp.SupprimerBrouillonAsync,
            Routes = [new("GET", McpDocumentsBtp.RouteDocument), new("GET", McpDocumentsBtp.RouteTypes)],
        },
        new("transformer", "mcp_btp.outils.transformer", SchemaTransformer, "POST", McpDocumentsBtp.RouteTransformer, McpDocumentsBtp.NoeudCommande,
            ActionsDroits.Creer, ClasseOutil.Brouillon)
        {
            TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpDocumentsBtp.TransformerAsync,
            Routes = [new("GET", McpDocumentsBtp.RouteDocument), new("GET", McpDocumentsBtp.RouteDefinition), new("GET", McpDocumentsBtp.RouteAvertissements)],
        },
        // Lot 9 : ordres d'exécution filtrés et demandes d'appro (McpExecutionBtp) ; écritures par les seules routes de la liste blanche du lot 7.
        new("preparer_ordre_execution", "mcp_btp.outils.preparer_ordre_execution", SchemaOrdre, "POST", McpDocumentsBtp.RouteTransformer, McpExecutionBtp.NoeudOrdre,
            ActionsDroits.Creer, ClasseOutil.Brouillon)
        {
            CleListe = "ordres", TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpExecutionBtp.PreparerOrdreAsync,
            Routes = [new("GET", McpExecutionBtp.RouteSelection), new("GET", McpDocumentsBtp.RouteDefinition), new("GET", McpDocumentsBtp.RouteAvertissements)],
        },
        new("preparer_demandes_appro", "mcp_btp.outils.preparer_demandes_appro", SchemaId, "POST", McpDocumentsBtp.RouteTransformer, McpExecutionBtp.NoeudDemande,
            ActionsDroits.Creer, ClasseOutil.Brouillon)
        {
            TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpExecutionBtp.PreparerDemandesAsync,
            Routes =
            [
                new("GET", McpDocumentsBtp.RouteDocument), new("GET", McpDocumentsBtp.RouteDefinition), new("GET", McpExecutionBtp.RouteUnitesStock),
                new("GET", McpDocumentsBtp.RouteVerrou), new("POST", McpDocumentsBtp.RouteVerrou), new("DELETE", McpDocumentsBtp.RouteVerrou),
                new("PUT", McpDocumentsBtp.RouteDocument), new("GET", McpDocumentsBtp.RouteAvertissements),
            ],
        },
        // Ventilation lue (Q10), et déposée dans la file des propositions sur demande (lot 10) : pièces créées par l'humain qui accepte.
        new("proposer_ventilation", "mcp_btp.outils.proposer_ventilation", SchemaVentilation, "GET", McpExecutionBtp.RouteVentilation, "stock",
            ActionsDroits.Consulter, ClasseOutil.Lecture) { TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpPropositionsBtp.ProposerVentilationAsync },
        // Lot 10 : outils de proposition (lectures seules ; l'action est exécutée par l'humain qui accepte, sous son identité).
        new("proposer_validation", "mcp_btp.outils.proposer_validation", SchemaValidation, "GET", McpDocumentsBtp.RouteDocument, "documents",
            ActionsDroits.Consulter, ClasseOutil.Proposition)
        {
            TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpPropositionsBtp.ProposerValidationAsync,
            Routes = [new("GET", McpDocumentsBtp.RouteTypes), new("GET", McpDocumentsBtp.RouteAvertissements)],
        },
        new("proposer_envoi", "mcp_btp.outils.proposer_envoi", SchemaEnvoi, "GET", McpDocumentsBtp.RouteDocument, "documents", ActionsDroits.Consulter,
            ClasseOutil.Proposition)
        {
            Envoi = true, TypeElement = "document", CleIdentifiant = "ent_id", Execution = McpPropositionsBtp.ProposerEnvoiAsync,
            Routes = [new("GET", McpDocumentsBtp.RouteTypes)],
        },
        new("proposer_tiers", "mcp_btp.outils.proposer_tiers", SchemaTiersProvisoire, "GET", McpPropositionsBtp.RouteDesignation, "documents",
            ActionsDroits.Consulter, ClasseOutil.Proposition) { TypeElement = $"fiche/{TypesFiche.Personne}", Execution = McpPropositionsBtp.ProposerTiersAsync },
        // Lot 15 : article provisoire (code, libellé, unité) ; les éléments voisins sont lus par la recherche de bibliothèque.
        new("proposer_article", "mcp_btp.outils.proposer_article", SchemaArticleProvisoire, "GET", McpPropositionsBtp.RouteElements, "bibliotheque",
            ActionsDroits.Consulter, ClasseOutil.Proposition) { TypeElement = $"fiche/{TypesFiche.Element}", Execution = McpPropositionsBtp.ProposerArticleAsync },
    ];

    /// <summary>Exécuteurs des propositions acceptées (lot 10) : sous l'identité de l'humain, par les services des routes existantes.</summary>
    public override IReadOnlyList<ExecuteurProposition> Executeurs => McpPropositionsBtp.Executeurs;

    /// <summary>Écran de la proposition (lot 11), ouvert avec la session de l'application.</summary>
    public override string? AdresseProposition(long id) => AdressesApp.UrlProposition(id);

    /// <summary>Consentement OAuth des clients distants (lot 12) : page /agents/autoriser du client web.</summary>
    public override string? AdresseConsentement => AdressesApp.UrlAutorisationAgent;

    /// <summary>
    /// Nœuds retenus par garde-fou actif (ANALYSE-MODULE-MCP.md § 5.2) : l'agent n'y a aucune action (lecture comprise ;
    /// choix du lot 2 confirmé au lot 6 : les écritures aussi). Un tiers se désigne par <c>designer_tiers</c>.
    /// </summary>
    public override IReadOnlyDictionary<string, IReadOnlyList<string>> NoeudsRetenus { get; } = new Dictionary<string, IReadOnlyList<string>>
    {
        [GardeFou.Tiers] = ["annuaire", $"fiches/{TypesFiche.Personne}", $"fiches/{TypesFiche.Individu}"],
        [GardeFou.Salaries] = [$"fiches/{TypesFiche.Salarie}", "ressources"],
        // Pointage (et sa liste des repas, pointage/repas) : nominatif.
        [GardeFou.Paie] = ["pointage", SpecialisationListeBtp.NoeudRepas],
        [GardeFou.CrmNotes] = ["crm"],
        [GardeFou.Couts] = [SpecialisationRentabiliteBtp.NoeudCouts],
    };

    /// <summary>
    /// Nœuds retenus en écriture seule (lot 24, A6 corrigé) : FACTURATION retire l'écriture de la chaîne aval (situations,
    /// factures d'avancement, avoirs ; les propositions de validation sont refusées par l'outil) mais garde la lecture.
    /// </summary>
    public override IReadOnlyDictionary<string, IReadOnlyList<string>> NoeudsRetenusEcriture { get; } = new Dictionary<string, IReadOnlyList<string>>
    {
        [GardeFou.Facturation] = [McpDocumentsBtp.NoeudSituation, McpDocumentsBtp.NoeudFacture, McpDocumentsBtp.NoeudAvoir],
    };

    /// <summary>Données personnelles d'un individu (individu, DDL du module Annuaire) : nom, naissance, commentaire…</summary>
    private static readonly string[] IndividuPersonnel =
        ["ind_civilite", "ind_nom", "ind_prenom", "ind_date_naissance", "ind_commentaire", "ind_proprietes", "ind_utilisateur", "ind_image_ged"];

    /// <summary>Colonnes de la fiche salarié (db/120) hors désignation (sal_id, sal_code, sal_poste, sal_qualification, sal_service, sal_type_mo, sal_actif).</summary>
    private static readonly string[] SalariePersonnel =
    [
        "sal_nom", "sal_prenom", "sal_adresse", "sal_code_postal", "sal_ville", "sal_date_naissance", "sal_num_secu", "sal_email", "sal_email_perso",
        "sal_telephone", "sal_telephone_perso", "sal_contact_nom", "sal_contact_telephone", "sal_note_perso", "sal_commentaire", "sal_proprietes",
        "sal_matricule", "sal_matricule_paie", "sal_date_entree", "sal_date_sortie", "sal_statut", "sal_ind_id", "sal_cha_dotation_id", "sal_agence",
        "sal_agence_per_id", "sal_cal_id", "sal_usage", "sal_heures_mois", "sal_salaire", "sal_cout_horaire", "sal_ppf_id",
    ];

    /// <summary>
    /// Clés retirées de toutes les réponses par garde-fou actif (noms de colonnes du DDL) ; défense en profondeur en plus
    /// des nœuds retenus (un oubli de route ne suffit pas à faire fuir un champ).
    /// </summary>
    public override IReadOnlyDictionary<string, IReadOnlyList<string>> ClesSensibles { get; } = new Dictionary<string, IReadOnlyList<string>>
    {
        // Annuaire (070, 071…) : IBAN / BIC, coordonnées, notes, encours ; individus ; contacts et adresses figés des pièces.
        [GardeFou.Tiers] =
        [
            "per_iban", "per_bic", "per_commentaire", "per_rel_commentaire", "per_cli_encours_max", "per_proprietes",
            "coo_valeur", "coo_ligne1", "coo_ligne2", "coo_ligne3", "coo_code_postal", "coo_ville", "coo_pays",
            "uco_libelle", "rat_commentaire", "ent_contact_client", "ent_contact_payeur", "ent_adresse_facturation", "ent_adresse_livraison",
            .. IndividuPersonnel,
        ],
        [GardeFou.Salaries] = [.. SalariePersonnel, .. IndividuPersonnel],
        [GardeFou.Paie] = ["sal_salaire", "sal_cout_horaire", "sal_heures_mois", "sal_matricule_paie", "sal_ppf_id"],
        // Prix d'achat et de revient, coefficients (lignes de pièces, éléments de bibliothèque, tarifs fournisseurs, coût MO).
        [GardeFou.Couts] =
        [
            "lig_pa", "lig_pr", "lig_montant_pa", "lig_montant_pr", "lig_coef_fg", "lig_coef_benef",
            "ele_pa_fixe", "ele_dernier_pa", "ele_pmp", "ele_pa", "ele_coef_fg", "ele_pr", "ele_coef_benef", "tfo_prix", "sal_cout_horaire",
        ],
    };

    /// <summary>Contenus libres (saisis par un tiers ou recopiés d'un courriel, d'un PDF) : balisés contenu_non_fiable.</summary>
    public override IReadOnlyList<string> ClesNonFiables { get; } = ["proprietes", "ent_proprietes", "lig_proprietes", "commentaire", "ele_commentaire_prix"];

    public override Dictionnaire? Textes { get; } = LireTextes();

    private static Dictionnaire LireTextes()
    {
        using var flux = typeof(SpecialisationMcpBtp).Assembly.GetManifestResourceStream("LogiBTP.Api.Btp.McpTextes.json")
            ?? throw new InvalidOperationException("MCP : dictionnaire McpTextes.json absent de l'assemblage");
        using var lecteur = new StreamReader(flux);
        return Dictionnaire.Lire(lecteur.ReadToEnd());
    }

    [GeneratedRegex("^[VATSE]_")]
    private static partial Regex TypeDocument();

    /// <summary>Types d'élément des listes ouverts par une fiche (ficheDeLigne du client).</summary>
    private static readonly HashSet<string> TypesFicheListe =
        [TypesFiche.Salarie, TypesFiche.Materiel, TypesFiche.Element, TypesFiche.Personne, TypesFiche.Individu,
         TypesFiche.Projet, TypesFiche.Affaire, TypesFiche.Chantier, TypesFiche.Marche];

    private static string? Texte(JsonNode? n) => n is JsonValue v ? (v.TryGetValue<string>(out var s) ? s : v.ToJsonString()) : null;

    /// <summary>Adresse d'un élément d'une ligne de liste (même règle que urlElement du client pour les documents et les fiches).</summary>
    public static string? AdresseElement(string? type, string? id)
    {
        if (string.IsNullOrEmpty(type) || string.IsNullOrEmpty(id)) return null;
        if (TypeDocument().IsMatch(type) && long.TryParse(id, out var ent)) return AdressesApp.UrlDocument(ent);
        if (type == "interim") type = TypesFiche.Salarie;
        return TypesFicheListe.Contains(type) ? AdressesApp.UrlFiche(type, id) : null;
    }

    public override string? Adresse(OutilMcp outil, JsonObject element) => outil.Nom switch
    {
        "rechercher" => AdresseElement(Texte(element["_type"]), Texte(element["_id"])),
        "lire_document" => element["document"]?["ent_id"] is { } ent && long.TryParse(Texte(ent), out var id) ? AdressesApp.UrlDocument(id) : null,
        "creer_devis" or "modifier_lignes" or "transformer" or "creer_situation" or "creer_facture" or "creer_avoir" or "preparer_ordre_execution" or "preparer_demandes_appro" or "proposer_ventilation"
            or "proposer_validation" or "proposer_envoi" => long.TryParse(Texte(element["ent_id"]), out var p) && p > 0 ? AdressesApp.UrlDocument(p) : null,
        "lire_marche" => Texte(element["id"]) is { Length: > 0 } m ? AdressesApp.UrlFiche(TypesFiche.Marche, m) : null,
        "lire_chantier" => Texte(element["id"]) is { Length: > 0 } c ? AdressesApp.UrlFiche(TypesFiche.Chantier, c) : null,
        "lire_tiers" => Texte(element["id"]) is { Length: > 0 } t ? AdressesApp.UrlFiche(TypesFiche.Personne, t) : null,
        "lire_affaire" => Texte(element["id"]) is { Length: > 0 } af ? AdressesApp.UrlFiche(TypesFiche.Affaire, af) : null,
        "lire_element" => Texte(element["id"]) is { Length: > 0 } el ? AdressesApp.UrlFiche(TypesFiche.Element, el) : null,
        "rechercher_bibliotheque" => Texte(element["id"]) is { Length: > 0 } e ? AdressesApp.UrlFiche(TypesFiche.Element, e) : null,
        "lire_stock" => Texte(element["ele_id"]) is { Length: > 0 } a ? AdressesApp.UrlFiche(TypesFiche.Element, a) : null,
        "designer_tiers" => Texte(element["per_id"]) is { Length: > 0 } p ? AdressesApp.UrlFiche(TypesFiche.Personne, p) : null,
        _ => null,
    };
}
