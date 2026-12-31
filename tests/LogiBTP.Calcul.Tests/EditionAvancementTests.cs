using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Testing;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Éditions d'avancement (campagne T1231a, B1) : marché, cumul, précédent et période des titres, sections et sous-totaux,
/// somme des lignes comptées comme par le moteur.
/// </summary>
public class EditionAvancementTests
{
    // 2e situation. Montants des lignes : marché / cumul / précédent / période.
    //   3 : 1000 / 500 / 200 / 300          4 : 4000 / 2000 / 500 / 1500
    //   7 : 5000 / 2000 / 1501,50 / 498,50  8 : option (hors total)          9 : ouvrage 800 / 800 / 400 / 400
    //  10 : composante de 9 (non comptée)  12 : non imprimée 300 / 300 / 100 / 200 (comptée)
    //  21 : autre section 1000 / 100 / 0 / 100
    private const string Entree = """
        {
          "document": { "ent_id": 1, "ent_precision_montant": 2, "ent_avt_presentation": "C" },
          "taux_tva": [ { "ttv_id": 1, "ttv_code": "T20", "ttv_libelle": "TVA 20 %", "ttv_taux": 20, "ttv_categorie": "N" } ],
          "lignes": [
            { "lig_id": 1, "lig_ordre": 1, "lig_tyl_id": 11, "lig_libelle_html": "Section" },
            { "lig_id": 2, "lig_parent_id": 1, "lig_ordre": 1, "lig_tyl_id": 1, "lig_libelle_html": "Titre A" },
            { "lig_id": 3, "lig_parent_id": 2, "lig_ordre": 1, "lig_tyl_id": 3, "lig_qte": 10, "lig_pv": 100, "lig_tva_id": 1, "lig_avt_mode": "P", "lig_avt_valeur": 50, "lig_avt_montant_marche": 1000, "lig_avt_qte_marche": 10, "lig_avt_montant_precedent": 200 },
            { "lig_id": 4, "lig_parent_id": 2, "lig_ordre": 2, "lig_tyl_id": 3, "lig_qte": 40, "lig_pv": 100, "lig_tva_id": 1, "lig_avt_mode": "P", "lig_avt_valeur": 50, "lig_avt_montant_marche": 4000, "lig_avt_qte_marche": 40, "lig_avt_montant_precedent": 500 },
            { "lig_id": 5, "lig_parent_id": 2, "lig_ordre": 3, "lig_tyl_id": 5, "lig_libelle_html": "Sous-total A" },
            { "lig_id": 6, "lig_parent_id": 1, "lig_ordre": 2, "lig_tyl_id": 1, "lig_libelle_html": "Titre B" },
            { "lig_id": 7, "lig_parent_id": 6, "lig_ordre": 1, "lig_tyl_id": 3, "lig_qte": 50, "lig_pv": 100, "lig_tva_id": 1, "lig_avt_mode": "P", "lig_avt_valeur": 40, "lig_avt_montant_marche": 5000, "lig_avt_qte_marche": 50, "lig_avt_montant_precedent": 1501.50 },
            { "lig_id": 8, "lig_parent_id": 6, "lig_ordre": 2, "lig_tyl_id": 3, "lig_type_prix": "O", "lig_qte": 1, "lig_pv": 100, "lig_tva_id": 1, "lig_avt_mode": "P", "lig_avt_valeur": 100, "lig_avt_montant_marche": 100, "lig_avt_qte_marche": 1 },
            { "lig_id": 9, "lig_parent_id": 6, "lig_ordre": 3, "lig_tyl_id": 2, "lig_qte": 1, "lig_tva_id": 1, "lig_avt_mode": "P", "lig_avt_valeur": 100, "lig_avt_montant_marche": 800, "lig_avt_qte_marche": 1, "lig_avt_montant_precedent": 400 },
            { "lig_id": 10, "lig_parent_id": 9, "lig_ordre": 1, "lig_tyl_id": 3, "lig_qte": 1, "lig_pv": 800, "lig_tva_id": 1 },
            { "lig_id": 12, "lig_parent_id": 6, "lig_ordre": 4, "lig_tyl_id": 3, "lig_is_non_editee": true, "lig_qte": 3, "lig_pv": 100, "lig_tva_id": 1, "lig_avt_mode": "P", "lig_avt_valeur": 100, "lig_avt_montant_marche": 300, "lig_avt_qte_marche": 3, "lig_avt_montant_precedent": 100 },
            { "lig_id": 11, "lig_parent_id": 1, "lig_ordre": 3, "lig_tyl_id": 5, "lig_st_depuis_id": 5, "lig_libelle_html": "Sous-total depuis A" },
            { "lig_id": 13, "lig_parent_id": 1, "lig_ordre": 4, "lig_tyl_id": 8, "lig_libelle_html": "Prorata", "lig_pied_mode": "P", "lig_pied_valeur": 2, "lig_pied_sens": -1 },
            { "lig_id": 20, "lig_ordre": 2, "lig_tyl_id": 11, "lig_libelle_html": "Autre section" },
            { "lig_id": 21, "lig_parent_id": 20, "lig_ordre": 1, "lig_tyl_id": 3, "lig_qte": 10, "lig_pv": 100, "lig_tva_id": 1, "lig_avt_mode": "P", "lig_avt_valeur": 10, "lig_avt_montant_marche": 1000, "lig_avt_qte_marche": 10 },
            { "lig_id": 30, "lig_ordre": 3, "lig_tyl_id": 9, "lig_libelle_html": "Poste TTC", "lig_pied_mode": "M", "lig_pied_valeur": 10, "lig_pied_sens": -1 },
            { "lig_id": 31, "lig_ordre": 4, "lig_tyl_id": 5, "lig_libelle_html": "Après le poste" }
          ]
        }
        """;

    private static ResultatCalcul Calculer(string presentation)
    {
        var entree = JsonNode.Parse(Entree)!;
        entree["document"]!["ent_avt_presentation"] = presentation;
        return MoteurDevisBtp.Calculer(entree.Deserialize<EntreeCalcul>(JsonCalcul.Options)!);
    }

    private static JsonArray Imprimer(ResultatCalcul r) => SourceDocumentEdition.LignesImprimees(r, r.Lignes.ToDictionary(l => l.LigId));

    private static void Verifier(JsonNode ligne, decimal marche, decimal cumul, decimal precedent, decimal periode)
    {
        Assert.Equal(marche, ligne["avt_montant_marche"]!.GetValue<decimal>());
        Assert.Equal(cumul, ligne["avt_montant_cumul"]!.GetValue<decimal>());
        Assert.Equal(precedent, ligne["avt_montant_precedent"]!.GetValue<decimal>());
        Assert.Equal(periode, ligne["avt_montant_periode"]!.GetValue<decimal>());
    }

    [Theory]
    [InlineData("C")]
    [InlineData("P")]
    public void Section_titres_et_sous_totaux_additionnent_leurs_lignes(string presentation)
    {
        var r = Calculer(presentation);
        var lignes = Imprimer(r);
        JsonNode Ligne(long id) => lignes.Single(o => o!["type"]!.GetValue<string>() != "PIED" && o["lig_id"]?.GetValue<long>() == id)!;

        Verifier(Ligne(1), 11100m, 5600m, 2701.50m, 2898.50m);
        Verifier(Ligne(2), 5000m, 2500m, 700m, 1800m);
        Verifier(Ligne(5), 5000m, 2500m, 700m, 1800m);
        Verifier(Ligne(6), 6100m, 3100m, 2001.50m, 1098.50m);
        Verifier(Ligne(11), 6100m, 3100m, 2001.50m, 1098.50m);
        Verifier(Ligne(20), 1000m, 100m, 0m, 100m);
        Assert.False(Ligne(2)["compte_total"]!.GetValue<bool>());
        // Le montant du moteur est la colonne de sa présentation : cumul (situation) ou période (facture).
        foreach (var id in new long[] { 1, 2, 5, 6, 11, 20 })
            Assert.Equal(Ligne(id)["montant"]!.GetValue<decimal>(), Ligne(id)[presentation == "C" ? "avt_montant_cumul" : "avt_montant_periode"]!.GetValue<decimal>());

        // Pied de section : total HT aux quatre montants ; les autres postes dans la colonne de la présentation.
        var pied = lignes.Where(o => o!["type"]!.GetValue<string>() == "PIED").ToList();
        Verifier(pied.Single(o => o!["cle"]!.GetValue<string>() == "TOTAL_HT")!, 11100m, 5600m, 2701.50m, 2898.50m);
        var (colonne, autre) = presentation == "C" ? ("avt_montant_cumul", "avt_montant_periode") : ("avt_montant_periode", "avt_montant_cumul");
        foreach (var o in pied.Where(o => o!["cle"]!.GetValue<string>() != "TOTAL_HT").Append(Ligne(31)))
        {
            Assert.Equal(o!["montant"]!.GetValue<decimal>(), o[colonne]!.GetValue<decimal>());
            Assert.Null(o[autre]);
        }
    }

    [Fact]
    public void Hors_avancement_les_lignes_de_total_restent_sans_montants_d_avancement()
    {
        var r = Calculer("C");
        r.Document.EntAvtPresentation = null;
        Assert.Null(Imprimer(r).Single(o => o!["lig_id"]?.GetValue<long>() == 2)!["avt_montant_cumul"]);
    }

    public static TheoryData<string> Cas()
    {
        var data = new TheoryData<string>();
        foreach (var f in CasPartages.Fichiers(CasPartages.Chemin(["tests", "cas"]))) data.Add(f);
        return data;
    }

    /// <summary>Sur tous les jeux partagés, les lignes comptées redonnent le montant du moteur (hors frais annexes).</summary>
    [Theory]
    [MemberData(nameof(Cas))]
    public void Lignes_totalisees_comme_le_moteur(string fichier)
    {
        var r = MoteurDevisBtp.Calculer(CasPartages.Lire(Path.Combine(CasPartages.Chemin(["tests", "cas"]), fichier))["entree"]
            .Deserialize<EntreeCalcul>(JsonCalcul.Options)!);
        if (r.Erreurs.Count > 0) return;
        var parId = r.Lignes.ToDictionary(l => l.LigId);
        bool Frais(DocumentLigneBtp l) => l.LigTypePrix == "F" || l.LigParentId is long p && parId.TryGetValue(p, out var x) && Frais(x);
        foreach (var (id, comptees) in SourceDocumentEdition.LignesTotalisees(r.Lignes))
            if (!Frais(parId[id])) Assert.Equal(parId[id].LigMontantHt ?? 0, comptees.Sum(l => l.LigMontantHt ?? 0));
    }
}
