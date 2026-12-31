using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Bibliotheque.Web;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Mcp.Web;
using LogiBTP.Socle;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Outils d'écriture des devis pour les agents IA (module MCP, lot 7 ; ANALYSE-MODULE-MCP.md § 7.1 ;
/// plans/mcp-audit-routes.md, points du lot 7). Chaque outil enchaîne des routes /api existantes avec le jeton délégué
/// (droits de l'agent, unité d'écriture, recalcul du serveur) ; aucune règle de calcul ici :
/// <list type="bullet">
/// <item><c>creer_devis</c> : copie d'un devis (<c>POST /api/documents/{id}/copie</c>) ou création avec contenu depuis un modèle
/// de saisie (<c>POST /api/documents/avec-contenu</c>), tiers désigné (outil <c>designer_tiers</c>), objet, opérations de lignes ;
/// copie vers un autre tiers que celui du devis source : création avec le contenu du devis (le tiers d'une copie est figé) ;</item>
/// <item><c>modifier_lignes</c> : verrou pris (refus si la pièce est ouverte, même par le délégant), document lu, opérations
/// (<see cref="OperationsLignesBtp"/>), <c>PUT</c> complet avec l'empreinte de version lue (409 si modifiée entre-temps),
/// verrou rendu ; statut, numéro, indice et verrouillage contrôlés inchangés ;</item>
/// <item><c>transformer</c> : devis → commande client (brouillon) seulement, jamais une règle avec un type intermédiaire
/// validé d'office (devis → facture) ;</item>
/// <item><c>lire_document</c> : pièce lue ; garde-fou COUTS actif : prix et montants d'une pièce d'achat ou de
/// sous-traitance retirés (son prix est un coût).</item>
/// </list>
/// Réponse : identifiant, numéro, statut, version, totaux recalculés par le serveur, avertissements, lignes résumées ;
/// le module ajoute l'adresse absolue de la pièce.
/// </summary>
public static class McpDocumentsBtp
{
    public const string RouteDocument = "/api/documents/{id}";
    public const string RouteVerrou = "/api/documents/{id}/verrou";
    public const string RouteCopie = "/api/documents/{id}/copie";
    public const string RouteAvecContenu = "/api/documents/avec-contenu";
    public const string RouteTransformer = "/api/documents/{id}/transformer";
    public const string RouteAvertissements = "/api/documents/{id}/avertissements";
    public const string RouteDefinition = "/api/types-document/{code}/definition";
    public const string RouteTypes = "/api/types-document";
    public const string RouteModeles = "/api/modeles-document";
    public const string RouteElement = "/api/bibliotheque/elements/{id}";
    public const string RouteUnites = "/api/unites";
    public const string RouteNatures = "/api/bibliotheque/natures";

    /// <summary>Nœuds de droits des outils (type exact : le classement ne dépend pas d'un droit sur un autre type).</summary>
    public static readonly string NoeudDevis = FamillesDocument.NoeudDroits(FamillesDocument.Vente, TypesDocument.VDevis);
    public static readonly string NoeudCommande = FamillesDocument.NoeudDroits(FamillesDocument.Vente, TypesDocument.VCommande);
    public static readonly string NoeudSituation = FamillesDocument.NoeudDroits(FamillesDocument.Vente, TypesDocument.VSituation);
    public static readonly string NoeudAvoir = FamillesDocument.NoeudDroits(FamillesDocument.Vente, TypesDocument.VAvoir);
    public static readonly string NoeudFacture = FamillesDocument.NoeudDroits(FamillesDocument.Vente, TypesDocument.VFactureAvt);

    /// <summary>Type de la chaîne aval (situation, facture d'avancement, avoir) : garde-fou FACTURATION.</summary>
    public static bool EstChaineAval(string? code) => code is TypesDocument.VSituation or TypesDocument.VFactureAvt or TypesDocument.VAvoir;

    private static readonly JsonSerializerOptions Json = OperationsLignesBtp.Json;

    /// <summary>Réponse d'erreur d'une route intermédiaire : rendue telle quelle à l'agent.</summary>
    internal sealed class EchecAppel(ReponseInterne reponse) : Exception($"HTTP {reponse.Statut}")
    {
        public ReponseInterne Reponse { get; } = reponse;
    }

    internal static string Chemin(string gabarit, object valeur, string? requete = null) =>
        gabarit.Replace("{id}", Uri.EscapeDataString(Convert.ToString(valeur, System.Globalization.CultureInfo.InvariantCulture)!))
            .Replace("{code}", Uri.EscapeDataString(Convert.ToString(valeur, System.Globalization.CultureInfo.InvariantCulture)!)) + (requete is null ? "" : "?" + requete);

    internal static async Task<JsonNode?> AppelAsync(ExecutionOutil x, string methode, string chemin, JsonNode? corps, CancellationToken ct)
    {
        var r = await x.EnvoyerAsync(methode, chemin, corps, ct);
        if (r.Statut >= 400) throw new EchecAppel(r);
        return string.IsNullOrWhiteSpace(r.Corps) ? null : JsonNode.Parse(r.Corps);
    }

    internal static async Task<T> LireAsync<T>(ExecutionOutil x, string chemin, CancellationToken ct) =>
        (await AppelAsync(x, "GET", chemin, null, ct)).Deserialize<T>(Json) ?? throw new EchecAppel(new ReponseInterne(404, ""));

    private static ReponseInterne Erreur(ErreurOutilMcp e)
    {
        var o = new JsonObject { ["code"] = e.Code, ["message"] = e.Message };
        if (e.Details is not null) o["details"] = e.Details.DeepClone();
        return new ReponseInterne(e.Statut, o.ToJsonString());
    }

    /// <summary>Exécution commune : refus de l'outil (422, 409) et échecs des routes rendus à l'agent.</summary>
    internal static async Task<ReponseInterne> Executer(Func<Task<JsonObject>> f)
    {
        try
        {
            return new ReponseInterne(200, (await f()).ToJsonString());
        }
        catch (ErreurOutilMcp e) { return Erreur(e); }
        catch (EchecAppel e) { return e.Reponse; }
    }

    private static ErreurOutilMcp TypeNonPermis(string message) => new(422, ErreursMcpBtp.TypeNonPermis, message);

    // ------------------------------------------------------------------ creer_devis

    public static Task<ReponseInterne> CreerDevisAsync(ExecutionOutil x, CancellationToken ct) => Executer(async () =>
    {
        var a = x.Arguments;
        var source = OperationsLignesBtp.Entier(a.GetValueOrDefault("source_id"));
        var modele = OperationsLignesBtp.Texte(a.GetValueOrDefault("modele"))?.Trim();
        if (source is not null && !string.IsNullOrEmpty(modele))
            throw new ErreurOutilMcp(422, ErreursMcpBtp.Source, "Un devis source ou un modèle, pas les deux");
        var tiers = OperationsLignesBtp.Entier(a.GetValueOrDefault("tiers_id"));
        var objet = OperationsLignesBtp.Texte(a.GetValueOrDefault("objet"))?.Trim();
        var operations = a.GetValueOrDefault("operations") as JsonArray;
        var definition = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, TypesDocument.VDevis), ct);

        if (source is long s)
        {
            var origine = await LireAsync<DocumentCompletBtp>(x, Chemin(RouteDocument, s), ct);
            if (origine.Document.EntTydId != definition.Type.TydId) throw TypeNonPermis($"Le document {s} n'est pas un devis");
            // Vers un autre tiers : création avec le contenu du devis, sans les coordonnées et contacts de l'ancien.
            // Les opérations désignent les lignes du devis source (lire_document) : traduites vers les lignes créées.
            if (tiers is long t && origine.Document.EntTiersId is long ancien && ancien != t)
            {
                var contenu = Contenu(origine, t, objet, out var correspondance);
                AppliquerEntete(contenu, a, definition.TauxTva);
                return await CreerAvecContenuAsync(x, definition, contenu, Traduire(operations, correspondance), ct, copieDe: s);
            }
            var copie = await AppelAsync(x, "POST", Chemin(RouteCopie, s), new JsonObject(), ct);
            var id = copie?["document"]?["ent_id"]?.GetValue<long>() ?? throw new EchecAppel(new ReponseInterne(500, ""));
            if (tiers is null && string.IsNullOrEmpty(objet) && !AEntete(a) && (operations is null || operations.Count == 0))
                return await ResumeAsync(x, copie.Deserialize<DocumentCompletBtp>(Json)!, null, definition, ct, copieDe: s);
            return await ModifierAsync(x, id, null, operations, definition, ct, d =>
            {
                if (tiers is long nt) d.Document.EntTiersId = nt;
                if (!string.IsNullOrEmpty(objet)) d.Document.EntObjet = objet;
                AppliquerEntete(d, a, definition.TauxTva);
            }, copieDe: s, correspondance: d => CorrespondanceCopie(origine, d));
        }

        if (!string.IsNullOrEmpty(modele) && !definition.Modeles.Any(m => m.Code == modele))
            throw new ErreurOutilMcp(422, ErreursMcpBtp.Modele, $"Modèle de saisie inconnu : {modele}");
        var vide = new DocumentCompletBtp
        {
            Document = new DocumentBtp
            {
                EntTydId = definition.Type.TydId, EntTiersId = tiers, EntObjet = objet, EntModele = string.IsNullOrEmpty(modele) ? null : modele,
                EntDate = DateOnly.FromDateTime(DateTime.Today), EntValiditeJours = definition.Type.TydValiditeJours,
                EntTexteIntroHtml = definition.Type.TydTexteIntroHtml, EntTexteFinHtml = definition.Type.TydTexteFinHtml,
                EntNumFormat = JsonDocument.Parse("""{"separateur":".","niveaux":[{"style":"1"}]}"""),
                EntProprietes = JsonDocument.Parse("{}"), EntEtiquettes = JsonDocument.Parse("[]"),
            },
        };
        AppliquerEntete(vide, a, definition.TauxTva);
        return await CreerAvecContenuAsync(x, definition, vide, operations, ct);
    });

    // ------------------------------------------------------------------ entête (creer_devis, modifier_entete)

    public const int TexteEnteteMax = 10000;
    public const int ReferenceClientMax = 200;
    public const int ValiditeMaxJours = 3650;

    /// <summary>Liste fermée des champs d'entête que l'agent saisit (tiers, statut, numéro, indice : jamais).</summary>
    public static readonly string[] ChampsEntete = ["chantier_id", "affaire_id", "marche_id", "validite_jours", "tva", "texte_intro", "texte_fin", "reference_client"];

    /// <summary>Vrai si l'appel porte au moins un champ d'entête.</summary>
    internal static bool AEntete(IReadOnlyDictionary<string, JsonNode?> a) => ChampsEntete.Any(a.ContainsKey);

    private static ErreurOutilMcp EnteteRefus(string message) => new(422, ErreursMcpBtp.EnteteInvalide, message);

    /// <summary>
    /// Champs d'entête donnés, posés sur le document (valeur absente ou nulle : champ vidé ; champ non donné : inchangé). TVA désignée
    /// par valeur, valable pour les lignes posées ensuite seulement (<see cref="OperationsLignesBtp.TauxParDefaut"/> ; les lignes existantes
    /// gardent leur taux). Textes encodés comme la désignation. Cohérence chantier / affaire / marché : contrôles du serveur à l'enregistrement.
    /// </summary>
    internal static void AppliquerEntete(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a, IReadOnlyList<TauxTva> taux)
    {
        var e = d.Document;
        int? Identifiant(string cle)
        {
            if (a.GetValueOrDefault(cle) is not { } n) return null;
            return OperationsLignesBtp.Entier(n) is long v && v > 0 && v <= int.MaxValue ? (int)v : throw EnteteRefus($"{cle} invalide (identifiant attendu)");
        }
        string? Encoder(string cle, int max)
        {
            if (a.GetValueOrDefault(cle) is not { } n) return null;
            var t = OperationsLignesBtp.Texte(n)?.Trim() ?? "";
            if (t.Length > max) throw EnteteRefus($"{cle} : {max} caractères au plus");
            return t.Length == 0 ? null : t;
        }
        if (a.ContainsKey("chantier_id")) e.EntChantierId = Identifiant("chantier_id");
        if (a.ContainsKey("affaire_id")) e.EntAffaireId = Identifiant("affaire_id");
        if (a.ContainsKey("marche_id")) e.EntMarcheId = Identifiant("marche_id");
        if (a.ContainsKey("validite_jours"))
        {
            e.EntValiditeJours = a["validite_jours"] is null ? null
                : OperationsLignesBtp.Entier(a["validite_jours"]) is long v && v >= 1 && v <= ValiditeMaxJours ? (short)v
                : throw EnteteRefus($"validite_jours invalide (1 à {ValiditeMaxJours})");
        }
        if (a.ContainsKey("tva")) e.EntTvaId = a["tva"] is null ? null : OperationsLignesBtp.ResoudreTaux(taux, a["tva"]);
        if (a.ContainsKey("texte_intro")) e.EntTexteIntroHtml = Encoder("texte_intro", TexteEnteteMax) is { } i ? Libelles.EchapperHtml(i) : null;
        if (a.ContainsKey("texte_fin")) e.EntTexteFinHtml = Encoder("texte_fin", TexteEnteteMax) is { } f ? Libelles.EchapperHtml(f) : null;
        if (a.ContainsKey("reference_client")) e.EntReferenceExterne = Encoder("reference_client", ReferenceClientMax);
    }

    /// <summary>
    /// <c>modifier_entete</c> : champs d'entête de la liste fermée (<see cref="ChampsEntete"/>) d'un devis BROUILLON, PUT complet sous verrou.
    /// Aucun champ donné : refus. Tiers, statut, numéro, indice : absents du schéma, jamais modifiés. Pas de <c>lig_id</c>.
    /// </summary>
    public static Task<ReponseInterne> ModifierEnteteAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VDevis)
    {
        if (typeDocument != TypesDocument.VDevis && x.Arguments.ContainsKey("validite_jours"))
            return Task.FromResult(Erreur(EnteteRefus("validite_jours ne s'applique qu'au devis")));
        if (!AEntete(x.Arguments))
            return Task.FromResult(Erreur(EnteteRefus("Aucun champ d'entête donné (" + string.Join(", ", ChampsEntete) + ")")));
        return OperationAsync(x, (d, c) => AppliquerEntete(d, c.Arguments, c.Taux), ct, typeDocument, ligneCreee: false);
    }

    /// <summary>Clés des opérations qui désignent une ligne.</summary>
    private static readonly string[] ClesLigne = ["lig_id", "parent_id", "apres_id"];

    /// <summary>
    /// Opérations dont les lignes désignées (lig_id, parent_id, apres_id) sont traduites par la correspondance (ligne du devis
    /// source → ligne créée) ; une ligne absente de la correspondance est désignée par 0 (refusée : ligne inconnue).
    /// </summary>
    public static JsonArray? Traduire(JsonArray? operations, IReadOnlyDictionary<long, long> correspondance)
    {
        if (operations is null) return null;
        var copie = operations.DeepClone().AsArray();
        foreach (var o in copie.OfType<JsonObject>())
            foreach (var cle in ClesLigne)
                if (OperationsLignesBtp.Entier(o[cle]) is long id) o[cle] = correspondance.TryGetValue(id, out var n) ? n : 0;
        return copie;
    }

    /// <summary>Contenu d'un devis source repris pour un autre tiers : nouveaux ID temporaires, sans lien d'origine ni coordonnées de l'ancien tiers.</summary>
    public static DocumentCompletBtp Contenu(DocumentCompletBtp source, long tiers, string? objet) => Contenu(source, tiers, objet, out _);

    /// <summary>Lignes d'une copie retrouvées par leur place (rang parmi les enfants du même parent) : ligne source → ligne copiée.</summary>
    public static IReadOnlyDictionary<long, long> CorrespondanceCopie(DocumentCompletBtp source, DocumentCompletBtp copie)
    {
        var correspondance = new Dictionary<long, long>();
        void Parcourir(long? parentSource, long? parentCopie)
        {
            var copiees = copie.Lignes.Where(l => l.LigParentId == parentCopie).OrderBy(l => l.LigOrdre);
            foreach (var (s, c) in source.Lignes.Where(l => l.LigParentId == parentSource).OrderBy(l => l.LigOrdre).Zip(copiees))
            {
                correspondance[s.LigId] = c.LigId;
                Parcourir(s.LigId, c.LigId);
            }
        }
        Parcourir(null, null);
        return correspondance;
    }

    /// <summary>Contenu de la copie vers un autre tiers, avec la correspondance ligne source → ligne temporaire.</summary>
    public static DocumentCompletBtp Contenu(DocumentCompletBtp source, long tiers, string? objet, out IReadOnlyDictionary<long, long> correspondance)
    {
        var d = JsonSerializer.Deserialize<DocumentCompletBtp>(JsonSerializer.Serialize(source, Json), Json)!;
        long n = 0;
        var lig = d.Lignes.ToDictionary(l => l.LigId, _ => --n);
        correspondance = new Dictionary<long, long>(lig);
        long? Map(long? id) => id is long v && lig.TryGetValue(v, out var r) ? r : null;
        foreach (var l in d.Lignes)
        {
            l.LigId = lig[l.LigId];
            l.LigOrigineId = null;
            l.LigParentId = Map(l.LigParentId);
            l.LigStDepuisId = Map(l.LigStDepuisId);
            l.LigVarianteDeId = Map(l.LigVarianteDeId);
            l.LigPiedBaseId = Map(l.LigPiedBaseId);
        }
        new SpecialisationBtp().RenumeroterComplements(d, lig, ref n);
        var e = d.Document;
        e.EntId = 0;
        e.EntVersion = 1;
        e.EntTiersId = tiers;
        if (!string.IsNullOrEmpty(objet)) e.EntObjet = objet;
        e.EntContactClient = null;
        e.EntContactPayeur = null;
        e.EntAdresseFacturation = null;
        e.EntAdresseLivraison = null;
        e.EntDate = DateOnly.FromDateTime(DateTime.Today);
        d.Tva = [];
        d.Echeances = [];
        return d;
    }

    private static async Task<JsonObject> CreerAvecContenuAsync(ExecutionOutil x, DefinitionType definition, DocumentCompletBtp contenu, JsonArray? operations,
        CancellationToken ct, long? copieDe = null)
    {
        await AppliquerAsync(x, contenu, operations, definition, ct);
        var e = contenu.Document;
        var creation = new JsonObject
        {
            ["ent_tyd_id"] = definition.Type.TydId, ["ent_tiers_id"] = e.EntTiersId, ["ent_objet"] = e.EntObjet, ["ent_validite_jours"] = e.EntValiditeJours,
        };
        var corps = new JsonObject { ["creation"] = creation, ["contenu"] = JsonSerializer.SerializeToNode(contenu, Json) };
        var reponse = await AppelAsync(x, "POST", RouteAvecContenu, corps, ct);
        var cree = reponse?["document"].Deserialize<DocumentCompletBtp>(Json) ?? throw new EchecAppel(new ReponseInterne(500, ""));
        return await ResumeAsync(x, cree, reponse as JsonObject, definition, ct, copieDe);
    }

    private static async Task AppliquerAsync(ExecutionOutil x, DocumentCompletBtp d, JsonArray? operations, DefinitionType definition, CancellationToken ct)
    {
        if (operations is null || operations.Count == 0) return;
        var elements = new Dictionary<long, ElementDetailDto>();
        foreach (var id in OperationsLignesBtp.ElementsDemandes(operations))
            elements[id] = await LireAsync<ElementDetailDto>(x, Chemin(RouteElement, id), ct);
        OperationsLignesBtp.Appliquer(d, operations, new OperationsLignesBtp.Contexte(elements, definition.TauxTva, definition.Type.TydFamille, definition.Type.TydCode));
    }

    // ------------------------------------------------------------------ modifier_lignes

    public static Task<ReponseInterne> ModifierLignesAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VDevis) => Executer(async () =>
    {
        var id = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("id")) ?? throw new ErreurOutilMcp(422, ErreursMcpBtp.Operation, "Pièce attendue (id)");
        var version = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("version"));
        var definition = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, typeDocument), ct);
        return await ModifierAsync(x, id, version is long v ? (int)v : null, x.Arguments.GetValueOrDefault("operations") as JsonArray, definition, ct);
    });

    /// <summary>
    /// Verrou (refus si la pièce est ouverte en modification, même par le délégant), lecture, opérations, PUT complet avec la
    /// version lue, contrôle de l'entête, verrou rendu.
    /// </summary>
    internal static async Task<JsonObject> ModifierAsync(ExecutionOutil x, long id, int? version, JsonArray? operations, DefinitionType definition,
        CancellationToken ct, Action<DocumentCompletBtp>? entete = null, long? copieDe = null,
        Func<DocumentCompletBtp, IReadOnlyDictionary<long, long>>? correspondance = null, Action<DocumentCompletBtp>? operation = null, bool ligneCreee = false)
    {
        if (await AppelAsync(x, "GET", Chemin(RouteVerrou, id), null, ct) is JsonObject ouvert)
            throw new ErreurOutilMcp(409, ErreursMcpBtp.Verrou, $"Document ouvert en modification par {OperationsLignesBtp.Texte(ouvert["utilisateur"])}", ouvert.DeepClone());
        var jeton = Guid.NewGuid();
        var pris = await AppelAsync(x, "POST", Chemin(RouteVerrou, id), new JsonObject { ["jeton"] = jeton.ToString() }, ct);
        if (pris?["ok"]?.GetValue<bool>() != true)
            throw new ErreurOutilMcp(409, ErreursMcpBtp.Verrou, "Document ouvert en modification par un autre utilisateur", pris?["verrou"]?.DeepClone());
        try
        {
            var lu = await LireAsync<DocumentCompletBtp>(x, Chemin(RouteDocument, id), ct);
            if (lu.Document.EntTydId != definition.Type.TydId) throw TypeNonPermis($"Le document {id} n'est pas du type {definition.Type.TydCode}");
            if (version is int v && v != lu.Document.EntVersion)
            {
                throw new ErreurOutilMcp(409, ErreursMcpBtp.Version, "Le document a été modifié depuis votre lecture : relisez-le",
                    new JsonObject { ["version_lue"] = v, ["version_serveur"] = lu.Document.EntVersion });
            }
            var avant = (lu.Document.EntStdId, lu.Document.EntVerrouille, lu.Document.EntNumero, lu.Document.EntIndice);
            var idsAvant = lu.Lignes.Select(l => l.LigId).ToHashSet();
            entete?.Invoke(lu);
            operation?.Invoke(lu);
            await AppliquerAsync(x, lu, correspondance is null ? operations : Traduire(operations, correspondance(lu)), definition, ct);
            var reponse = await AppelAsync(x, "PUT", Chemin(RouteDocument, id), JsonSerializer.SerializeToNode(lu, Json), ct);
            var enregistre = reponse?["document"].Deserialize<DocumentCompletBtp>(Json) ?? throw new EchecAppel(new ReponseInterne(500, ""));
            var apres = (enregistre.Document.EntStdId, enregistre.Document.EntVerrouille, enregistre.Document.EntNumero, enregistre.Document.EntIndice);
            if (apres != avant) throw new ErreurOutilMcp(409, ErreursMcpBtp.EnteteModifiee, "Statut, numéro, indice ou verrouillage changés par l'enregistrement");
            var resume = await ResumeAsync(x, enregistre, reponse as JsonObject, definition, ct, copieDe);
            if (ligneCreee) resume["lig_id"] = LigneCreee(idsAvant, enregistre).LigId;
            return resume;
        }
        finally
        {
            await x.EnvoyerAsync("DELETE", Chemin(RouteVerrou, id, "jeton=" + jeton), null, CancellationToken.None);
        }
    }

    // ------------------------------------------------------------------ outils d'une opération (lots 5 à 12)

    /// <summary>
    /// Ligne créée par une opération, relue dans la pièce enregistrée (le serveur renumérote les identifiants temporaires) :
    /// parmi les lignes absentes avant l'opération, la racine (celle dont le parent n'est pas nouveau), la première dans l'ordre
    /// du document si l'opération en a posé plusieurs (ensemble, ouvrage). Aucune : refus 500 (l'enregistrement a perdu la ligne).
    /// </summary>
    internal static DocumentLigneBtp LigneCreee(IReadOnlySet<long> idsAvant, DocumentCompletBtp enregistre)
    {
        var nouvelles = enregistre.Lignes.Where(l => !idsAvant.Contains(l.LigId)).ToList();
        var ids = nouvelles.Select(l => l.LigId).ToHashSet();
        return nouvelles.Where(l => l.LigParentId is not long p || !ids.Contains(p)).OrderBy(l => l.LigChemin, StringComparer.Ordinal).ThenBy(l => l.LigOrdre).FirstOrDefault()
            ?? throw new ErreurOutilMcp(500, ErreursMcpBtp.Ligne, "Ligne créée introuvable dans la pièce enregistrée");
    }

    /// <summary>Ce que reçoit l'opération d'un outil : définition du type de la pièce (taux de TVA, statuts) et arguments de l'appel.</summary>
    public sealed record ContexteOperation(DefinitionType Definition, IReadOnlyDictionary<string, JsonNode?> Arguments)
    {
        public IReadOnlyList<TauxTva> Taux => Definition.TauxTva;

        /// <summary>Taux de TVA désigné par valeur dans l'argument <paramref name="cle"/> (refus si absent ou ambigu) ; null si l'argument n'est pas donné.</summary>
        public int? TauxArgument(string cle = "tva") =>
            Arguments.GetValueOrDefault(cle) is { } v ? OperationsLignesBtp.ResoudreTaux(Taux, v) : null;
    }

    /// <summary>
    /// Base commune des outils d'une opération (un outil par opération, plans/mcp-complements.md Q2) : verrou, lecture, empreinte de
    /// version (argument <c>version</c> facultatif), <paramref name="operation"/> appliquée au document lu, PUT complet recalculé par
    /// le serveur, entête contrôlée inchangée, verrou rendu. La réponse est celle de <see cref="ResumeAsync"/> ; avec
    /// <paramref name="ligneCreee"/>, elle porte <c>lig_id</c> : l'identifiant définitif de la ligne créée (à réutiliser comme
    /// <c>parent_id</c> / <c>apres_id</c> des appels suivants). Le type de la pièce visé est <paramref name="typeDocument"/> (devis par défaut).
    /// Toute règle de calcul reste au serveur ; l'opération ne pose que des champs saisis.
    /// </summary>
    public static Task<ReponseInterne> OperationAsync(ExecutionOutil x, Action<DocumentCompletBtp, ContexteOperation> operation, CancellationToken ct,
        string typeDocument = TypesDocument.VDevis, bool ligneCreee = true) => Executer(async () =>
    {
        var id = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("id")) ?? throw new ErreurOutilMcp(422, ErreursMcpBtp.Operation, "Pièce attendue (id)");
        var version = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("version"));
        var definition = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, typeDocument), ct);
        var contexte = new ContexteOperation(definition, x.Arguments);
        return await ModifierAsync(x, id, version is long v ? (int)v : null, null, definition, ct, operation: d => operation(d, contexte), ligneCreee: ligneCreee);
    });

    // ------------------------------------------------------------------ ajouter_ligne_libre

    /// <summary>
    /// <c>ajouter_ligne_libre</c> : ligne de prix sans article de bibliothèque, prix de vente fixé (<see cref="OperationsLignesBtp.LigneLibre"/>).
    /// Unités et natures lues avant le verrou : un refus de contenu ne prend pas le verrou de la pièce. Rend aussi le <c>lig_id</c> définitif.
    /// </summary>
    public static async Task<ReponseInterne> AjouterLigneLibreAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VDevis)
    {
        try
        {
            var unites = await LireAsync<List<Unite>>(x, RouteUnites, ct);
            var natures = await LireAsync<List<NatureDto>>(x, RouteNatures, ct);
            var couts = x.GardesFous.Contains(GardeFou.Couts);
            return await OperationAsync(x, (d, c) =>
                OperationsLignesBtp.Inserer(d, OperationsLignesBtp.LigneLibre(c.Arguments, unites, natures, c.TauxArgument(), couts), c.Arguments, c.Taux), ct, typeDocument);
        }
        catch (ErreurOutilMcp e) { return Erreur(e); }
        catch (EchecAppel e) { return e.Reponse; }
    }

    // ------------------------------------------------------------------ ajouter_titre

    /// <summary>
    /// <c>ajouter_titre</c> : titre ou sous-titre (<see cref="OperationsLignesBtp.Titre"/>), TVA facultative portée par le titre.
    /// Rend le <c>lig_id</c> définitif, réutilisable comme <c>parent_id</c>.
    /// </summary>
    public static Task<ReponseInterne> AjouterTitreAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VDevis) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.Inserer(d, OperationsLignesBtp.Titre(c.Arguments, c.TauxArgument()), c.Arguments, c.Taux), ct, typeDocument);

    // ------------------------------------------------------------------ ajouter_texte

    /// <summary>
    /// <c>ajouter_texte</c> : ligne de texte libre (<c>texte</c>) ou de bibliothèque (<c>element_id</c> de type TEXTE, lu avant le verrou),
    /// sans prix (<see cref="OperationsLignesBtp.LigneTexte"/>). Rend le <c>lig_id</c> définitif.
    /// </summary>
    public static async Task<ReponseInterne> AjouterTexteAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VDevis)
    {
        try
        {
            var element = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("element_id")) is long id
                ? await LireAsync<ElementDetailDto>(x, Chemin(RouteElement, id), ct) : null;
            return await OperationAsync(x, (d, c) => OperationsLignesBtp.Inserer(d, OperationsLignesBtp.LigneTexte(d, c.Arguments, element), c.Arguments, c.Taux), ct, typeDocument);
        }
        catch (ErreurOutilMcp e) { return Erreur(e); }
        catch (EchecAppel e) { return e.Reponse; }
    }

    // ------------------------------------------------------------------ ajouter_pied

    /// <summary>
    /// <c>ajouter_pied</c> : poste de pied de la bibliothèque (<c>element_id</c> de type POSTE_PIED, lu avant le verrou) posé en pied du document
    /// ou d'une section (<see cref="OperationsLignesBtp.InsererPied"/>), valeur modifiable. Rend le <c>lig_id</c> définitif.
    /// </summary>
    public static async Task<ReponseInterne> AjouterPiedAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VDevis)
    {
        try
        {
            var element = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("element_id")) is long id
                ? await LireAsync<ElementDetailDto>(x, Chemin(RouteElement, id), ct) : null;
            return await OperationAsync(x, (d, c) => OperationsLignesBtp.InsererPied(d, c.Arguments, element, c.Taux), ct, typeDocument);
        }
        catch (ErreurOutilMcp e) { return Erreur(e); }
        catch (EchecAppel e) { return e.Reponse; }
    }

    // ------------------------------------------------------------------ modifier_prix

    /// <summary>
    /// <c>modifier_prix</c> : prix de vente fixé ou retour au calculé, déboursé et coefficients hors COUTS (<see cref="OperationsLignesBtp.ModifierPrix"/>).
    /// Aucune ligne créée : pas de <c>lig_id</c> rendu.
    /// </summary>
    public static Task<ReponseInterne> ModifierPrixAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VDevis)
    {
        var couts = x.GardesFous.Contains(GardeFou.Couts);
        return OperationAsync(x, (d, c) => OperationsLignesBtp.ModifierPrix(d, c.Arguments, couts), ct, typeDocument, ligneCreee: false);
    }

    // ------------------------------------------------------------------ marquer_option, demarquer_option

    /// <summary><c>marquer_option</c> : titre, ouvrage ou ligne de prix en option (<see cref="OperationsLignesBtp.ChangerOption"/>). Aucune ligne créée.</summary>
    public static Task<ReponseInterne> MarquerOptionAsync(ExecutionOutil x, CancellationToken ct) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.ChangerOption(d, c.Arguments, true), ct, ligneCreee: false);

    /// <summary><c>demarquer_option</c> : retire l'option d'une ligne marquée (retour au vendu). Aucune ligne créée.</summary>
    public static Task<ReponseInterne> DemarquerOptionAsync(ExecutionOutil x, CancellationToken ct) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.ChangerOption(d, c.Arguments, false), ct, ligneCreee: false);

    // ------------------------------------------------------------------ poser_metre, retirer_metre

    /// <summary>
    /// <c>poser_metre</c> (lot 18) : script de métré d'une ligne de prix, évalué par le moteur du serveur et refusé s'il est invalide
    /// (<see cref="OperationsLignesBtp.PoserMetre"/>). Aucune ligne créée ; la quantité recalculée figure dans les lignes résumées.
    /// </summary>
    public static Task<ReponseInterne> PoserMetreAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VDevis) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.PoserMetre(d, c.Arguments, c.Taux), ct, typeDocument, ligneCreee: false);

    /// <summary><c>retirer_metre</c> : retour à la quantité saisie (<see cref="OperationsLignesBtp.RetirerMetre"/>). Aucune ligne créée.</summary>
    public static Task<ReponseInterne> RetirerMetreAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VDevis) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.RetirerMetre(d, c.Arguments), ct, typeDocument, ligneCreee: false);

    // ------------------------------------------------------------------ retenir_option, ecarter_option, choisir_variante

    /// <summary><c>retenir_option</c> : option ou variante retenue (prix vendu, sous-arbre compris). Aucune ligne créée.</summary>
    public static Task<ReponseInterne> RetenirOptionAsync(ExecutionOutil x, CancellationToken ct) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.ChoisirOption(d, c.Arguments, true), ct, ligneCreee: false);

    /// <summary><c>ecarter_option</c> : option ou variante non retenue (retirée du brouillon avec son contenu). Aucune ligne créée.</summary>
    public static Task<ReponseInterne> EcarterOptionAsync(ExecutionOutil x, CancellationToken ct) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.ChoisirOption(d, c.Arguments, false), ct, ligneCreee: false);

    /// <summary><c>choisir_variante</c> : variante retenue, base et autres variantes du groupe écartées. Aucune ligne créée.</summary>
    public static Task<ReponseInterne> ChoisirVarianteAsync(ExecutionOutil x, CancellationToken ct) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.ChoisirVariante(d, c.Arguments), ct, ligneCreee: false);

    // ------------------------------------------------------------------ supprimer_brouillon

    /// <summary>
    /// <c>supprimer_brouillon</c> (lot 11 des compléments MCP) : <c>DELETE /api/documents/{id}</c> sous le jeton de l'agent ; la garde
    /// est côté serveur (<c>SpecialisationBtp.AvantSuppressionAsync</c>) : seule une pièce créée par un agent sans écriture humaine
    /// depuis est supprimée. Refus 409 <see cref="ErreursMcpBtp.SuppressionAgent"/> : l'outil dépose une proposition de suppression
    /// (exécuteur <see cref="McpPropositionsBtp.SupprimerPiece"/>) acceptée par un humain. Autres refus (DOCUMENT_LIE, pièce validée,
    /// droit) rendus tels quels.
    /// </summary>
    public static Task<ReponseInterne> SupprimerBrouillonAsync(ExecutionOutil x, CancellationToken ct) => Executer(async () =>
    {
        var id = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("id")) ?? throw new ErreurOutilMcp(422, ErreursMcpBtp.Operation, "Pièce attendue (id)");
        var r = await x.EnvoyerAsync("DELETE", Chemin(RouteDocument, id), null, ct);
        if (r.Statut < 400) return new JsonObject { ["supprime"] = true, ["propose"] = false, ["ent_id"] = id };
        if (r.Statut == 409 && CodeDe(r) == ErreursMcpBtp.SuppressionAgent) return await McpPropositionsBtp.ProposerSuppressionAsync(x, id, ct);
        throw new EchecAppel(r);
    });

    private static string? CodeDe(ReponseInterne r)
    {
        try { return JsonNode.Parse(r.Corps) is JsonObject o && o["code"] is JsonValue v && v.TryGetValue<string>(out var c) ? c : null; }
        catch (JsonException) { return null; }
    }

    // ------------------------------------------------------------------ transformer

    public static Task<ReponseInterne> TransformerAsync(ExecutionOutil x, CancellationToken ct) => Executer(async () =>
    {
        var id = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("id")) ?? throw new ErreurOutilMcp(422, ErreursMcpBtp.Operation, "Devis attendu (id)");
        var devis = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, TypesDocument.VDevis), ct);
        var commande = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, TypesDocument.VCommande), ct);
        var source = await LireAsync<DocumentCompletBtp>(x, Chemin(RouteDocument, id), ct);
        if (source.Document.EntTydId != devis.Type.TydId) throw TypeNonPermis($"Le document {id} n'est pas un devis");
        // Seule cible permise : la commande, sans type intermédiaire (un intermédiaire serait validé d'office).
        var regle = devis.Transformations.FirstOrDefault(t => t.TraSourceTydId == devis.Type.TydId && t.TraCibleTydId == commande.Type.TydId);
        if (regle is null || regle.TraIntermediaireTydId is not null) throw TypeNonPermis("Transformation devis → commande non permise sans validation");
        var corps = new JsonObject { ["cible_tyd_id"] = commande.Type.TydId };
        // Devis déjà validé (verrouillé) : choix des options et variantes donné à la transformation, comme la fenêtre de l'éditeur.
        if (x.Arguments.GetValueOrDefault("choix") is JsonArray choix) corps["choix"] = ChoixOptions(choix);
        JsonNode? cible;
        try { cible = await AppelAsync(x, "POST", Chemin(RouteTransformer, id), corps, ct); }
        catch (EchecAppel e) when (e.Reponse.Statut == 422 && CodeDe(e.Reponse) == CodeOptionNonTraitee)
        {
            var details = JsonNode.Parse(e.Reponse.Corps) is JsonObject o ? (o["details"] ?? o["detail"])?.DeepClone() : null;
            throw new ErreurOutilMcp(422, ErreursMcpBtp.OptionNonTraitee,
                "Chaque option et chaque variante du devis doit être retenue ou écartée avant la transformation : retenir_option, ecarter_option, choisir_variante "
                + "(devis brouillon), ou choix = [{lig_id, retenue}] de transformer (devis validé)", details);
        }
        var cree = cible.Deserialize<DocumentCompletBtp>(Json) ?? throw new EchecAppel(new ReponseInterne(500, ""));
        return await ResumeAsync(x, cree, null, commande, ct);
    });

    // ------------------------------------------------------------------ situation brouillon (lot 21)

    /// <summary>
    /// <c>creer_situation</c> (lot 21, A1) : situation de travaux BROUILLON depuis une commande client VALIDÉE, par la transformation du module
    /// Document (<c>POST /api/documents/{id}/transformer</c>, comme l'écran de situation). Jamais depuis un brouillon (SOURCE_NON_VALIDEE) ni
    /// depuis un autre type (le devis → situation validerait la commande d'office) ; seule une règle directe, sans type intermédiaire, est
    /// acceptée. Retenues et pieds sont repris de la commande par la transformation : l'agent ne les saisit pas (A2). Aucune validation.
    /// </summary>
    public static Task<ReponseInterne> CreerSituationAsync(ExecutionOutil x, CancellationToken ct) => Executer(async () =>
    {
        var id = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("id")) ?? throw new ErreurOutilMcp(422, ErreursMcpBtp.Operation, "Commande attendue (id)");
        var commande = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, TypesDocument.VCommande), ct);
        var situation = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, TypesDocument.VSituation), ct);
        var source = await LireAsync<DocumentCompletBtp>(x, Chemin(RouteDocument, id), ct);
        if (source.Document.EntTydId != commande.Type.TydId) throw TypeNonPermis($"Le document {id} n'est pas une commande client");
        if (!source.Document.EntVerrouille)
            throw new ErreurOutilMcp(422, ErreursMcpBtp.SourceNonValidee, "La commande est un brouillon : seule une commande validée se transforme en situation (proposer_validation)");
        var regle = commande.Transformations.FirstOrDefault(t => t.TraSourceTydId == commande.Type.TydId && t.TraCibleTydId == situation.Type.TydId);
        if (regle is null || regle.TraIntermediaireTydId is not null) throw TypeNonPermis("Transformation commande → situation non permise sans validation");
        var cible = await AppelAsync(x, "POST", Chemin(RouteTransformer, id), new JsonObject { ["cible_tyd_id"] = situation.Type.TydId }, ct);
        var cree = cible.Deserialize<DocumentCompletBtp>(Json) ?? throw new EchecAppel(new ReponseInterne(500, ""));
        return await ResumeAsync(x, cree, null, situation, ct);
    });

    /// <summary><c>saisir_avancement_situation</c> : pourcentage cumulé ou quantité cumulée d'une ligne de la situation (<see cref="OperationsLignesBtp.SaisirAvancement"/>).</summary>
    public static Task<ReponseInterne> SaisirAvancementAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VSituation) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.SaisirAvancement(d, c.Arguments), ct, typeDocument, ligneCreee: false);

    /// <summary><c>modifier_designation_situation</c> : objet de la situation (<see cref="OperationsLignesBtp.ModifierDesignation"/>).</summary>
    public static Task<ReponseInterne> ModifierDesignationAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VSituation) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.ModifierDesignation(d, c.Arguments), ct, typeDocument, ligneCreee: false);

    // ------------------------------------------------------------------ facture brouillon (lot 22)

    /// <summary>
    /// <c>creer_facture</c> (lot 22, A3) : facture d'avancement BROUILLON (<c>V_FACTURE_AVT</c>) depuis une commande client ou une situation de
    /// travaux VALIDÉE, par la transformation du module Document. Jamais depuis un brouillon (SOURCE_NON_VALIDEE), jamais sans origine, jamais par
    /// une règle à type intermédiaire (elle validerait d'office la pièce intermédiaire : devis → facture) ; une facture ne valide donc jamais
    /// une commande ni une situation. Aucune validation, aucun envoi, aucune transmission électronique (A8 : le brouillon n'est pas transmissible).
    /// </summary>
    public static Task<ReponseInterne> CreerFactureAsync(ExecutionOutil x, CancellationToken ct) => Executer(async () =>
    {
        var id = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("id")) ?? throw new ErreurOutilMcp(422, ErreursMcpBtp.Operation, "Commande ou situation attendue (id)");
        var source = await LireAsync<DocumentCompletBtp>(x, Chemin(RouteDocument, id), ct);
        var facture = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, TypesDocument.VFactureAvt), ct);
        var commande = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, TypesDocument.VCommande), ct);
        var situation = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, TypesDocument.VSituation), ct);
        var tydSource = source.Document.EntTydId;
        if (tydSource != commande.Type.TydId && tydSource != situation.Type.TydId)
            throw TypeNonPermis($"Le document {id} n'est ni une commande client ni une situation de travaux (pas de facture sans origine)");
        if (!source.Document.EntVerrouille)
            throw new ErreurOutilMcp(422, ErreursMcpBtp.SourceNonValidee, "La pièce source est un brouillon : seule une commande ou une situation validée se facture (proposer_validation)");
        var regles = tydSource == commande.Type.TydId ? commande.Transformations : situation.Transformations;
        var regle = regles.FirstOrDefault(t => t.TraSourceTydId == tydSource && t.TraCibleTydId == facture.Type.TydId);
        if (regle is null || regle.TraIntermediaireTydId is not null) throw TypeNonPermis("Transformation vers la facture non permise sans validation d'une pièce intermédiaire");
        var cible = await AppelAsync(x, "POST", Chemin(RouteTransformer, id), new JsonObject { ["cible_tyd_id"] = facture.Type.TydId }, ct);
        var cree = cible.Deserialize<DocumentCompletBtp>(Json) ?? throw new EchecAppel(new ReponseInterne(500, ""));
        return await ResumeAsync(x, cree, null, facture, ct);
    });

    // ------------------------------------------------------------------ avoir brouillon (lot 23)

    /// <summary>
    /// <c>creer_avoir</c> (lot 23, A4) : avoir BROUILLON (<c>V_AVOIR</c>) depuis une facture client (<c>V_FACTURE</c>) VALIDÉE, par la transformation du
    /// module Document (étape AVOIR, comme l'écran). Total (sans <c>lignes</c>) ou partiel (<c>lignes</c> = [{lig_id, quantite}]). Motif OBLIGATOIRE :
    /// l'application ne porte pas de motif d'avoir distinct (la nature ANNULATION n'est posée que par l'annulation, qui valide d'office), il devient
    /// l'objet de l'avoir, vérifié avant toute écriture. Jamais depuis un brouillon (SOURCE_NON_VALIDEE), jamais de validation, d'envoi ni de transmission.
    /// </summary>
    public static Task<ReponseInterne> CreerAvoirAsync(ExecutionOutil x, CancellationToken ct) => Executer(async () =>
    {
        var id = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("id")) ?? throw new ErreurOutilMcp(422, ErreursMcpBtp.Operation, "Facture attendue (id)");
        var motif = OperationsLignesBtp.Texte(x.Arguments.GetValueOrDefault("motif"))?.Trim();
        if (string.IsNullOrEmpty(motif) || motif.Length > OperationsLignesBtp.DesignationMax)
            throw new ErreurOutilMcp(422, ErreursMcpBtp.Operation, $"Motif de l'avoir obligatoire (1 à {OperationsLignesBtp.DesignationMax} caractères)");
        var corps = new JsonObject();
        if (x.Arguments.GetValueOrDefault("lignes") is JsonArray lignes)
        {
            var qtes = new JsonArray();
            foreach (var l in lignes)
            {
                if (l is not JsonObject o || OperationsLignesBtp.Entier(o["lig_id"]) is not long lig || OperationsLignesBtp.Nombre(o["quantite"]) is not decimal q || q <= 0)
                    throw new ErreurOutilMcp(422, ErreursMcpBtp.Operation, "Ligne invalide : { lig_id, quantite (> 0) } attendu");
                qtes.Add(new JsonObject { ["lig_id"] = lig, ["qte"] = q });
            }
            if (qtes.Count > 0) corps["lignes"] = qtes;
        }
        var source = await LireAsync<DocumentCompletBtp>(x, Chemin(RouteDocument, id), ct);
        var facture = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, TypesDocument.VFacture), ct);
        var avoir = await LireAsync<DefinitionType>(x, Chemin(RouteDefinition, TypesDocument.VAvoir), ct);
        if (source.Document.EntTydId != facture.Type.TydId)
            throw TypeNonPermis($"Le document {id} n'est pas une facture client (l'avoir d'une facture d'avancement est posé par le serveur à sa validation)");
        if (!source.Document.EntVerrouille)
            throw new ErreurOutilMcp(422, ErreursMcpBtp.SourceNonValidee, "La facture est un brouillon : seule une facture validée donne un avoir (proposer_validation)");
        var regle = facture.Transformations.FirstOrDefault(t => t.TraSourceTydId == facture.Type.TydId && t.TraCibleTydId == avoir.Type.TydId);
        if (regle is null || regle.TraIntermediaireTydId is not null) throw TypeNonPermis("Transformation facture → avoir non permise sans validation d'une pièce intermédiaire");
        corps["cible_tyd_id"] = avoir.Type.TydId;
        var cible = await AppelAsync(x, "POST", Chemin(RouteTransformer, id), corps, ct);
        var cree = cible.Deserialize<DocumentCompletBtp>(Json) ?? throw new EchecAppel(new ReponseInterne(500, ""));
        // Le motif devient l'objet de l'avoir brouillon ; l'entête (statut, numéro, indice) est contrôlé par ModifierAsync.
        return await ModifierAsync(x, cree.Document.EntId, null, null, avoir, ct, entete: d => d.Document.EntObjet = motif);
    });

    /// <summary><c>modifier_quantite_avoir</c> : quantité d'une ligne de l'avoir (<see cref="OperationsLignesBtp.ModifierQuantite"/>), jamais un prix.</summary>
    public static Task<ReponseInterne> ModifierQuantiteAsync(ExecutionOutil x, CancellationToken ct, string typeDocument = TypesDocument.VAvoir) =>
        OperationAsync(x, (d, c) => OperationsLignesBtp.ModifierQuantite(d, c.Arguments), ct, typeDocument, ligneCreee: false);

    /// <summary>Code du refus du module Document (<c>TransformationService</c>) : options et variantes non traitées.</summary>
    private const string CodeOptionNonTraitee = "OPTION_NON_TRAITEE";

    private static JsonArray ChoixOptions(JsonArray choix)
    {
        var r = new JsonArray();
        foreach (var c in choix)
        {
            if (c is not JsonObject o || OperationsLignesBtp.Entier(o["lig_id"]) is not long id || o["retenue"] is not JsonValue v || !v.TryGetValue<bool>(out var retenue))
                throw new ErreurOutilMcp(422, ErreursMcpBtp.Operation, "Choix invalide : { lig_id, retenue (booléen) } attendu");
            r.Add(new JsonObject { ["lig_id"] = id, ["retenue"] = retenue });
        }
        return r;
    }

    // ------------------------------------------------------------------ lire_document

    /// <summary>Jetons de clés de prix et de montants (pièce d'achat sous COUTS) : « lig_pv », « ent_total_ht », « tva_montant »…</summary>
    private static readonly HashSet<string> JetonsPrix = ["pv", "pu", "pa", "pr", "montant", "total", "prix", "valeur", "base", "payer", "recu", "net"];

    /// <summary>Clé d'un prix ou d'un montant (pièce d'achat : c'est un coût).</summary>
    public static bool ClePrix(string cle) => cle.Split('_').Skip(1).Any(JetonsPrix.Contains);

    /// <summary>Pièce d'achat ou de sous-traitance sous COUTS : prix et montants retirés à toute profondeur ; clés retirées rendues.</summary>
    public static SortedSet<string> MasquerPrix(JsonNode? n)
    {
        var retirees = new SortedSet<string>(StringComparer.Ordinal);
        void Parcourir(JsonNode? x)
        {
            switch (x)
            {
                case JsonObject o:
                    foreach (var k in o.Select(kv => kv.Key).ToList())
                    {
                        if (ClePrix(k) || k == "tva" || k == "echeances") { o.Remove(k); retirees.Add(k); }
                        else Parcourir(o[k]);
                    }
                    break;
                case JsonArray a:
                    foreach (var e in a) Parcourir(e);
                    break;
            }
        }
        Parcourir(n);
        return retirees;
    }

    public static async Task<ReponseInterne> LireDocumentAsync(ExecutionOutil x, CancellationToken ct)
    {
        var id = OperationsLignesBtp.Entier(x.Arguments.GetValueOrDefault("id"));
        if (id is null) return Erreur(new ErreurOutilMcp(422, ErreursMcpBtp.Operation, "Document attendu (id)"));
        var r = await x.EnvoyerAsync("GET", Chemin(RouteDocument, id), null, ct);
        if (r.Statut >= 400) return r;
        var doc = JsonNode.Parse(r.Corps);
        var tyd = doc?["document"]?["ent_tyd_id"]?.GetValue<int>();
        var types = await x.EnvoyerAsync("GET", RouteTypes, null, ct);
        if (types.Statut >= 400) return types;
        var type = JsonNode.Parse(types.Corps)?.AsArray().OfType<JsonObject>().FirstOrDefault(t => t["tyd_id"]?.GetValue<int>() == tyd);
        // Pièce d'achat sous COUTS : prix et montants retirés (les taux de TVA du type, eux, ne sont pas un coût).
        if (x.GardesFous.Contains(GardeFou.Couts) && FamillesDocument.EstAchat(type?["tyd_famille"]?.GetValue<string>()) && doc is JsonObject achat)
            achat["couts_masques"] = new JsonArray([.. MasquerPrix(doc).Select(c => (JsonNode?)c)]);
        // Taux de TVA actifs du type : valeur à désigner dans les outils de lignes (lot 5, Q6).
        if (doc is JsonObject o && type?["tyd_code"]?.GetValue<string>() is { } code)
        {
            var definition = await x.EnvoyerAsync("GET", Chemin(RouteDefinition, code), null, ct);
            if (definition.Statut >= 400) return definition;
            o[CleTauxTva] = OperationsLignesBtp.TauxDisponibles(JsonSerializer.Deserialize<DefinitionType>(definition.Corps, Json)?.TauxTva ?? []);
        }
        return new ReponseInterne(r.Statut, doc!.ToJsonString());
    }

    /// <summary>Clé de la réponse de <c>lire_document</c> qui liste les taux de TVA actifs du type de la pièce.</summary>
    public const string CleTauxTva = "taux_tva_disponibles";

    // ------------------------------------------------------------------ réponse

    /// <summary>
    /// Résumé rendu à l'agent : pièce (identifiant, numéro, type, statut, version, tiers, objet), totaux recalculés par le
    /// serveur, avertissements (enregistrement et contrôles avant validation), lignes résumées (pour les opérations suivantes).
    /// </summary>
    internal static async Task<JsonObject> ResumeAsync(ExecutionOutil x, DocumentCompletBtp d, JsonObject? enregistrement, DefinitionType definition,
        CancellationToken ct, long? copieDe = null)
    {
        var e = d.Document;
        var avertissements = new JsonArray();
        foreach (var m in (enregistrement?["avertissements"] as JsonArray ?? [])) avertissements.Add(m?.DeepClone());
        var gestion = await x.EnvoyerAsync("GET", Chemin(RouteAvertissements, e.EntId, "action=" + ActionsDroits.Valider), null, ct);
        if (gestion.Statut < 400 && !string.IsNullOrWhiteSpace(gestion.Corps) && JsonNode.Parse(gestion.Corps) is JsonArray g)
            foreach (var m in g) avertissements.Add(m?.DeepClone());
        var o = new JsonObject
        {
            ["ent_id"] = e.EntId, ["ent_numero"] = e.EntNumero, ["type"] = definition.Type.TydCode,
            ["statut"] = definition.Statuts.FirstOrDefault(s => s.StdId == e.EntStdId)?.StdCode, ["ent_version"] = e.EntVersion,
            ["ent_verrouille"] = e.EntVerrouille, ["ent_tiers_id"] = e.EntTiersId, ["ent_objet"] = e.EntObjet, ["ent_modele"] = e.EntModele,
            ["ent_total_ht"] = e.EntTotalHt, ["ent_total_tva"] = e.EntTotalTva, ["ent_total_ttc"] = e.EntTotalTtc, ["ent_net_a_payer"] = e.EntNetAPayer,
            ["avertissements"] = avertissements,
            ["erreurs"] = (enregistrement?["erreurs"] as JsonArray)?.DeepClone() ?? new JsonArray(),
            ["lignes"] = new JsonArray([.. d.Lignes.OrderBy(l => l.LigChemin, StringComparer.Ordinal).ThenBy(l => l.LigOrdre).Select(l => (JsonNode?)new JsonObject
            {
                ["lig_id"] = l.LigId, ["lig_parent_id"] = l.LigParentId, ["lig_tyl_id"] = l.LigTylId, ["lig_numerotation"] = l.LigNumerotation,
                ["lig_code"] = l.LigCode, ["lig_libelle"] = l.LigLibelleBrut ?? l.LigLibelleAffiche ?? l.LigLibelleHtml, ["lig_qte"] = l.LigQte,
                ["lig_unt_code"] = l.LigUntCode, ["lig_pv"] = l.LigPv, ["lig_coef_remise"] = l.LigCoefRemise, ["lig_montant_ht"] = l.LigMontantHt,
            }.AvecAvancement(l))]),
        };
        if (copieDe is long c) o["copie_de"] = c;
        return o;
    }

    /// <summary>Avancement d'une ligne de situation (mode P ou Q saisi, % et quantité cumulés, précédents) ajouté au résumé ; rien hors d'un document d'avancement.</summary>
    private static JsonObject AvecAvancement(this JsonObject o, DocumentLigneBtp l)
    {
        if (string.IsNullOrEmpty(l.LigAvtMode)) return o;
        o["lig_avt_mode"] = l.LigAvtMode; o["lig_avt_valeur"] = l.LigAvtValeur; o["lig_avt_pct"] = l.LigAvtPct; o["lig_avt_qte_cumul"] = l.LigAvtQteCumul;
        o["lig_avt_pct_precedent"] = l.LigAvtPctPrecedent; o["lig_avt_qte_precedent"] = l.LigAvtQtePrecedent;
        o["lig_avt_qte_marche"] = l.LigAvtQteMarche; o["lig_avt_montant_cumul"] = l.LigAvtMontantCumul;
        return o;
    }
}
