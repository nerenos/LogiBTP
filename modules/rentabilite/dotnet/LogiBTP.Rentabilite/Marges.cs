namespace LogiBTP.Rentabilite;

/// <summary>
/// Marges d'un chantier : produit de la marge brute (HT avant les postes de pied) et de la marge nette (HT net), marges en
/// montant et en % de leur produit (null si le produit ou le coût est nul).
/// </summary>
public sealed record MargeChantier(decimal Produit, decimal ProduitNet, decimal Brute, decimal? TauxBrute, decimal Nette, decimal? TauxNette);

/// <summary>
/// Marge d'un chantier avec produit interne (lot 6, refacturation interne du matériel), répliquée dans js/src/marge.js
/// (jeu tests/cas/03_marge_produit_interne.json) : le produit interne (composante PRODUIT_INTERNE) s'ajoute au HT des
/// lignes du chantier de suivi, sans pièce ni écriture comptable. Brute : HT des lignes avant les postes − PA ; nette : HT
/// net, après les postes HT − PR (B1226B, Q2).
/// </summary>
public static class Marges
{
    public static MargeChantier Chantier(decimal lignes, decimal produitInterne, decimal pa, decimal pr, decimal postes = 0)
    {
        var produit = lignes + produitInterne;
        var net = produit + postes;
        var brute = produit - pa;
        var nette = net - pr;
        return new MargeChantier(produit, net, brute, Taux(brute, produit, pa), nette, Taux(nette, net, pr));
    }

    /// <summary>Taux d'une marge ; null si le produit est nul, ou le coût nul (100 % sans coût saisi ne dit rien, B1226B-M58).</summary>
    private static decimal? Taux(decimal marge, decimal produit, decimal cout) => produit == 0 || cout == 0 ? null : marge * 100m / produit;
}
