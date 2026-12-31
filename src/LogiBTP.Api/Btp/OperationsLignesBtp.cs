using System.Globalization;
using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Bibliotheque;
using LogiBTP.Bibliotheque.Web;
using LogiBTP.Calcul;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Metres;
using LogiBTP.Socle;

namespace LogiBTP.Api.Btp;

/// <summary>Refus d'un outil d'agent : statut HTTP, code (<see cref="ErreursMcpBtp"/>), message et détails.</summary>
public sealed class ErreurOutilMcp(int statut, string code, string message, JsonNode? details = null) : Exception(message)
{
    public int Statut { get; } = statut;
    public string Code { get; } = code;
    public JsonNode? Details { get; } = details;
}

/// <summary>
/// Opérations de lignes d'un agent IA sur un devis lu (module MCP, lot 7 ; ANALYSE-MODULE-MCP.md § 7.1) : ajouter un
/// élément de la bibliothèque (article, ouvrage avec sa composition, ensemble), changer une quantité, une désignation, une
/// remise, supprimer une ligne (et son sous-arbre), déplacer une ligne ou un chapitre. Aucune règle de calcul : le serveur
/// recalcule à l'enregistrement (moteur C#). Mêmes valeurs posées que l'appel de la bibliothèque du client
/// (<c>client/src/app/bibliotheque/appel.js</c> : <c>valeursArticle</c>, <c>contenuOuvrage</c>, <c>contenuEnsemble</c>) et que
/// le contexte d'insertion (<c>appliquerContexte</c>, <c>tauxParDefaut</c>) ; seules les lignes changent, jamais l'entête.
/// </summary>
public static class OperationsLignesBtp
{
    public const string Ajouter = "ajouter";
    public const string Quantite = "quantite";
    public const string Designation = "designation";
    public const string Remise = "remise";
    public const string Supprimer = "supprimer";
    public const string Deplacer = "deplacer";

    /// <summary>Opérations reconnues (ordre du schéma de l'outil).</summary>
    public static readonly string[] Operations = [Ajouter, Quantite, Designation, Remise, Supprimer, Deplacer];

    /// <summary>Nombre d'opérations par appel, au plus.</summary>
    public const int OperationsMax = 100;

    /// <summary>Longueur d'une désignation saisie par l'agent, au plus.</summary>
    public const int DesignationMax = 2000;

    private const string TypeOuvrage = TypeElement.Ouvrage;
    private const string TypeEnsemble = TypeElement.Ensemble;

    /// <summary>Types refusés par <c>ajouter</c> de <c>modifier_lignes</c> (poses par leurs outils propres : <c>ajouter_texte</c>, <c>ajouter_pied</c>).</summary>
    private static readonly string[] TypesRefuses = [TypeElement.PostePied, TypeElement.Texte];

    /// <summary>Données de l'application des opérations : éléments de bibliothèque lus, taux de TVA du type.</summary>
    public sealed record Contexte(IReadOnlyDictionary<long, ElementDetailDto> Elements, IReadOnlyList<TauxTva> Taux, string? Famille = null, string? Type = null);

    /// <summary>Options JSON de l'API (noms snake_case, décimaux acceptés en chaîne).</summary>
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowReadingFromString,
    };

    private static ErreurOutilMcp Refus(string code, string message, int? index = null, long? ligne = null)
    {
        var details = new JsonObject();
        if (index is int i) details["operation"] = i;
        if (ligne is long l) details["lig_id"] = l;
        return new ErreurOutilMcp(422, code, message, details);
    }

    /// <summary>Identifiants des éléments de bibliothèque à lire avant d'appliquer les opérations.</summary>
    public static IReadOnlyList<long> ElementsDemandes(JsonArray? operations) =>
        (operations ?? []).OfType<JsonObject>().Where(o => Texte(o["op"]) == Ajouter).Select(o => Entier(o["element_id"])).OfType<long>().Distinct().ToList();

    /// <summary>
    /// Applique les opérations, dans l'ordre, au document lu (modifié sur place). Refus (422) à la première opération
    /// invalide : rien n'est enregistré.
    /// </summary>
    public static void Appliquer(DocumentCompletBtp d, JsonArray? operations, Contexte c)
    {
        var ops = operations ?? [];
        if (ops.Count > OperationsMax) throw Refus(ErreursMcpBtp.Operation, $"Au plus {OperationsMax} opérations par appel");
        var prochain = NouvelId(d);
        for (var i = 0; i < ops.Count; i++)
        {
            if (ops[i] is not JsonObject o) throw Refus(ErreursMcpBtp.Operation, "Opération attendue sous forme d'objet", i);
            switch (Texte(o["op"]))
            {
                case Ajouter: AjouterElement(d, o, c, i, ref prochain); break;
                case Quantite:
                {
                    var l = LigneChiffree(d, o, i);
                    l.LigQte = Nombre(o["valeur"]) ?? throw Refus(ErreursMcpBtp.Operation, "Quantité attendue (valeur)", i);
                    // Quantité saisie : elle ne suit plus le métré (apresModification du client).
                    if (l.LigQteSource == "M") l.LigQteSource = "S";
                    break;
                }
                case Designation:
                {
                    var l = Ligne(d, o, i);
                    var t = Texte(o["valeur"])?.Trim();
                    if (string.IsNullOrEmpty(t) || t.Length > DesignationMax) throw Refus(ErreursMcpBtp.Operation, $"Désignation attendue (1 à {DesignationMax} caractères)", i);
                    l.LigLibelleHtml = Libelles.EchapperHtml(t);
                    break;
                }
                case Remise:
                {
                    var l = LigneChiffree(d, o, i);
                    var p = Nombre(o["pourcentage"]);
                    if (p is not decimal pc || pc < 0 || pc >= 100) throw Refus(ErreursMcpBtp.Operation, "Remise en % attendue (pourcentage, de 0 à moins de 100)", i);
                    // Seul le coefficient est enregistré (saisie en % convertie).
                    l.LigCoefRemise = ArrondiCalcul.Arr6(1 - pc / 100);
                    break;
                }
                case Supprimer: SupprimerLigne(d, Ligne(d, o, i).LigId); break;
                case Deplacer: DeplacerLigne(d, o, c, i); break;
                default: throw Refus(ErreursMcpBtp.Operation, $"Opération inconnue (attendue : {string.Join(", ", Operations)})", i);
            }
        }
    }

    // ------------------------------------------------------------------ lignes

    private static DocumentLigneBtp Ligne(DocumentCompletBtp d, JsonObject o, int i)
    {
        var id = Entier(o["lig_id"]) ?? throw Refus(ErreursMcpBtp.Operation, "Ligne attendue (lig_id)", i);
        return d.Lignes.FirstOrDefault(l => l.LigId == id) ?? throw Refus(ErreursMcpBtp.Ligne, $"Ligne {id} absente du document", i, id);
    }

    private static DocumentLigneBtp LigneChiffree(DocumentCompletBtp d, JsonObject o, int i)
    {
        var l = Ligne(d, o, i);
        if (!TL.EstChiffree(l)) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} n'est ni un élément ni un ouvrage", i, l.LigId);
        return l;
    }

    private static Dictionary<long, DocumentLigneBtp> Index(DocumentCompletBtp d) => d.Lignes.ToDictionary(l => l.LigId);

    private static IEnumerable<DocumentLigneBtp> Ancetres(Dictionary<long, DocumentLigneBtp> index, long? parent)
    {
        for (var p = parent; p is long id && index.TryGetValue(id, out var l); p = l.LigParentId) yield return l;
    }

    private static HashSet<long> SousArbre(DocumentCompletBtp d, long racine)
    {
        var ids = new HashSet<long> { racine };
        for (var ajout = true; ajout;)
        {
            ajout = false;
            foreach (var l in d.Lignes)
                if (l.LigParentId is long p && ids.Contains(p) && ids.Add(l.LigId)) ajout = true;
        }
        return ids;
    }

    /// <summary>Taux d'une ligne de prix hors ouvrage : titre le plus proche porteur d'un taux, sinon taux du document, sinon taux par défaut.</summary>
    public static int? TauxParDefaut(DocumentCompletBtp d, long? parent, IReadOnlyList<TauxTva> taux)
    {
        var titre = Ancetres(Index(d), parent).FirstOrDefault(t => t.LigTylId == TL.Titre && t.LigTvaId is not null)?.LigTvaId;
        if (titre is not null) return titre;
        if (d.Document.EntTvaId is int e && taux.Any(t => t.TtvId == e)) return e;
        return (taux.FirstOrDefault(t => t.TtvDefaut) ?? taux.FirstOrDefault())?.TtvId;
    }

    /// <summary>
    /// Taux de TVA désigné par valeur (« 20 », « 10 », « 5.5 », nombre ou texte) parmi les taux actifs du type : un seul taux
    /// de cette valeur, sinon refus 422 (<see cref="ErreursMcpBtp.TvaInconnue"/> si aucun, <see cref="ErreursMcpBtp.TvaAmbigue"/>
    /// si plusieurs), avec les taux disponibles en détails. Jamais deviné parmi plusieurs (autoliquidation, exonération à 0 %…).
    /// Pour une ligne sans désignation, <see cref="TauxParDefaut"/> reste la règle.
    /// </summary>
    public static int ResoudreTaux(IReadOnlyList<TauxTva> taux, JsonNode? valeur)
    {
        var disponibles = new JsonArray([.. taux.Where(t => t.TtvActif).Select(t => (JsonNode?)DecrireTaux(t))]);
        if (valeur is JsonValue js && js.TryGetValue<string>(out var code) && !string.IsNullOrWhiteSpace(code)
            && taux.FirstOrDefault(t => t.TtvActif && string.Equals(t.TtvCode, code.Trim(), StringComparison.OrdinalIgnoreCase)) is { } parCode)
            return parCode.TtvId;
        var v = Nombre(valeur) ?? throw Refus(ErreursMcpBtp.TvaInconnue, "Taux de TVA attendu en valeur (ex. 20, 10, 5.5) ou en code (ex. AL20)", disponibles);
        var trouves = taux.Where(t => t.TtvActif && t.TtvTaux == v).ToList();
        if (trouves.Count > 1)
        {
            // Valeur partagée (autoliquidation, intracommunautaire…) : le taux de la catégorie normale l'emporte s'il est unique.
            var normaux = trouves.Where(t => t.TtvCategorie == "N").ToList();
            if (normaux.Count == 1) return normaux[0].TtvId;
            if (normaux.Count > 1 && normaux.Count(t => t.TtvDefaut) == 1) return normaux.Single(t => t.TtvDefaut).TtvId;
        }
        return trouves.Count switch
        {
            1 => trouves[0].TtvId,
            0 => throw Refus(ErreursMcpBtp.TvaInconnue, $"Aucun taux de TVA actif à {v.ToString(CultureInfo.InvariantCulture)} % pour ce type de pièce", disponibles),
            _ => throw Refus(ErreursMcpBtp.TvaAmbigue,
                $"Plusieurs taux de TVA actifs à {v.ToString(CultureInfo.InvariantCulture)} % ({string.Join(", ", trouves.Select(t => t.TtvCode))}) : désignation refusée", disponibles),
        };
    }

    /// <summary>Taux rendu à l'agent par <c>lire_document</c> et dans les refus de TVA : valeur à désigner, code, libellé, catégorie, taux par défaut.</summary>
    public static JsonObject DecrireTaux(TauxTva t) => new()
    {
        ["taux"] = t.TtvTaux, ["ttv_code"] = t.TtvCode, ["ttv_libelle"] = t.TtvLibelle, ["ttv_categorie"] = t.TtvCategorie, ["ttv_defaut"] = t.TtvDefaut,
    };

    /// <summary>Taux de TVA actifs du type, tels que lus par <c>lire_document</c> (valeur à désigner dans les outils de lignes).</summary>
    public static JsonArray TauxDisponibles(IEnumerable<TauxTva> taux) =>
        new([.. taux.Where(t => t.TtvActif).OrderBy(t => t.TtvOrdre).Select(t => (JsonNode?)DecrireTaux(t))]);

    private static ErreurOutilMcp Refus(string code, string message, JsonNode tauxDisponibles) =>
        new(422, code, message, new JsonObject { ["taux_disponibles"] = tauxDisponibles });

    /// <summary>
    /// Ligne libre (outil <c>ajouter_ligne_libre</c>) : ELEMENT sans article, prix de vente fixé. Désignation encodée (<c>EchapperHtml</c>),
    /// unité du référentiel des unités actives (code ou synonyme, refus sinon), nature obligatoire parmi les natures actives (code),
    /// PV fixé obligatoire. Déboursé (<c>pa</c>) et coefficients (<c>coef_fg</c>, <c>coef_benef</c>) facultatifs, refusés sous le
    /// garde-fou COUTS (<paramref name="couts"/>) ; le serveur recalcule. TVA : <paramref name="tva"/> désignée, sinon <see cref="TauxParDefaut"/> à la pose.
    /// </summary>
    public static DocumentLigneBtp LigneLibre(IReadOnlyDictionary<string, JsonNode?> a, IReadOnlyList<Unite> unites, IReadOnlyList<NatureDto> natures, int? tva, bool couts)
    {
        var designation = Texte(a.GetValueOrDefault("designation"))?.Trim();
        if (string.IsNullOrEmpty(designation) || designation.Length > DesignationMax) throw Refus(ErreursMcpBtp.Operation, $"Désignation attendue (1 à {DesignationMax} caractères)");
        var quantite = a.GetValueOrDefault("quantite") is { } q ? Nombre(q) ?? throw Refus(ErreursMcpBtp.Operation, "Quantité invalide (nombre attendu)") : 1m;
        var pv = Nombre(a.GetValueOrDefault("pv"));
        if (pv is not decimal prix || prix < 0) throw Refus(ErreursMcpBtp.PvAbsent, "Prix de vente fixé attendu (pv, nombre positif ou nul)");
        var couteux = new[] { "pa", "coef_fg", "coef_benef" }.Where(k => a.GetValueOrDefault(k) is not null).ToList();
        if (couts && couteux.Count > 0)
            throw new ErreurOutilMcp(422, ErreursMcpBtp.CoutsRefuses, $"Garde-fou COUTS actif : {string.Join(", ", couteux)} refusé(s) (déboursé et coefficients non modifiables)",
                new JsonObject { ["arguments_refuses"] = new JsonArray([.. couteux.Select(k => (JsonNode?)k)]) });
        decimal? Facultatif(string cle) => a.GetValueOrDefault(cle) is { } v ? Nombre(v) ?? throw Refus(ErreursMcpBtp.Operation, $"{cle} invalide (nombre attendu)") : null;

        var saisie = Texte(a.GetValueOrDefault("unite"))?.Trim();
        var unite = string.IsNullOrEmpty(saisie) ? null : unites.FirstOrDefault(u => u.UntActif
            && (string.Equals(u.UntCode, saisie, StringComparison.OrdinalIgnoreCase) || u.UntSynonymes.Any(s => string.Equals(s, saisie, StringComparison.OrdinalIgnoreCase))));
        if (unite is null)
            throw new ErreurOutilMcp(422, ErreursMcpBtp.UniteInconnue, $"Unité {(string.IsNullOrEmpty(saisie) ? "absente" : $"« {saisie} » inconnue")} du référentiel des unités",
                new JsonObject { ["unites_disponibles"] = new JsonArray([.. unites.Where(u => u.UntActif).Select(u => (JsonNode?)new JsonObject { ["code"] = u.UntCode, ["libelle"] = u.UntLibelle })]) });
        var code = Texte(a.GetValueOrDefault("nature"))?.Trim();
        var nature = string.IsNullOrEmpty(code) ? null : natures.FirstOrDefault(n => n.Actif && string.Equals(n.Code, code, StringComparison.OrdinalIgnoreCase));
        if (nature is null)
            throw new ErreurOutilMcp(422, ErreursMcpBtp.NatureInconnue, $"Nature {(string.IsNullOrEmpty(code) ? "obligatoire (nature)" : $"« {code} » inconnue")} : code d'une nature active attendu",
                new JsonObject { ["natures_disponibles"] = new JsonArray([.. natures.Where(n => n.Actif).Select(n => (JsonNode?)new JsonObject { ["code"] = n.Code, ["libelle"] = n.Libelle })]) });

        var ligne = new DocumentLigneBtp
        {
            LigTylId = TL.Element, LigLibelleHtml = Libelles.EchapperHtml(designation), LigQte = quantite, LigUntCode = unite.UntCode, LigNatId = nature.Id,
            LigPvFixe = true, LigPv = ArrondiCalcul.Arr6(prix), LigTvaId = tva,
        };
        if (Facultatif("pa") is decimal pa) ligne.LigPa = ArrondiCalcul.Arr6(pa);
        if (Facultatif("coef_fg") is decimal fg) ligne.LigCoefFg = ArrondiCalcul.Arr6(fg);
        if (Facultatif("coef_benef") is decimal benef) ligne.LigCoefBenef = ArrondiCalcul.Arr6(benef);
        return ligne;
    }

    /// <summary>
    /// Titre (outil <c>ajouter_titre</c>) : tranche sans quantité ni prix, libellé encodé (<c>EchapperHtml</c>). Sous-titre par <c>parent_id</c>
    /// (titre ou section), sinon par <c>apres_id</c> ou en fin de corps (<see cref="Inserer"/>). TVA facultative <paramref name="tva"/> portée
    /// par le titre : les lignes de prix posées dessous l'héritent (<see cref="TauxParDefaut"/>).
    /// </summary>
    public static DocumentLigneBtp Titre(IReadOnlyDictionary<string, JsonNode?> a, int? tva)
    {
        var libelle = Texte(a.GetValueOrDefault("libelle"))?.Trim();
        if (string.IsNullOrEmpty(libelle) || libelle.Length > DesignationMax) throw Refus(ErreursMcpBtp.Operation, $"Libellé attendu (1 à {DesignationMax} caractères)");
        return new DocumentLigneBtp { LigTylId = TL.Titre, LigLibelleHtml = Libelles.EchapperHtml(libelle), LigTvaId = tva };
    }

    /// <summary>
    /// Ligne de texte (outil <c>ajouter_texte</c>), sans prix : texte libre (<c>texte</c>, encodé par <c>EchapperHtml</c> comme la désignation) ou texte de
    /// la bibliothèque (<paramref name="element"/>, type TEXTE actif seulement, libellé et lien posés comme <c>contenuTexte</c> du client). L'un ou l'autre, jamais les deux.
    /// </summary>
    public static DocumentLigneBtp LigneTexte(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a, ElementDetailDto? element)
    {
        var libre = Texte(a.GetValueOrDefault("texte"))?.Trim();
        if (element is null)
        {
            if (string.IsNullOrEmpty(libre) || libre.Length > DesignationMax) throw Refus(ErreursMcpBtp.Operation, $"Texte attendu (1 à {DesignationMax} caractères) ou element_id d'un texte de bibliothèque");
            return new DocumentLigneBtp { LigTylId = TL.Texte, LigLibelleHtml = Libelles.EchapperHtml(libre) };
        }
        if (!string.IsNullOrEmpty(libre)) throw Refus(ErreursMcpBtp.Operation, "texte et element_id s'excluent : un texte libre ou un texte de bibliothèque");
        if (element.Type != TypeElement.Texte || !element.Actif)
            throw Refus(ErreursMcpBtp.Element, $"Élément {element.Code} : texte actif de la bibliothèque attendu (type {element.Type})");
        var bibDocument = d.Document.EntBibId is null || d.Document.EntBibId == element.BibId ? element.BibCode : null;
        return new DocumentLigneBtp
        {
            LigTylId = TL.Texte, LigCode = CalculElement.CodeAppel(element.BibCode, element.Code, bibDocument), LigLibelleHtml = element.LibelleHtml,
            LigProprietes = Proprietes(null, Lien(element, null, null)),
        };
    }

    /// <summary>
    /// Poste de pied de la bibliothèque (outil <c>ajouter_pied</c> ; jamais de pied libre) posé dans le pied du document (racine) ou d'une
    /// section racine (<c>parent_id</c> ; le moteur refuse un pied ailleurs, <c>PIED_RACINE</c>). Mêmes valeurs et même place que
    /// <c>valeursPoste</c> / <c>insererPoste</c> du client : un poste HT se place avant la ventilation TVA, les postes TTC et les
    /// sous-totaux de pied de sa portée ; un poste TTC à la fin de la racine, précédé d'une ligne de ventilation TVA s'il n'y en a pas.
    /// <c>valeur</c> (taux, montant ou coefficient) remplace celle de la bibliothèque ; <c>base_id</c> (sous-total de pied) est exigé pour une base LIGNE.
    /// Aucune base sur le déboursé : le garde-fou COUTS n'a rien à masquer. Rend la ligne posée (identifiant temporaire).
    /// </summary>
    public static DocumentLigneBtp InsererPied(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a, ElementDetailDto? element, IReadOnlyList<TauxTva> taux)
    {
        if (element is null) throw Refus(ErreursMcpBtp.Operation, "Poste de pied de la bibliothèque attendu (element_id) : pas de pied libre");
        if (element.Type != TypeElement.PostePied || !element.Actif || element.Poste is not { } p || string.IsNullOrEmpty(p.Niveau))
            throw Refus(ErreursMcpBtp.Element, $"Élément {element.Code} : poste de pied actif de la bibliothèque attendu (type {element.Type})");
        var ttc = p.Niveau == "TTC";
        var valeur = a.GetValueOrDefault("valeur") is { } v ? Nombre(v) ?? throw Refus(ErreursMcpBtp.Operation, "valeur invalide (nombre attendu)") : p.Valeur;
        if (valeur is not decimal val || val < 0) throw Refus(ErreursMcpBtp.Operation, "Valeur du poste attendue (nombre positif ou nul : taux, montant ou coefficient)");

        long? section = null;
        if (Entier(a.GetValueOrDefault("parent_id")) is long sid)
        {
            var s = d.Lignes.FirstOrDefault(l => l.LigId == sid) ?? throw Refus(ErreursMcpBtp.Ligne, $"Ligne {sid} absente du document", null, sid);
            if (s.LigTylId != TL.Section || s.LigParentId is not null) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {sid} n'est pas une section : un pied se pose à la racine ou dans une section", null, sid);
            if (ttc) throw Refus(ErreursMcpBtp.Operation, "Un poste de pied TTC se pose à la racine du document, jamais dans une section");
            section = sid;
        }

        var mode = p.Mode ?? "M";
        var @base = mode == "M" || string.IsNullOrEmpty(p.Base) || p.Base == "CUMUL" ? null : p.Base;
        long? baseId = null;
        if (@base == "LIGNE")
        {
            var bid = Entier(a.GetValueOrDefault("base_id")) ?? throw Refus(ErreursMcpBtp.Operation, "Base LIGNE : base_id (sous-total de pied placé avant le poste) attendu");
            if (d.Lignes.FirstOrDefault(l => l.LigId == bid)?.LigTylId != TL.SousTotal) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {bid} n'est pas un sous-total de pied", null, bid);
            baseId = bid;
        }

        var siblings = Freres(d, section);
        if (ttc && !siblings.Any(l => l.LigTylId == TL.Tva))
        {
            var tva = new DocumentLigneBtp { LigId = NouvelId(d), LigEntId = d.Document.EntId, LigTylId = TL.Tva, LigLibelleHtml = "TVA", LigParentId = section };
            d.Lignes.Add(tva);
            siblings.Add(tva);
        }
        var element_ = new JsonObject { ["element"] = Lien(element, null, null) };
        if (!string.IsNullOrEmpty(p.Genre)) element_["genre_poste"] = p.Genre;
        var bibDocument = d.Document.EntBibId is null || d.Document.EntBibId == element.BibId ? element.BibCode : null;
        var ligne = new DocumentLigneBtp
        {
            LigId = NouvelId(d), LigEntId = d.Document.EntId, LigParentId = section, LigTylId = ttc ? TL.PiedTtc : TL.PiedHt,
            LigCode = CalculElement.CodeAppel(element.BibCode, element.Code, bibDocument), LigArtId = element.Id, LigLibelleHtml = element.LibelleHtml,
            LigPiedMode = mode, LigPiedBase = @base, LigPiedBaseId = baseId, LigPiedSens = (short)(p.Sens == "AJOUT" ? 1 : -1), LigPiedValeur = val,
            LigPiedRetenue = p.Retenue, LigCptCode = string.IsNullOrEmpty(p.Compte) ? null : p.Compte,
            LigProprietes = JsonDocument.Parse(element_.ToJsonString()),
        };
        if (!string.IsNullOrEmpty(p.Tva)) ligne.LigTvaId = taux.FirstOrDefault(t => t.TtvCode == p.Tva)?.TtvId;
        d.Lignes.Add(ligne);
        var rang = siblings.Count;
        if (!ttc)
        {
            var suivant = siblings.Select((l, k) => (l, k)).FirstOrDefault(x => x.l.LigTylId == TL.Tva || x.l.LigTylId == TL.PiedTtc
                || (x.l.LigTylId == TL.SousTotal && siblings.Take(x.k).Any(TL.EstPied)));
            if (suivant.l is not null) rang = suivant.k;
        }
        siblings.Insert(rang, ligne);
        for (var k = 0; k < siblings.Count; k++) siblings[k].LigOrdre = k + 1;
        return ligne;
    }

    /// <summary>
    /// Prix d'une ligne ou d'un ouvrage (outil <c>modifier_prix</c>) : prix de vente fixé (<c>pv</c> : <c>lig_pv_fixe</c> vrai) ou retour au prix
    /// calculé (<c>fixe</c> faux, sans <c>pv</c>) ; déboursé (<c>pa</c>, ligne de prix seulement : celui d'un ouvrage vient de ses composantes) et
    /// coefficients (<c>coef_fg</c>, <c>coef_benef</c>) modifiables hors garde-fou COUTS, refusés sous COUTS (<paramref name="couts"/>).
    /// Titre, texte, pied : refusés. Le serveur recalcule ; aucune règle de calcul n'est portée ici.
    /// </summary>
    public static void ModifierPrix(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a, bool couts)
    {
        var l = Ligne(d, new JsonObject { ["lig_id"] = a.GetValueOrDefault("lig_id")?.DeepClone() }, 0);
        if (!TL.EstChiffree(l)) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} n'est ni un élément ni un ouvrage : pas de prix", null, l.LigId);
        var couteux = new[] { "pa", "coef_fg", "coef_benef" }.Where(k => a.GetValueOrDefault(k) is not null).ToList();
        if (couts && couteux.Count > 0)
            throw new ErreurOutilMcp(422, ErreursMcpBtp.CoutsRefuses, $"Garde-fou COUTS actif : {string.Join(", ", couteux)} refusé(s) (déboursé et coefficients non modifiables)",
                new JsonObject { ["arguments_refuses"] = new JsonArray([.. couteux.Select(k => (JsonNode?)k)]) });
        decimal? Facultatif(string cle) => a.GetValueOrDefault(cle) is { } v ? Nombre(v) ?? throw Refus(ErreursMcpBtp.Operation, $"{cle} invalide (nombre attendu)") : null;
        bool? fixe = null;
        if (a.GetValueOrDefault("fixe") is { } f)
            fixe = f is JsonValue jv && jv.TryGetValue<bool>(out var b) ? b : throw Refus(ErreursMcpBtp.Operation, "fixe invalide (booléen attendu)");
        var pv = Facultatif("pv");
        var pa = Facultatif("pa");
        var fg = Facultatif("coef_fg");
        var benef = Facultatif("coef_benef");
        if (pv is null && fixe is null && couteux.Count == 0) throw Refus(ErreursMcpBtp.Operation, "Rien à modifier : pv, fixe, pa, coef_fg ou coef_benef attendu");
        if (fixe == false && pv is not null) throw Refus(ErreursMcpBtp.Operation, "pv et fixe: false s'excluent : le retour au prix calculé ne porte pas de prix de vente");
        if (pv is < 0) throw Refus(ErreursMcpBtp.PvAbsent, "Prix de vente fixé invalide (pv, nombre positif ou nul)");
        if (pa is < 0) throw Refus(ErreursMcpBtp.Operation, "pa invalide (nombre positif ou nul)");
        if (pa is not null && l.LigTylId == TL.Ouvrage) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} est un ouvrage : son déboursé vient de ses composantes (pa refusé)", null, l.LigId);
        if (fg is <= 0 || benef is <= 0) throw Refus(ErreursMcpBtp.Operation, "Coefficient invalide (nombre strictement positif)");
        if (fixe == true && pv is null && l.LigPv is null) throw Refus(ErreursMcpBtp.PvAbsent, "Prix de vente fixé attendu (pv) : la ligne n'a pas de prix de vente");

        if (pv is decimal prix) { l.LigPv = ArrondiCalcul.Arr6(prix); l.LigPvFixe = true; }
        else if (fixe is bool x) l.LigPvFixe = x;
        if (pa is decimal deb) l.LigPa = ArrondiCalcul.Arr6(deb);
        if (fg is decimal cfg) l.LigCoefFg = ArrondiCalcul.Arr6(cfg);
        if (benef is decimal cb) l.LigCoefBenef = ArrondiCalcul.Arr6(cb);
    }

    private const string PrixVendu = "V";
    private const string PrixOption = "O";

    /// <summary>
    /// Option (outils <c>marquer_option</c> et <c>demarquer_option</c>, lot 16 des compléments) : pose <c>lig_type_prix</c> « O » sur un titre,
    /// un ouvrage ou une ligne de prix (ce que l'éditeur pose par le type de prix du panneau), ou le remet à « V ». Le moteur lit le type
    /// effectif par les ancêtres : une ligne déjà dans une option (ou une variante, un pour mémoire, des frais) ne se marque ni ne se démarque
    /// seule. Aucune règle de calcul ici : le serveur recalcule, l'option reste hors des totaux vendus.
    /// </summary>
    public static void ChangerOption(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a, bool marquer)
    {
        var l = Ligne(d, new JsonObject { ["lig_id"] = a.GetValueOrDefault("lig_id")?.DeepClone() }, 0);
        if (l.LigTylId != TL.Titre && !TL.EstChiffree(l))
            throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} n'est ni un titre, ni un élément, ni un ouvrage : pas d'option possible", null, l.LigId);
        var propre = l.LigTypePrix ?? PrixVendu;
        var index = Index(d);
        if (Ancetres(index, l.LigParentId).FirstOrDefault(x => (x.LigTypePrix ?? PrixVendu) != PrixVendu) is { } englobant)
            throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} est déjà dans la tranche {englobant.LigId} de type de prix « {englobant.LigTypePrix} » : agir sur cette tranche", null, l.LigId);
        if (marquer)
        {
            if (propre != PrixVendu && propre != PrixOption)
                throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} a un type de prix « {propre} » (ni vendu, ni option) : refusé", null, l.LigId);
            l.LigTypePrix = PrixOption;
        }
        else
        {
            if (propre != PrixOption) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} n'est pas une option", null, l.LigId);
            l.LigTypePrix = PrixVendu;
        }
        // Comme l'éditeur (regles.js, changement de lig_type_prix) : le type se pose sur tout le sous-arbre.
        foreach (var x in SousArbre(d, l.LigId).Where(x => x != l.LigId)) index[x].LigTypePrix = l.LigTypePrix;
    }

    /// <summary>Longueur maximale du script d'un métré posé par un agent.</summary>
    public const int ScriptMax = 20000;

    /// <summary>
    /// Métré en script d'une ligne de prix (outil <c>poser_metre</c>, lot 18 des compléments) : pose <c>metre.mtr_script</c> (le métré est créé
    /// au besoin, comme <c>creerMetre</c> de l'éditeur : unité de la ligne) et <c>lig_qte_source = M</c>. Le script est évalué par le moteur
    /// du serveur (<see cref="MoteurDevisBtp"/>, sans règle propre) avant tout enregistrement : une erreur du script, ou l'absence de
    /// « Renvoyer », refuse l'appel (<see cref="ErreursMcpBtp.MetreInvalide"/>, message et position du moteur). La quantité de la ligne est
    /// recalculée par l'enregistrement depuis le résultat du script.
    /// </summary>
    public static void PoserMetre(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a, IReadOnlyList<TauxTva> taux)
    {
        var l = LigneMetre(d, a);
        var script = Texte(a.GetValueOrDefault("script"));
        if (string.IsNullOrWhiteSpace(script) || script.Length > ScriptMax)
            throw Refus(ErreursMcpBtp.Operation, $"Script attendu (1 à {ScriptMax} caractères)", null, l.LigId);
        var metre = d.Metres.FirstOrDefault(m => m.MtrId == l.LigMtrId && m.MtrLigId == l.LigId);
        if (metre is null)
        {
            metre = new Metre { MtrId = NouvelId(d), MtrLigId = l.LigId, MtrUntCode = l.LigUntCode };
            d.Metres.Add(metre);
        }
        metre.MtrScript = script;
        l.LigMtrId = metre.MtrId;
        l.LigQteSource = "M";
        var calcul = MoteurDevisBtp.Calculer(new EntreeCalcul
        {
            Document = d.Document, Lignes = d.Lignes, TauxTva = [.. taux], Metres = d.Metres, Variables = d.Variables, Ventilations = d.Ventilations,
        });
        var diagnostic = calcul.Scripts.FirstOrDefault(x => x.MtrId == metre.MtrId);
        if (diagnostic is { Erreurs.Count: > 0 })
        {
            var premiere = diagnostic.Erreurs[0];
            throw new ErreurOutilMcp(422, ErreursMcpBtp.MetreInvalide, ScriptMetre.Message(premiere), new JsonObject
            {
                ["lig_id"] = l.LigId,
                ["erreurs"] = new JsonArray([.. diagnostic.Erreurs.Select(e => (JsonNode?)new JsonObject { ["code"] = e.Code, ["ligne"] = e.Ligne, ["colonne"] = e.Colonne, ["message"] = e.Message })]),
            });
        }
        if (diagnostic?.Resultat is null)
            throw new ErreurOutilMcp(422, ErreursMcpBtp.MetreInvalide, "Le script ne renvoie pas de quantité (instruction « Renvoyer » absente)", new JsonObject { ["lig_id"] = l.LigId });
    }

    /// <summary>
    /// Retire le métré d'une ligne de prix (outil <c>retirer_metre</c>) : métré et variables supprimés, <c>lig_mtr_id</c> vidé, quantité de nouveau
    /// saisie (<c>lig_qte_source = S</c>) ; <c>quantite</c> facultative, sinon la quantité saisie de la ligne est conservée. Refus si la ligne n'a pas de métré.
    /// </summary>
    public static void RetirerMetre(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a)
    {
        var l = LigneMetre(d, a);
        var metre = d.Metres.FirstOrDefault(m => m.MtrId == l.LigMtrId && m.MtrLigId == l.LigId)
            ?? throw new ErreurOutilMcp(422, ErreursMcpBtp.MetreAbsent, $"La ligne {l.LigId} n'a pas de métré", new JsonObject { ["lig_id"] = l.LigId });
        decimal? quantite = null;
        if (a.GetValueOrDefault("quantite") is { } q) quantite = Nombre(q) ?? throw Refus(ErreursMcpBtp.Operation, "quantite invalide (nombre attendu)", null, l.LigId);
        d.Metres.Remove(metre);
        d.Variables.RemoveAll(v => v.VarMtrId == metre.MtrId);
        l.LigMtrId = null;
        l.LigQteSource = "S";
        if (quantite is decimal n) l.LigQte = n;
    }

    /// <summary>
    /// Avancement d'une ligne de situation (outil <c>saisir_avancement_situation</c>, lot 21 ; saisie <c>avt:P</c> / <c>avt:Q</c> de l'éditeur) :
    /// pourcentage cumulé (mode P) ou quantité cumulée (mode Q), l'un ou l'autre ; jamais un prix ni un montant. Seule une ligne reprise de la
    /// commande (mode d'avancement posé par la transformation) se saisit. Les autres valeurs (montant cumulé, période) et le dépassement du marché
    /// sont calculés et contrôlés par le moteur du serveur à l'enregistrement.
    /// </summary>
    public static void SaisirAvancement(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a)
    {
        var l = Ligne(d, new JsonObject { ["lig_id"] = a.GetValueOrDefault("lig_id")?.DeepClone() }, 0);
        if (string.IsNullOrEmpty(l.LigAvtMode) || string.IsNullOrEmpty(d.Document.EntAvtPresentation))
            throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} n'est pas une ligne d'avancement de la situation", null, l.LigId);
        var pourcentage = a.GetValueOrDefault("pourcentage");
        var quantite = a.GetValueOrDefault("quantite_cumulee");
        if ((pourcentage is null) == (quantite is null))
            throw Refus(ErreursMcpBtp.AvancementInvalide, "Un pourcentage cumulé ou une quantité cumulée, l'un des deux seulement", null, l.LigId);
        var valeur = Nombre(pourcentage ?? quantite) ?? throw Refus(ErreursMcpBtp.AvancementInvalide, "Valeur invalide (nombre attendu)", null, l.LigId);
        if (valeur < 0) throw Refus(ErreursMcpBtp.AvancementInvalide, "L'avancement cumulé ne peut pas être négatif", null, l.LigId);
        l.LigAvtMode = pourcentage is not null ? "P" : "Q";
        l.LigAvtValeur = valeur;
    }

    /// <summary>
    /// Quantité d'une ligne chiffrée d'un avoir brouillon, outil <c>modifier_quantite_avoir</c> : nombre strictement positif (l'avoir reprend la
    /// facture, le serveur refuse au-delà du reliquat) ; la ligne ne suit plus son métré. Jamais de prix.
    /// </summary>
    public static void ModifierQuantite(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a)
    {
        var l = Ligne(d, new JsonObject { ["lig_id"] = a.GetValueOrDefault("lig_id")?.DeepClone() }, 0);
        if (!TL.EstChiffree(l) || l.LigIsEcartArrondi) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} n'est ni un élément ni un ouvrage", null, l.LigId);
        var q = Nombre(a.GetValueOrDefault("quantite")) ?? throw Refus(ErreursMcpBtp.Operation, "Quantité attendue (quantite)", null, l.LigId);
        if (q <= 0) throw Refus(ErreursMcpBtp.Operation, "La quantité d'un avoir est strictement positive", null, l.LigId);
        l.LigQte = q;
        if (l.LigQteSource == "M") l.LigQteSource = "S";
    }

    /// <summary>Désignation (objet) d'une pièce brouillon, outil <c>modifier_designation_situation</c> : texte brut de 1 à <see cref="DesignationMax"/> caractères.</summary>
    public static void ModifierDesignation(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a)
    {
        var designation = Texte(a.GetValueOrDefault("designation"))?.Trim();
        if (string.IsNullOrEmpty(designation) || designation.Length > DesignationMax)
            throw Refus(ErreursMcpBtp.Operation, $"designation attendue (1 à {DesignationMax} caractères)");
        d.Document.EntObjet = designation;
    }

    /// <summary>Ligne de prix (élément ou ouvrage, hors écart d'arrondi) qui peut porter un métré (<c>peutAvoirMetre</c> de l'éditeur).</summary>
    private static DocumentLigneBtp LigneMetre(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a)
    {
        var l = Ligne(d, new JsonObject { ["lig_id"] = a.GetValueOrDefault("lig_id")?.DeepClone() }, 0);
        if (!TL.EstChiffree(l) || l.LigIsEcartArrondi)
            throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} n'est ni un élément ni un ouvrage : pas de métré", null, l.LigId);
        return l;
    }

    private const string PrixVariante = "A";

    /// <summary>
    /// Unité d'option ou de variante (<c>Options.Unites</c> du module Document, <c>options.js</c> côté éditeur) : ligne de type de prix « O »
    /// ou « A » dont aucun ancêtre n'est en option ou variante. Refus si la ligne n'en est pas une.
    /// </summary>
    private static DocumentLigneBtp UniteOptionnelle(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a)
    {
        var l = Ligne(d, new JsonObject { ["lig_id"] = a.GetValueOrDefault("lig_id")?.DeepClone() }, 0);
        var propre = l.LigTypePrix ?? PrixVendu;
        if (propre is not (PrixOption or PrixVariante))
            throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} n'est ni une option ni une variante (type de prix « {propre} »)", null, l.LigId);
        if (Ancetres(Index(d), l.LigParentId).FirstOrDefault(x => (x.LigTypePrix ?? PrixVendu) != PrixVendu) is { } englobant)
            throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} est incluse dans la tranche {englobant.LigId} : choisir sur cette tranche", null, l.LigId);
        return l;
    }

    /// <summary>L'unité retenue passe en prix vendu, avec tout son sous-arbre (comme le choix de la transformation de l'éditeur).</summary>
    private static void Retenir(DocumentCompletBtp d, DocumentLigneBtp l)
    {
        var index = Index(d);
        foreach (var id in SousArbre(d, l.LigId)) index[id].LigTypePrix = PrixVendu;
        l.LigVarianteDeId = null;
    }

    /// <summary>
    /// Choix d'une option ou d'une variante (outils <c>retenir_option</c> et <c>ecarter_option</c>, lot 17 des compléments). Même choix que
    /// la fenêtre de transformation de l'éditeur (<c>choisirOptions</c>, <c>TransformationService</c>) : une unité retenue passe en prix
    /// vendu (retenir), une unité non retenue n'est pas reprise (écarter : la tranche, ligne ou ouvrage disparaît du brouillon avec tout
    /// son contenu). Une fois toutes les unités traitées, <c>Options.Unites</c> est vide et la transformation n'est plus refusée.
    /// </summary>
    public static void ChoisirOption(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a, bool retenir)
    {
        var l = UniteOptionnelle(d, a);
        if (retenir) Retenir(d, l);
        else SupprimerLigne(d, l.LigId);
    }

    /// <summary>
    /// Choix d'une variante (outil <c>choisir_variante</c>) : la variante désignée est retenue (prix vendu) ; sa ligne de base et les autres
    /// variantes de la même base sont écartées (une seule variante d'un groupe reste). Refus si la ligne n'est pas une variante d'une base du document.
    /// </summary>
    public static void ChoisirVariante(DocumentCompletBtp d, IReadOnlyDictionary<string, JsonNode?> a)
    {
        var l = UniteOptionnelle(d, a);
        var index = Index(d);
        if (l.LigTypePrix != PrixVariante || l.LigVarianteDeId is not long baseId || !index.ContainsKey(baseId))
            throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} n'est pas une variante d'une ligne du document", null, l.LigId);
        if (SousArbre(d, baseId).Contains(l.LigId))
            throw Refus(ErreursMcpBtp.Ligne, $"La variante {l.LigId} est dans le sous-arbre de sa base {baseId}", null, l.LigId);
        var autres = d.Lignes.Where(x => x.LigId != l.LigId && x.LigTypePrix == PrixVariante && x.LigVarianteDeId == baseId).Select(x => x.LigId).ToList();
        Retenir(d, l);
        foreach (var id in autres) if (d.Lignes.Any(x => x.LigId == id)) SupprimerLigne(d, id);
        SupprimerLigne(d, baseId);
    }

    /// <summary>Identifiant temporaire (négatif) d'une nouvelle ligne : sous tous ceux du document (lignes, métrés, variables).</summary>
    public static long NouvelId(DocumentCompletBtp d) =>
        Math.Min(0, d.Lignes.Select(l => l.LigId).Concat(d.Metres.Select(m => m.MtrId)).Concat(d.Variables.Select(v => v.VarId)).DefaultIfEmpty(0).Min()) - 1;

    /// <summary>
    /// Pose une ligne neuve (de nouveau <see cref="NouvelId"/> si son identifiant est nul) dans le document lu : position par
    /// <c>parent_id</c> ou <c>apres_id</c> des arguments (sinon fin du corps, avant le pied), contexte de la tranche et TVA par
    /// défaut. Base commune des outils d'une opération (un outil = un enregistrement, le serveur recalcule).
    /// </summary>
    public static DocumentLigneBtp Inserer(DocumentCompletBtp d, DocumentLigneBtp ligne, IReadOnlyDictionary<string, JsonNode?> arguments, IReadOnlyList<TauxTva> taux)
    {
        var position = new JsonObject { ["parent_id"] = arguments.GetValueOrDefault("parent_id")?.DeepClone(), ["apres_id"] = arguments.GetValueOrDefault("apres_id")?.DeepClone() };
        var (parent, apres) = Position(d, position, null);
        if (ligne.LigId == 0) ligne.LigId = NouvelId(d);
        ligne.LigEntId = d.Document.EntId;
        d.Lignes.Add(ligne);
        Placer(d, ligne, parent, apres);
        Contextualiser(d, ligne, taux);
        return ligne;
    }

    /// <summary>
    /// Parent et rang d'insertion : après la ligne <c>apres_id</c> (même parent), dans la tranche <c>parent_id</c> (avant
    /// ses lignes de pied), sinon à la fin du corps (dernière section s'il y en a, avant le pied). Parent : titre ou section.
    /// </summary>
    private static (long? Parent, long? Apres) Position(DocumentCompletBtp d, JsonObject o, int? i)
    {
        var index = Index(d);
        if (Entier(o["apres_id"]) is long apres)
        {
            if (!index.TryGetValue(apres, out var a)) throw Refus(ErreursMcpBtp.Ligne, $"Ligne {apres} absente du document", i, apres);
            if (a.LigParentId is long p && !TL.EstTranche(index[p])) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {apres} est une composante d'ouvrage", i, apres);
            return (a.LigParentId, apres);
        }
        if (Entier(o["parent_id"]) is long parent)
        {
            if (!index.TryGetValue(parent, out var t)) throw Refus(ErreursMcpBtp.Ligne, $"Ligne {parent} absente du document", i, parent);
            if (!TL.EstTranche(t)) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {parent} n'est ni un titre ni une section", i, parent);
            return (parent, null);
        }
        var section = Freres(d, null).LastOrDefault(l => l.LigTylId == TL.Section);
        return (section?.LigId, null);
    }

    private static List<DocumentLigneBtp> Freres(DocumentCompletBtp d, long? parent) =>
        d.Lignes.Where(l => l.LigParentId == parent).OrderBy(l => l.LigOrdre).ThenBy(l => l.LigId).ToList();

    /// <summary>Place la ligne parmi ses nouveaux frères (après <paramref name="apres"/>, sinon avant le pied) ; ordres renumérotés.</summary>
    private static void Placer(DocumentCompletBtp d, DocumentLigneBtp ligne, long? parent, long? apres)
    {
        var ancien = ligne.LigParentId;
        ligne.LigParentId = parent;
        var freres = Freres(d, parent).Where(l => l.LigId != ligne.LigId).ToList();
        var rang = apres is long a ? freres.FindIndex(l => l.LigId == a) + 1 : freres.FindIndex(TL.EstPied) is var p and >= 0 ? p : freres.Count;
        freres.Insert(rang, ligne);
        for (var k = 0; k < freres.Count; k++) freres[k].LigOrdre = k + 1;
        if (ancien != parent)
        {
            var restes = Freres(d, ancien);
            for (var k = 0; k < restes.Count; k++) restes[k].LigOrdre = k + 1;
        }
    }

    /// <summary>Contexte d'une ligne posée hors ouvrage (appliquerContexte du client) : type de prix et impression de la tranche, taux de TVA.</summary>
    private static void Contextualiser(DocumentCompletBtp d, DocumentLigneBtp l, IReadOnlyList<TauxTva> taux)
    {
        var index = Index(d);
        if (l.LigParentId is long p && index.TryGetValue(p, out var parent))
        {
            if (parent.LigTypePrix != "V")
                foreach (var x in SousArbre(d, l.LigId)) index[x].LigTypePrix = parent.LigTypePrix;
            if (parent.LigIsNonEditee)
                foreach (var x in SousArbre(d, l.LigId)) index[x].LigIsNonEditee = true;
        }
        if (TL.EstChiffree(l))
        {
            l.LigTvaId ??= TauxParDefaut(d, l.LigParentId, taux);
            l.LigTauxTva = null;
            foreach (var x in SousArbre(d, l.LigId).Where(x => x != l.LigId).Select(x => index[x]).Where(TL.EstChiffree))
            {
                x.LigTvaId = null;
                x.LigTauxTva = null;
            }
        }
        else if (TL.EstTranche(l))
        {
            // Tranche insérée (ensemble) : ses lignes de prix hors ouvrage sans taux prennent le taux par défaut.
            foreach (var x in SousArbre(d, l.LigId).Where(x => x != l.LigId).Select(x => index[x]))
            {
                if (!TL.EstChiffree(x) || x.LigTvaId is not null || Ancetres(index, x.LigParentId).Any(a => a.LigTylId == TL.Ouvrage)) continue;
                x.LigTvaId = TauxParDefaut(d, x.LigParentId, taux);
            }
        }
    }

    private static void SupprimerLigne(DocumentCompletBtp d, long id)
    {
        var ids = SousArbre(d, id);
        var parent = d.Lignes.First(l => l.LigId == id).LigParentId;
        d.Lignes.RemoveAll(l => ids.Contains(l.LigId));
        foreach (var l in d.Lignes)
        {
            if (l.LigVarianteDeId is long v && ids.Contains(v)) l.LigVarianteDeId = null;
            if (l.LigStDepuisId is long s && ids.Contains(s)) l.LigStDepuisId = null;
            if (l.LigPiedBaseId is long b && ids.Contains(b)) l.LigPiedBaseId = null;
        }
        // Compléments qui suivent les lignes : métrés, variables, clés de ventilation des frais annexes.
        var metres = d.Metres.Where(m => m.MtrLigId is long ml && ids.Contains(ml)).Select(m => m.MtrId).ToHashSet();
        d.Metres.RemoveAll(m => metres.Contains(m.MtrId));
        d.Variables.RemoveAll(v => v.VarLigId is long l && ids.Contains(l) || v.VarMtrId is long m && metres.Contains(m));
        d.Ventilations.RemoveAll(v => v.VfrSourceLigId is long s && ids.Contains(s) || v.VfrLigId is long l && ids.Contains(l));
        d.VentilationsLignes.RemoveAll(v => ids.Contains(v.VflSourceLigId) || ids.Contains(v.VflLigId));
        var restes = Freres(d, parent);
        for (var k = 0; k < restes.Count; k++) restes[k].LigOrdre = k + 1;
    }

    private static void DeplacerLigne(DocumentCompletBtp d, JsonObject o, Contexte c, int i)
    {
        var l = Ligne(d, o, i);
        var index = Index(d);
        if (TL.EstPied(l) || l.LigTylId == TL.Section) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} ne se déplace pas (pied ou section)", i, l.LigId);
        if (l.LigParentId is long p && !TL.EstTranche(index[p])) throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} est une composante d'ouvrage", i, l.LigId);
        if (Entier(o["apres_id"]) is null && Entier(o["parent_id"]) is null) throw Refus(ErreursMcpBtp.Operation, "Destination attendue (apres_id ou parent_id)", i);
        var (parent, apres) = Position(d, o, i);
        var sousArbre = SousArbre(d, l.LigId);
        if (parent is long x && sousArbre.Contains(x) || apres is long a && sousArbre.Contains(a))
            throw Refus(ErreursMcpBtp.Ligne, $"La ligne {l.LigId} ne se déplace pas dans son propre contenu", i, l.LigId);
        Placer(d, l, parent, apres);
        Contextualiser(d, l, c.Taux);
    }

    // ------------------------------------------------------------------ bibliothèque

    private static void AjouterElement(DocumentCompletBtp d, JsonObject o, Contexte c, int i, ref long prochain)
    {
        var id = Entier(o["element_id"]) ?? throw Refus(ErreursMcpBtp.Operation, "Élément de bibliothèque attendu (element_id)", i);
        if (!c.Elements.TryGetValue(id, out var e)) throw Refus(ErreursMcpBtp.Element, $"Élément {id} introuvable", i);
        if (TypesRefuses.Contains(e.Type) || !e.Actif) throw Refus(ErreursMcpBtp.Element, $"Élément {e.Code} : type {e.Type} non inséré par un agent, ou élément inactif", i);
        var quantite = Nombre(o["quantite"]) ?? 1m;
        var (parent, apres) = Position(d, o, i);
        var bibDocument = d.Document.EntBibId is null || d.Document.EntBibId == e.BibId ? e.BibCode : null;
        DocumentLigneBtp racine;
        if (e.Type is TypeOuvrage or TypeEnsemble)
        {
            racine = Composition(d, e, e.Type == TypeOuvrage ? TL.Ouvrage : TL.Titre, i, ref prochain);
            racine.LigCode = CalculElement.CodeAppel(e.BibCode, e.Code, bibDocument);
            racine.LigArtId = e.Id;
            racine.LigNatId = e.NatId;
            racine.LigProprietes = Proprietes(racine.LigProprietes, Lien(e, e.Type == TypeOuvrage ? e.UniteStock : null, null));
            if (e.Type == TypeOuvrage)
            {
                Techniques(racine, e);
                racine.LigLibelleHtml = e.LibelleHtml;
                racine.LigUntCode = e.UniteStock;
                racine.LigQte = quantite;
                racine.LigCoefFg = ArrondiCalcul.Arr6(e.CoefFg);
                racine.LigCoefBenef = ArrondiCalcul.Arr6(e.CoefBenef);
                racine.LigCoefRemise = ArrondiCalcul.Arr6(e.CoefRemise);
                // PV fixe de l'ouvrage de la bibliothèque : imposé à la ligne (sinon, prix de la composition).
                racine.LigPvFixe = e.PvFixe;
                racine.LigPrecisionPv = PrecisionPv(e.Pv);
                if (e.PvFixe) racine.LigPv = e.Pv is decimal pv ? ArrondiCalcul.Arr6(pv) : null;
            }
            else
            {
                if (string.IsNullOrEmpty(racine.LigLibelleHtml)) racine.LigLibelleHtml = e.LibelleHtml;
                // Ensemble : la quantité d'appel est posée sur la tranche (elle multiplie ses lignes), sauf si son métré la donne.
                if (o["quantite"] is not null && racine.LigQteSource != "M") racine.LigQte = quantite;
            }
        }
        else
        {
            var (unite, ratio) = UniteLigne(e, c.Famille, c.Type);
            racine = new DocumentLigneBtp
            {
                LigId = prochain--, LigEntId = d.Document.EntId, LigTylId = TL.Element, LigQte = quantite, LigUntCode = unite,
                LigPa = e.Pa is decimal pa ? ArrondiCalcul.Arr6(pa * ratio) : null,
                LigCoefFg = ArrondiCalcul.Arr6(e.CoefFg), LigCoefBenef = ArrondiCalcul.Arr6(e.CoefBenef), LigCoefRemise = ArrondiCalcul.Arr6(e.CoefRemise),
                LigPvFixe = e.PvFixe, LigPv = e.PvFixe && e.Pv is decimal pv ? ArrondiCalcul.Arr6(pv * ratio) : null,
                LigPrecisionPv = PrecisionPv(e.Pv * ratio),
                LigCode = CalculElement.CodeAppel(e.BibCode, e.Code, bibDocument), LigArtId = e.Id, LigNatId = e.NatId, LigLibelleHtml = e.LibelleHtml,
                LigProprietes = Proprietes(null, Lien(e, unite, ratio)),
            };
            Techniques(racine, e);
            d.Lignes.Add(racine);
        }
        Placer(d, racine, parent, apres);
        Contextualiser(d, racine, c.Taux);
    }

    /// <summary>
    /// Composition d'un ouvrage (racine OUVRAGE) ou d'un ensemble (racine TITRE) ajoutée au document avec de nouveaux ID
    /// temporaires (négatifs) : lignes, métrés et variables ; références internes renumérotées, externes retirées.
    /// </summary>
    private static DocumentLigneBtp Composition(DocumentCompletBtp d, ElementDetailDto e, short typeRacine, int i, ref long prochain)
    {
        var c = e.Composition is { ValueKind: JsonValueKind.Object } x ? x : default;
        List<T> Liste<T>(string cle) => c.ValueKind == JsonValueKind.Object && c.TryGetProperty(cle, out var v) && v.ValueKind == JsonValueKind.Array
            ? v.Deserialize<List<T>>(Json) ?? [] : [];
        var mode = c.ValueKind == JsonValueKind.Object && c.TryGetProperty("mode", out var m0) && m0.ValueKind == JsonValueKind.String ? m0.GetString() : "V";
        if (mode == "B") mode = null;
        var lignes = Liste<DocumentLigneBtp>("lignes");
        var metres = Liste<Metre>("metres");
        var variables = Liste<VariableDefinition>("variables");
        var source = lignes.FirstOrDefault(l => l.LigParentId is null && l.LigTylId == typeRacine)
            ?? throw Refus(ErreursMcpBtp.Element, $"Élément {e.Code} sans composition", i);
        var lig = new Dictionary<long, long>();
        foreach (var l in lignes) lig[l.LigId] = prochain--;
        var mtr = new Dictionary<long, long>();
        foreach (var m in metres) mtr[m.MtrId] = prochain--;
        static long? Map(Dictionary<long, long> t, long? id) => id is long v && t.TryGetValue(v, out var r) ? r : null;
        var racine = lig[source.LigId];
        foreach (var l in lignes)
        {
            l.LigId = lig[l.LigId];
            l.LigEntId = d.Document.EntId;
            l.LigParentId = Map(lig, l.LigParentId);
            l.LigStDepuisId = Map(lig, l.LigStDepuisId);
            l.LigVarianteDeId = Map(lig, l.LigVarianteDeId);
            l.LigPiedBaseId = Map(lig, l.LigPiedBaseId);
            l.LigOrigineId = null;
            // Mode de calcul de la composition (T1223d) : prix du document = prix de la bibliothèque.
            if (l.LigTylId == TL.Ouvrage && string.IsNullOrEmpty(l.LigModeCalculOuvrage)) l.LigModeCalculOuvrage = mode;
            l.LigMtrId = Map(mtr, l.LigMtrId);
            if (!l.LigNumManuelle) l.LigNumerotation = null;
        }
        foreach (var m in metres)
        {
            m.MtrId = mtr[m.MtrId];
            m.MtrLigId = m.MtrLigId is long ancien && lig.TryGetValue(ancien, out var ml) ? ml : racine;
            m.MtrEntId = null;
        }
        foreach (var v in variables)
        {
            v.VarId = prochain--;
            v.VarEntId = d.Document.EntId;
            v.VarLigId = Map(lig, v.VarLigId);
            v.VarMtrId = Map(mtr, v.VarMtrId);
        }
        d.Lignes.AddRange(lignes);
        d.Metres.AddRange(metres);
        d.Variables.AddRange(variables);
        return lignes.First(l => l.LigId == racine);
    }

    /// <summary>
    /// Précision du PV d'une ligne (T1223d, S7-8) : décimales utiles du prix de la bibliothèque dans l'unité de la ligne, de
    /// 2 à 4 ; les montants restent à la précision du document. Réplique de precisionPv (bibliotheque/appel.js).
    /// </summary>
    public static short PrecisionPv(decimal? pv)
    {
        if (pv is not decimal v) return 2;
        var v4 = ArrondiCalcul.Arrondir(v, 4);
        return ArrondiCalcul.Arrondir(v, 2) == v4 ? (short)2 : ArrondiCalcul.Arrondir(v, 3) == v4 ? (short)3 : (short)4;
    }

    /// <summary>
    /// Unité de l'article selon le sens de la pièce : pièce de stock, demande d'achat ou d'approvisionnement → unité de
    /// stock (T1231a, M2) ; achat → unité d'achat ; vente ou famille inconnue → unité de vente ; à défaut, l'unité de
    /// stock. Réplique de uniteSens (bibliotheque/appel.js).
    /// </summary>
    public static string UniteSens(ElementDetailDto e, string? famille = null, string? type = null)
    {
        if (famille == FamillesDocument.Stock || TypesDocument.EnUniteStock.Contains(type)) return e.UniteStock;
        var unite = famille is FamillesDocument.Achat or FamillesDocument.SousTraitance ? e.UniteAchat : e.UniteVente;
        return string.IsNullOrEmpty(unite) ? e.UniteStock : unite;
    }

    /// <summary>Unité de la ligne d'un article (selon le sens de la pièce, voir UniteSens) et quantité en unité de stock pour 1 unité.</summary>
    public static (string Unite, decimal Ratio) UniteLigne(ElementDetailDto e, string? famille = null, string? type = null)
    {
        var unite = UniteSens(e, famille, type);
        try
        {
            return (unite, CalculElement.Ratio(unite, Entree(e)));
        }
        catch (ErreurCalcul)
        {
            return (e.UniteStock, 1m);
        }
    }

    private static EntreeElement Entree(ElementDetailDto e) => new()
    {
        UniteStock = e.UniteStock,
        Unites = e.Unites.ValueKind == JsonValueKind.Array ? e.Unites.Deserialize<List<UniteElement>>(Json) ?? [] : [],
        Donnees = e.Donnees ?? [],
    };

    /// <summary>Données techniques de l'élément recopiées sur la ligne : dimensions converties de mm en mètres.</summary>
    private static void Techniques(DocumentLigneBtp l, ElementDetailDto e)
    {
        decimal? Lire(string cle) => e.Donnees is not null && e.Donnees.TryGetValue(cle, out var v) ? v : null;
        decimal? Metres(string cle) => Lire(cle) is decimal v ? ArrondiCalcul.Arr6(v / 1000) : null;
        l.LigPoids = Lire("poids") is decimal p ? ArrondiCalcul.Arr6(p) : null;
        l.LigSurface = Lire("surface") is decimal s ? ArrondiCalcul.Arr6(s) : null;
        l.LigVolume = Lire("volume") is decimal v ? ArrondiCalcul.Arr6(v) : null;
        l.LigHauteur = Metres("hauteur");
        l.LigLargeur = Metres("largeur");
        l.LigEpaisseur = Metres("epaisseur");
        l.LigLongueur = Metres("longueur");
    }

    /// <summary>Lien d'une ligne vers l'élément de la bibliothèque (lig_proprietes.element).</summary>
    private static JsonObject Lien(ElementDetailDto e, string? unite, decimal? ratio)
    {
        var o = new JsonObject { ["id"] = e.Id, ["bib"] = e.BibCode, ["code"] = e.Code, ["type"] = e.Type };
        if (unite is not null) o["unite"] = unite;
        if (ratio is decimal r) o["ratio"] = r.ToString(CultureInfo.InvariantCulture);
        return o;
    }

    private static JsonDocument Proprietes(JsonDocument? existantes, JsonObject element)
    {
        var o = existantes is not null && JsonNode.Parse(existantes.RootElement.GetRawText()) is JsonObject x ? x : new JsonObject();
        o["element"] = element;
        return JsonDocument.Parse(o.ToJsonString());
    }

    // ------------------------------------------------------------------ arguments

    public static string? Texte(JsonNode? n) => n is JsonValue v ? (v.TryGetValue<string>(out var s) ? s : v.ToJsonString()) : null;

    public static long? Entier(JsonNode? n) => n is JsonValue v
        ? v.TryGetValue<long>(out var l) ? l
        : v.TryGetValue<decimal>(out var m) && m == decimal.Truncate(m) ? (long)m
        : v.TryGetValue<string>(out var s) && long.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var p) ? p : null
        : null;

    public static decimal? Nombre(JsonNode? n) => n is JsonValue v
        ? v.TryGetValue<decimal>(out var m) ? m
        : v.TryGetValue<string>(out var s) && decimal.TryParse(s, NumberStyles.Number, CultureInfo.InvariantCulture, out var p) ? p : null
        : null;
}
