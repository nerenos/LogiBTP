using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Rentabilite;
using LogiBTP.Rentabilite.Web;
using LogiBTP.Socle.Donnees;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Rentabilité, campagne B1227A contre la base LOGIBTP_TEST_PG : engagé d'une commande transformée (B1), marchés sans commande (M11).</summary>
public class RentabiliteB1227aTests
{
    private static async Task<List<Fait>> FaitsAsync(int chantier, long piece)
    {
        await using var db = new RentabiliteDbContext(new DbContextOptionsBuilder<RentabiliteDbContext>().UseNpgsql(ServeurDocumentsEssai.Connexion).UseSnakeCaseNamingConvention().Options);
        var faits = await new SpecialisationRentabiliteBtp().CalculerAsync(db, chantier, DateOnly.FromDateTime(DateTime.Today), default);
        return faits.Where(f => f.Indicateur == Indicateur.Engage && f.EntId == piece).ToList();
    }

    /// <summary>
    /// lig_solde est posé sur la commande qui solde son appel d'offres : son engagé reste entier (il était dégagé le jour même)
    /// tant que la ligne n'est pas elle-même soldée par une pièce suivante.
    /// </summary>
    [Fact]
    public async Task Commande_qui_solde_son_appel_d_offres_reste_engagee()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var chantier = await ServeurDocumentsEssai.ScalaireAsync<int>("SELECT cha_id FROM chantier WHERE NOT cha_depot AND NOT cha_stock_tenu ORDER BY cha_id LIMIT 1");
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var id = await s.CreerAsync(TypesDocument.ACommande, tiers);
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_chantier_id = @c WHERE ent_id = @e; UPDATE document_ligne SET lig_solde = TRUE WHERE lig_ent_id = @e",
            ("c", chantier), ("e", id));
        await s.ValiderAsync(id);
        Assert.Equal(50m, (await FaitsAsync(chantier, id)).Sum(f => f.MontantPa));
        await ServeurDocumentsEssai.ExecuterAsync("""
            INSERT INTO document_ligne_solde (lso_lig_id, lso_etape, lso_qte, lso_utilisateur) SELECT lig_id, 'RECEPTION', 10, 'essai' FROM document_ligne WHERE lig_ent_id = @e
            """, ("e", id));
        Assert.Equal(0m, (await FaitsAsync(chantier, id)).Sum(f => f.MontantPa));
    }

    [Fact]
    public async Task Marche_de_vente_sans_commande_signale_sur_la_fiche_du_chantier()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(api =>
            api.MapGet("/structure/chantiers/{id}/synthese-essai", (string id, LogiBtpContext db, CancellationToken ct) => SynthesesFiches.CalculerAsync(db, TypesFiche.Chantier, id, ct)));
        if (s is null) return;
        // Chantier propre au test : la file de recalcul des chantiers de démonstration sert aux autres tests joués en même temps.
        var chantier = await ServeurDocumentsEssai.ScalaireAsync<int>("INSERT INTO chantier (cha_code, cha_libelle) VALUES ('ZZSANSCDE', 'Essai sans commande') RETURNING cha_id");
        await using var db = new RentabiliteDbContext(new DbContextOptionsBuilder<RentabiliteDbContext>().UseNpgsql(ServeurDocumentsEssai.Connexion).UseSnakeCaseNamingConvention().Options);
        var avant = await new SpecialisationRentabiliteBtp().MarchesSansCommandeAsync(db, chantier, default);
        var marche = await ServeurDocumentsEssai.ScalaireAsync<int>(
            "INSERT INTO marche (mar_cha_id, mar_code, mar_libelle, mar_montant_ht) VALUES (@c, 'ZZSANSCDE', 'Essai', 1234.5) RETURNING mar_id", ("c", chantier));
        try
        {
            var apres = await new SpecialisationRentabiliteBtp().MarchesSansCommandeAsync(db, chantier, default);
            Assert.Equal((avant.Nombre + 1, avant.Montant + 1234.5m), (apres.Nombre, apres.Montant));
            var synthese = await s.ReussirAsync(HttpMethod.Get, $"/api/structure/chantiers/{chantier}/synthese-essai");
            Assert.Contains(synthese["indicateurs"]!.AsArray(), i => i!["code"]!.GetValue<string>() == "sans_commande");

            // Q1 : budget de coût à 0, montant du marché à facturer ; Q2 : marges sur la fiche.
            var faits = (await new SpecialisationRentabiliteBtp().CalculerAsync(db, chantier, DateOnly.FromDateTime(DateTime.Today), default))
                .Where(f => f.MarId == marche && f.Indicateur == Indicateur.Budget).ToList();
            var fait = Assert.Single(faits);
            Assert.Equal((0m, 0m, 1234.5m, SourceFait.Marche), (fait.MontantPa, fait.MontantPr, fait.MontantPv, fait.SourceType));
            Assert.Equal("Marché modifié", await ServeurDocumentsEssai.ScalaireAsync<string>("SELECT arq_raison FROM rentabilite_a_recalculer WHERE arq_cha_id = @c", ("c", chantier)));
        }
        finally { await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM marche WHERE mar_id = @m; DELETE FROM chantier WHERE cha_id = @c", ("m", marche), ("c", chantier)); }
    }
}
