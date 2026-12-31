using System.Text.Json;
using System.Text.Json.Nodes;

namespace LogiBTP.Documents;

/// <summary>
/// Ligne d'une version, telle que la montre l'historique. Les noms des propriétés de montant (prix, coef_remise,
/// montant_ht) sont ceux que le masquage des montants de l'application reconnaît dans la réponse JSON.
/// </summary>
public sealed record LigneVersion(string? Numero, string? Code, string? Designation, decimal? Quantite, string? Unite, decimal? Prix, decimal? CoefRemise,
    decimal? MontantHt);

/// <summary>Ligne changée : avant absent = ajoutée, après absent = retirée.</summary>
public sealed record LigneVersionChangee(LigneVersion? Avant, LigneVersion? Apres);

/// <summary>
/// Changements faits par une entrée de l'historique. <see cref="Avant"/> et <see cref="Apres"/> ne portent que les champs
/// changés, sous leur nom de colonne ; <see cref="Disponible"/> faux : l'entrée n'a pas d'instantané complet de la pièce.
/// </summary>
public sealed record DetailVersion(bool Disponible, List<string> Champs, Dictionary<string, JsonNode?> Avant, Dictionary<string, JsonNode?> Apres,
    List<LigneVersionChangee> Lignes, int AutresLignes)
{
    public static DetailVersion Indisponible() => new(false, [], [], [], [], 0);
}

/// <summary>
/// Comparaison de deux instantanés d'un document (JSON de <c>document_historique</c> : « document » et « lignes »). Liste
/// fermée des champs comparés : aucun coût, coefficient, marge, contact ni champ technique ne sort d'ici.
/// </summary>
public static class ComparaisonVersions
{
    /// <summary>Lignes changées rendues.</summary>
    public const int Maximum = 100;

    /// <summary>Champs d'entête du module ; la spécialisation ajoute les siens.</summary>
    public static readonly IReadOnlyList<string> ChampsEntete =
    [
        "ent_numero", "ent_indice", "ent_std_id", "ent_date", "ent_date_externe", "ent_objet", "ent_tiers_id", "ent_notre_reference",
        "ent_reference_externe", "ent_validite_jours", "ent_date_validite", "ent_adresse_facturation", "ent_adresse_livraison",
        "ent_cpa_code", "ent_mode_reglement", "ent_tva_id", "ent_texte_intro", "ent_texte_fin", "ent_rang_avancement",
        "ent_total_ht", "ent_total_tva", "ent_total_ttc", "ent_net_a_payer",
    ];

    private static readonly HashSet<short> TypesCompares = [TL.Titre, TL.Ouvrage, TL.Element, TL.Texte, TL.Section];

    /// <summary>Instantané complet d'une pièce (certaines entrées de l'historique ne tracent qu'une valeur).</summary>
    public static bool EstComplet(JsonElement instantane) =>
        instantane.ValueKind == JsonValueKind.Object
        && instantane.TryGetProperty("document", out var d) && d.ValueKind == JsonValueKind.Object
        && instantane.TryGetProperty("lignes", out var l) && l.ValueKind == JsonValueKind.Array;

    public static DetailVersion Comparer(JsonElement avant, JsonElement apres, IEnumerable<string>? champs = null)
    {
        if (!EstComplet(avant) || !EstComplet(apres)) return DetailVersion.Indisponible();
        var changes = new List<string>();
        var anciens = new Dictionary<string, JsonNode?>();
        var nouveaux = new Dictionary<string, JsonNode?>();
        foreach (var champ in champs ?? ChampsEntete)
        {
            var a = Valeur(avant.GetProperty("document"), champ);
            var b = Valeur(apres.GetProperty("document"), champ);
            if (Equals(a, b)) continue;
            changes.Add(champ);
            anciens[champ] = Noeud(a);
            nouveaux[champ] = Noeud(b);
        }
        var lignes = Lignes(Lire(avant), Lire(apres));
        return new DetailVersion(true, changes, anciens, nouveaux, [.. lignes.Take(Maximum)], Math.Max(0, lignes.Count - Maximum));
    }

    private sealed record Lue(long Id, LigneVersion Ligne);

    private static List<Lue> Lire(JsonElement instantane) =>
        [.. instantane.GetProperty("lignes").EnumerateArray()
            .Where(l => Nombre(l, "lig_tyl_id") is { } t && TypesCompares.Contains((short)t))
            .OrderBy(l => Nombre(l, "lig_ordre") ?? 0)
            .Select(l => new Lue((long)(Nombre(l, "lig_id") ?? 0), new LigneVersion(Texte(l, "lig_numerotation"), Texte(l, "lig_code"),
                Texte(l, "lig_libelle_brut") ?? Texte(l, "lig_libelle_affiche"), Nombre(l, "lig_qte_vendue") ?? Nombre(l, "lig_qte"), Texte(l, "lig_unt_code"),
                Nombre(l, "lig_pv"), Nombre(l, "lig_coef_remise"), Nombre(l, "lig_montant_ht"))))];

    /// <summary>Lignes appariées par identifiant, à défaut par code et désignation ; la seule renumérotation n'est pas un changement.</summary>
    private static List<LigneVersionChangee> Lignes(List<Lue> avant, List<Lue> apres)
    {
        var restes = avant.ToList();
        var paires = new Lue?[apres.Count];
        void Apparier(Func<Lue, Lue, bool> meme)
        {
            for (var i = 0; i < apres.Count; i++)
            {
                if (paires[i] is not null) continue;
                var k = restes.FindIndex(a => meme(a, apres[i]));
                if (k < 0) continue;
                paires[i] = restes[k];
                restes.RemoveAt(k);
            }
        }
        Apparier((a, b) => a.Id == b.Id);
        Apparier((a, b) => (a.Ligne.Code, a.Ligne.Designation) == (b.Ligne.Code, b.Ligne.Designation));
        var changees = new List<LigneVersionChangee>();
        for (var i = 0; i < apres.Count; i++)
        {
            if (paires[i] is not { } a) changees.Add(new LigneVersionChangee(null, apres[i].Ligne));
            else if (a.Ligne with { Numero = null } != apres[i].Ligne with { Numero = null }) changees.Add(new LigneVersionChangee(a.Ligne, apres[i].Ligne));
        }
        changees.AddRange(restes.Select(a => new LigneVersionChangee(a.Ligne, null)));
        return changees;
    }

    private static decimal? Nombre(JsonElement o, string champ) =>
        o.TryGetProperty(champ, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDecimal(out var n) ? n : null;

    private static string? Texte(JsonElement o, string champ) =>
        o.TryGetProperty(champ, out var v) && v.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(v.GetString()) ? v.GetString()!.Trim() : null;

    /// <summary>Valeur comparable d'un champ d'entête : nombre, texte, booléen, adresse en une ligne ; vide = null.</summary>
    private static object? Valeur(JsonElement document, string champ)
    {
        if (!document.TryGetProperty(champ, out var v)) return null;
        return v.ValueKind switch
        {
            JsonValueKind.Number => v.TryGetDecimal(out var n) ? n : null,
            JsonValueKind.String => Texte(document, champ),
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            JsonValueKind.Object => Adresse(v),
            _ => null,
        };
    }

    /// <summary>Adresse figée en une ligne ; le contact, le téléphone et les consignes ne sont pas repris.</summary>
    private static string? Adresse(JsonElement o)
    {
        var a = o.TryGetProperty("adresse", out var x) && x.ValueKind == JsonValueKind.Object ? x : o;
        var parties = new[]
        {
            Texte(o, "libelle"), Texte(a, "ligne1"), Texte(a, "ligne2"), Texte(a, "ligne3"),
            string.Join(' ', new[] { Texte(a, "code_postal"), Texte(a, "ville") }.OfType<string>()), Texte(a, "pays") is { } p && p != "FR" ? p : null,
        }.Where(t => !string.IsNullOrEmpty(t)).ToList();
        return parties.Count == 0 ? null : string.Join(", ", parties);
    }

    private static JsonNode? Noeud(object? v) => v switch
    {
        null => null,
        decimal n => JsonValue.Create(n),
        bool b => JsonValue.Create(b),
        _ => JsonValue.Create(v.ToString()),
    };
}
