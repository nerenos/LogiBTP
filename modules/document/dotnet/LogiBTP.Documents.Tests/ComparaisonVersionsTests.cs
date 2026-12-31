using System.Text.Json;
using Xunit;

namespace LogiBTP.Documents.Tests;

/// <summary>Détail d'une version de l'historique (T1231a, M18) : entête et lignes changés entre deux instantanés.</summary>
public class ComparaisonVersionsTests
{
    private static JsonElement Instantane(string objet, decimal total, string lignes) => JsonDocument.Parse(
        $$$"""{"document":{"ent_objet":"{{{objet}}}","ent_total_ht":{{{total.ToString(System.Globalization.CultureInfo.InvariantCulture)}}},"ent_coef_fa":1.2},"lignes":[{{{lignes}}}]}""").RootElement;

    private static string Ligne(int id, string libelle, decimal qte, decimal pv, int ordre = 1, short type = 3, decimal pa = 5) =>
        string.Create(System.Globalization.CultureInfo.InvariantCulture,
            $$"""{"lig_id":{{id}},"lig_tyl_id":{{type}},"lig_ordre":{{ordre}},"lig_libelle_brut":"{{libelle}}","lig_qte":{{qte}},"lig_unt_code":"m2","lig_pv":{{pv}},"lig_pa":{{pa}},"lig_coef_remise":1,"lig_montant_ht":{{qte * pv}}}""");

    [Fact]
    public void Objet_et_prix_changes()
    {
        var d = ComparaisonVersions.Comparer(Instantane("Toiture", 100m, Ligne(1, "Tuiles", 10, 10)), Instantane("Toiture garage", 120m, Ligne(1, "Tuiles", 10, 12)));

        Assert.True(d.Disponible);
        Assert.Equal(["ent_objet", "ent_total_ht"], d.Champs);
        Assert.Equal("Toiture", d.Avant["ent_objet"]!.GetValue<string>());
        Assert.Equal(120m, d.Apres["ent_total_ht"]!.GetValue<decimal>());
        var l = Assert.Single(d.Lignes);
        Assert.Equal((10m, 12m, 100m, 120m), (l.Avant!.Prix!.Value, l.Apres!.Prix!.Value, l.Avant.MontantHt!.Value, l.Apres.MontantHt!.Value));
    }

    [Fact]
    public void Ligne_ajoutee_et_ligne_retiree()
    {
        var d = ComparaisonVersions.Comparer(Instantane("A", 100m, Ligne(1, "Tuiles", 10, 10)), Instantane("A", 100m, Ligne(2, "Zinc", 1, 100)));

        Assert.Empty(d.Champs);
        Assert.Collection(d.Lignes,
            l => { Assert.Null(l.Avant); Assert.Equal("Zinc", l.Apres!.Designation); },
            l => { Assert.Null(l.Apres); Assert.Equal("Tuiles", l.Avant!.Designation); });
    }

    [Fact]
    public void Ecriture_des_nombres_ordre_couts_et_pied_ignores()
    {
        var avant = Instantane("A", 100.00m, Ligne(1, "Tuiles", 10.000m, 10.00m, 1, pa: 4) + "," + Ligne(9, "Total", 1, 100, 2, TL.PiedHt));
        var apres = Instantane("A", 100m, Ligne(1, "Tuiles", 10, 10, 3, pa: 7));

        var d = ComparaisonVersions.Comparer(avant, apres);

        Assert.Empty(d.Champs);
        Assert.Empty(d.Lignes);
    }

    [Fact]
    public void Ligne_recreee_appariee_par_sa_designation()
    {
        var d = ComparaisonVersions.Comparer(Instantane("A", 100m, Ligne(1, "Tuiles", 10, 10)), Instantane("A", 100m, Ligne(7, "Tuiles", 10, 10)));
        Assert.Empty(d.Lignes);
    }

    [Fact]
    public void Adresse_sans_contact()
    {
        static JsonElement Avec(string ville) => JsonDocument.Parse(
            $$$"""{"document":{"ent_adresse_livraison":{"libelle":"Chantier","adresse":{"ville":"{{{ville}}}","code_postal":"35000"},"contact":{"nom":"Durand"},"telephone":"0600000000"}},"lignes":[]}""").RootElement;

        var d = ComparaisonVersions.Comparer(Avec("Rennes"), Avec("Vitré"));

        Assert.Equal("Chantier, 35000 Rennes", d.Avant["ent_adresse_livraison"]!.GetValue<string>());
        Assert.Equal("Chantier, 35000 Vitré", d.Apres["ent_adresse_livraison"]!.GetValue<string>());
    }

    [Fact]
    public void Entree_qui_ne_garde_pas_la_piece_sans_detail()
    {
        var partiel = JsonDocument.Parse("""{"lig_id":3,"ancienne":null}""").RootElement;
        var d = ComparaisonVersions.Comparer(partiel, Instantane("A", 1m, Ligne(1, "Tuiles", 1, 1)));
        Assert.False(d.Disponible);
        Assert.Empty(d.Lignes);
    }
}
