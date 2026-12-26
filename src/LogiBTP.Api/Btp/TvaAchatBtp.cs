using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Socle;

namespace LogiBTP.Api.Btp;

/// <summary>
/// TVA des pièces d'achat d'un fournisseur de l'Union européenne (per_fou_tva_intracom) : à la validation, avertissement
/// non bloquant listant les lignes dont la TVA n'est pas autoliquidée (catégorie A), si le module Comptabilité est actif.
/// </summary>
public static class TvaAchatBtp
{
    /// <summary>Catégorie de TVA autoliquidée (db/010 : ttv_categorie).</summary>
    public const string CategorieAutoliquidee = "A";

    /// <summary>Ajoute l'avertissement avec les numéros des lignes dont la TVA n'est pas autoliquidée ; rien sinon.</summary>
    public static void Avertir(string? famille, bool fournisseurIntracom, bool comptabiliteActive, IEnumerable<DocumentLigneBtp> lignes,
        IReadOnlyDictionary<int, string> categories, List<MessageCalcul> avertissements)
    {
        if (!comptabiliteActive || !fournisseurIntracom || famille != FamillesDocument.Achat) return;
        Lister(lignes, categories, avertissements, "Fournisseur intracommunautaire : TVA non autoliquidée sur les lignes");
    }

    /// <summary>
    /// Pièce de sous-traitance d'un sous-traitant autoliquidé (per_st_autoliquidation) : mêmes lignes signalées (B1226A-M30 :
    /// consultation et commande créée par « Retenir » gardaient la TVA 20 % des lignes reprises). Les lignes ne sont pas
    /// changées d'office (Q1) : l'utilisateur corrige.
    /// </summary>
    public static void AvertirSousTraitant(string? famille, bool autoliquide, IEnumerable<DocumentLigneBtp> lignes,
        IReadOnlyDictionary<int, string> categories, List<MessageCalcul> avertissements)
    {
        if (!autoliquide || famille != FamillesDocument.SousTraitance) return;
        Lister(lignes, categories, avertissements, "Sous-traitant en autoliquidation : TVA non autoliquidée sur les lignes");
    }

    private static void Lister(IEnumerable<DocumentLigneBtp> lignes, IReadOnlyDictionary<int, string> categories, List<MessageCalcul> avertissements, string message)
    {
        var enCause = lignes.Where(l => TL.EstChiffree(l) && l.LigTypePrix == "V"
            && !(l.LigTvaId is int t && categories.TryGetValue(t, out var c) && c == CategorieAutoliquidee)).ToList();
        if (enCause.Count == 0) return;
        var numeros = string.Join(", ", enCause.Select(l => l.LigNumerotation));
        avertissements.Add(new MessageCalcul(enCause[0].LigId, AvertissementsGestion.TvaNonAutoliquee,
            $"{message} {numeros}"));
    }
}
