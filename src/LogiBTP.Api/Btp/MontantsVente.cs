using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Droits.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Droit « montants de vente » (B1228A-M3) : sans lui, prix de vente, coefficients et totaux des pièces de vente ne quittent pas
/// le serveur. Un seul endroit : les réponses JSON des routes de <see cref="Regles"/> sont relues et leurs montants mis à null ;
/// les listes passent par leurs restrictions (<see cref="RestrictionListeAsync"/>), qui les écartent aussi des tris, des totaux et des
/// recherches. Les prix d'achat et de revient, et les pièces d'achat, restent visibles. Pièces de vente en lecture seule
/// (<see cref="Refusee"/>) : un montant masqué ne doit jamais être réenregistré à vide.
/// </summary>
public static partial class MontantsVente
{
    /// <summary>Nœud de droits (MONTANTS_VENTE dans client/src/app/codes.js).</summary>
    public const string Noeud = "montants_vente";

    /// <summary>Code du refus d'une route réservée à qui voit les montants de vente.</summary>
    public const string Refus = "MONTANTS_VENTE";

    /// <summary>Ce qu'une route sans le droit subit : refusée, ou montants masqués (toujours, pour une pièce de vente, ou hors décaissements).</summary>
    public enum Mode { Refuser, Masquer, PieceVente, Encaissements, Fiche }

    public sealed record Regle(string Prefixe, Mode Mode, string? Methodes = null);

    /// <summary>Routes concernées ; la plus précise l'emporte. Les listes ont leurs restrictions, la synthèse des fiches ses indicateurs.</summary>
    public static readonly IReadOnlyList<Regle> Regles =
    [
        new("/api/documents/{id}", Mode.PieceVente),
        new("/api/historique", Mode.Masquer),
        new("/api/lignes", Mode.Masquer),
        new("/api/structure", Mode.Masquer),
        new("/api/structure/{type}/{id}/echeances", Mode.Encaissements),
        new("/api/structure/achats", Mode.Encaissements),
        new("/api/structure/documents/{id}", Mode.PieceVente),
        new("/api/structure/revision", Mode.Refuser),
        new("/api/fiches/{type}/{id}", Mode.Fiche),
        new("/api/bibliotheque", Mode.Masquer),
        // Coefficients d'une famille, d'une nature, d'une période ou de la société : les réenregistrer masqués les viderait.
        new("/api/bibliotheque/familles", Mode.Refuser, "PUT"),
        new("/api/bibliotheque/natures", Mode.Refuser, "PUT"),
        new("/api/bibliotheque/periodes", Mode.Refuser, "PUT"),
        new("/api/bibliotheque/parametres", Mode.Refuser, "PUT"),
        new("/api/reglements", Mode.Encaissements),
        new("/api/relances", Mode.Refuser),
        new("/api/rentabilite", Mode.Refuser),
    ];

    /// <summary>Colonnes de montants de vente des listes, par source ; les pièces de vente seules pour les documents (<see cref="RestrictionListeAsync"/>).</summary>
    private static readonly Dictionary<string, string[]> ColonnesListe = new()
    {
        ["affaires"] = ["montant_marches", "facture_ht"], ["chantiers"] = ["montant_marches", "facture_ht"], ["marches"] = ["montant_ht", "facture_ht", "reste_a_facturer"],
        ["projets"] = ["montant_estime"], ["elements"] = ["coef_fg", "coef_benef", "coef_remise", "pv", "pv_net"], ["ordres"] = ["total_ht", "total_ttc", "net_a_payer"],
    };

    private static readonly string[] ColonnesPieces = ["total_ht", "total_ttc", "net_a_payer", "reste_du", "echu", "total_solde"];

    /// <summary>Indicateurs de vente de la synthèse des fiches (<see cref="SynthesesFiches"/>).</summary>
    private static readonly HashSet<string> Indicateurs = ["montant", "realise", "facture", "reste", "acomptes", "sans_commande", "marge", "marge_engagee"];

    /// <summary>Noms des champs JSON portant un montant ou un coefficient de vente ; coûts (pa, pr), quantités, taux et réglages gardés.</summary>
    [GeneratedRegex(@"(^|_)(pv|coef_(fg|benef|remise|fa|prorata)|montants?|total|ht|ttc|net|net_a_payer|prix|reste|cumul|facture|deduit|acompte|encaisse|pied_valeur|avt_valeur|base_calcul)($|_)")]
    private static partial Regex Montant();

    [GeneratedRegex(@"(^|_)(pa|pr|qte|pct|taux|precision|mode|type|date|id|code|nombre|rang|libelle|statut|etat|poids|surface|volume)($|_)")]
    private static partial Regex Autre();

    public static bool EstMontant(string cle) => Montant().IsMatch(cle) && !Autre().IsMatch(cle);

    /// <summary>Valeur chiffrée (nombre, ou texte d'un nombre) : un numéro de pièce ou un booléen de même nom reste lisible.</summary>
    private static bool EstNombre(JsonNode? n) => n is JsonValue v
        && (v.GetValueKind() == JsonValueKind.Number || (v.GetValueKind() == JsonValueKind.String && decimal.TryParse(v.ToString(), NumberStyles.Float, CultureInfo.InvariantCulture, out _)));

    /// <summary>L'utilisateur voit les montants de vente ; sans module Droits, tout est visible.</summary>
    public static async Task<bool> VisiblesAsync(IServiceProvider? services, Utilisateur u, CancellationToken ct) =>
        u.EstAdmin && u.Agent is null || services?.GetService<IDroits>() is not { } droits || await droits.AutoriseAsync(u, Noeud, ActionsDroits.Consulter, ct);

    /// <summary>Pièce de vente aux montants masqués ; un retour client reste au magasinier, qui l'écrit (prix cachés à l'écran seulement).</summary>
    public static bool TypeMasque(string famille, string code) => famille == FamillesDocument.Vente && code != TypesDocument.VRetour;

    /// <summary>Action refusée sur ce type sans le droit : tout ce qui réenregistre la pièce ou en crée une.</summary>
    public static bool Refusee(string famille, string code, string action) =>
        TypeMasque(famille, code) && action is not (ActionsDroits.Consulter or ActionsDroits.Transformer);

    /// <summary>Restriction d'une liste sans le droit : colonnes masquées, et montants des seules lignes de vente pour les documents.</summary>
    public static (IEnumerable<string> Colonnes, IReadOnlyList<string> ParType) RestrictionListe(string? source) => source switch
    {
        null => ([], []),
        SpecialisationListeBtp.SourceDocuments => ([], ColonnesPieces),
        _ => (ColonnesListe.GetValueOrDefault(source, []), []),
    };

    public static bool IndicateurMasque(string code) => Indicateurs.Contains(code);

    public static Regle? Trouver(string gabarit, string methode)
    {
        var g = RoutesDroits.Normaliser(gabarit);
        return Regles.Where(r => (r.Methodes is null || r.Methodes == methode) && (g == r.Prefixe || g.StartsWith(r.Prefixe + "/", StringComparison.Ordinal)))
            .OrderByDescending(r => r.Prefixe.Length).FirstOrDefault();
    }

    /// <summary>Montants à null dans tout le document JSON ; encaissements : seulement dans les objets de sens « E » (vente), sens hérité par ce qu'ils contiennent.</summary>
    public static void Masquer(JsonNode? noeud, Mode mode = Mode.Masquer, string? sens = null)
    {
        if (noeud is JsonArray t) { foreach (var x in t) Masquer(x, mode, sens); return; }
        if (noeud is not JsonObject o) return;
        if (o.TryGetPropertyValue("sens", out var s) && s is JsonValue v && v.TryGetValue<string>(out var lu)) sens = lu;
        foreach (var (cle, valeur) in o.ToList())
        {
            if (EstNombre(valeur) && EstMontant(cle)) { if (mode != Mode.Encaissements || sens is null or "E") o[cle] = null; }
            else Masquer(valeur, mode, sens);
        }
    }

    /// <summary>Fiche : champs masqués déclarés comme les champs confidentiels (« masques »), donc jamais renvoyés à l'écriture ; un marché de sous-traitance est un achat.</summary>
    public static void MasquerFiche(JsonNode? racine, string type)
    {
        if (racine is not JsonObject o) return;
        if (o["indicateurs"] is JsonArray indicateurs)
        {
            foreach (var i in indicateurs.Where(i => i?["code"]?.GetValue<string>() is { } c && IndicateurMasque(c)).ToList()) indicateurs.Remove(i);
            return;
        }
        if (type is not (TypesFiche.Element or TypesFiche.Marche or TypesFiche.Projet or TypesFiche.Affaire or TypesFiche.Chantier) || o["valeurs"] is not JsonObject valeurs) return;
        if (type == TypesFiche.Marche && valeurs["sens"]?.ToString() == "ST") return;
        var masques = o["masques"] as JsonArray;
        foreach (var (cle, valeur) in valeurs.ToList())
        {
            if (!EstMontant(cle) || valeur is not null && !EstNombre(valeur)) continue;
            valeurs[cle] = null;
            if (masques is not null && !masques.Any(m => m?.ToString() == cle)) masques.Add(cle);
        }
    }

    private sealed record TypeSql(string Code, string Famille);

    private static async Task<TypeSql?> TypeAsync(HttpContext http)
    {
        if (!long.TryParse(http.Request.RouteValues["id"]?.ToString(), out var id)) return null;
        return await http.RequestServices.GetRequiredService<LogiBtpContext>().Database.SqlQuery<TypeSql>(
            $"SELECT t.tyd_code AS code, t.tyd_famille::text AS famille FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id WHERE d.ent_id = {id}")
            .FirstOrDefaultAsync(http.RequestAborted);
    }

    /// <summary>Intergiciel, après les droits : applique <see cref="Regles"/> aux utilisateurs sans le droit ; aucun coût pour les autres routes.</summary>
    public static IApplicationBuilder UseMontantsVente(this IApplicationBuilder app) => app.Use(async (http, suite) =>
    {
        if (http.GetEndpoint() is not RouteEndpoint { RoutePattern.RawText: { } gabarit } || Trouver(gabarit, http.Request.Method) is not { } regle
            || await VisiblesAsync(http.RequestServices, Utilisateur.Depuis(http), http.RequestAborted))
        {
            await suite(http);
            return;
        }
        if (regle.Mode == Mode.Refuser)
            throw new ExceptionMetier(StatusCodes.Status403Forbidden, Refus, "Votre profil ne donne pas accès aux montants de vente");
        if (regle.Mode == Mode.PieceVente && (await TypeAsync(http) is not { } type || !TypeMasque(type.Famille, type.Code)))
        {
            await suite(http);
            return;
        }
        var origine = http.Response.Body;
        await using var tampon = new MemoryStream();
        http.Response.Body = tampon;
        try { await suite(http); }
        finally { http.Response.Body = origine; }
        tampon.Position = 0;
        if (tampon.Length > 0 && http.Response.StatusCode < 300 && http.Response.ContentType?.StartsWith("application/json", StringComparison.OrdinalIgnoreCase) == true)
        {
            var json = await JsonNode.ParseAsync(tampon, cancellationToken: http.RequestAborted);
            if (regle.Mode == Mode.Fiche) MasquerFiche(json, http.Request.RouteValues["type"]?.ToString() ?? "");
            else Masquer(json, regle.Mode);
            if (regle.Mode == Mode.PieceVente && json is JsonObject o && o["document"] is JsonObject) o["montants_masques"] = true;
            var octets = JsonSerializer.SerializeToUtf8Bytes(json);
            http.Response.ContentLength = octets.Length;
            await origine.WriteAsync(octets, http.RequestAborted);
            return;
        }
        await tampon.CopyToAsync(origine, http.RequestAborted);
    });
}
