using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Socle.Donnees;
using LogiBTP.SousTraitance.Web;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Onglet Gestion d'un marché à remise de pied (campagne T1223d, C-N2) contre la base LOGIBTP_TEST_PG : situé, facturé et
/// reste par commande au net de la remise, égaux au « Facturé HT » et au « Reste à facturer » du bandeau de la fiche.
/// </summary>
public sealed class GestionMarcheBaseTests
{
    [Fact]
    public async Task Deja_facture_et_reste_identiques_dans_la_gestion_et_la_synthese()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(api => api.MapStructure());
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        // 10 x 100 EUR, remise de pied de 3 % : 970 EUR HT ; situation à 85 % (824,50) et sa facture.
        var commande = await s.CreerAsync(TypesDocument.VCommande, tiers, 10m, 100m);
        await ServeurDocumentsEssai.ExecuterAsync("""
            INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_libelle_html, lig_pied_mode, lig_pied_base, lig_pied_sens, lig_pied_valeur, lig_type_prix)
            VALUES (@e, 2, @l, 'Remise commerciale', 'P', 'CUMUL', -1, 3, 'V')
            """, ("e", commande), ("l", TL.PiedHt));
        var chantier = await ServeurDocumentsEssai.ScalaireAsync<int>("INSERT INTO chantier (cha_code, cha_libelle, cha_tiers_id) VALUES ('ZZGEST', 'Essai gestion', @t) RETURNING cha_id", ("t", tiers));
        var marche = await ServeurDocumentsEssai.ScalaireAsync<int>("""
            INSERT INTO marche (mar_code, mar_libelle, mar_cha_id, mar_tiers_id, mar_ent_id) VALUES ('ZZGEST-1', 'Essai gestion', @c, @t, @e) RETURNING mar_id
            """, ("c", chantier), ("t", tiers), ("e", commande));
        try
        {
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_marche_id = @m, ent_chantier_id = @c WHERE ent_id = @e", ("m", marche), ("c", chantier), ("e", commande));
            await s.ValiderAsync(commande);

            var situation = s.Suivre(await s.ReussirAsync(HttpMethod.Post, $"/api/structure/marches/{marche}/documents", new { type = TypesDocument.VSituation }));
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document_ligne SET lig_avt_mode = 'P', lig_avt_valeur = 85 WHERE lig_ent_id = @e AND lig_code = 'ZZPIECE'", ("e", situation));
            await s.ValiderAsync(situation);
            Assert.Equal(824.50m, (await s.LireAsync(situation))["document"]!["ent_total_ht"]!.GetValue<decimal>());
            var facture = s.Suivre(await s.ReussirAsync(HttpMethod.Post, $"/api/structure/marches/{marche}/documents", new { type = TypesDocument.VFactureAvt }));
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document_ligne SET lig_avt_mode = 'P', lig_avt_valeur = 85 WHERE lig_ent_id = @e AND lig_code = 'ZZPIECE'", ("e", facture));
            await s.ValiderAsync(facture);

            var g = await s.ReussirAsync(HttpMethod.Get, $"/api/structure/marches/{marche}/gestion");
            var c = Assert.Single(g["commandes"]!.AsArray())!;
            Assert.Equal((970m, 824.50m, 824.50m), (c["prevu_ht"]!.GetValue<decimal>(), c["situe_net_ht"]!.GetValue<decimal>(), c["facture_net_ht"]!.GetValue<decimal>()));
            Assert.Equal((970m, 824.50m), (g["montant_ht"]!.GetValue<decimal>(), g["facture_ht"]!.GetValue<decimal>()));

            await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>()
                .UseNpgsql(Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG")).UseSnakeCaseNamingConvention().Options);
            var synthese = (await SynthesesFiches.CalculerAsync(db, TypesFiche.Marche, marche.ToString(), default))!.Indicateurs.ToDictionary(i => i.Code, i => i.Valeur);
            Assert.StartsWith("824,50", synthese["facture"]);
            Assert.StartsWith("145,50", synthese["reste"]);
            Assert.False(synthese.ContainsKey("realise"));
            Assert.Null(g["realise"]);

            // Situation de production (B1226B-M57) : réalisé à part du situé et du facturé, sur le marché et le chantier.
            var production = s.Suivre(await s.ReussirAsync(HttpMethod.Post, $"/api/structure/marches/{marche}/documents", new { type = TypesDocument.VProduction }));
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document_ligne SET lig_avt_mode = 'P', lig_avt_valeur = 50 WHERE lig_ent_id = @e AND lig_code = 'ZZPIECE'", ("e", production));
            await s.ValiderAsync(production);
            g = await s.ReussirAsync(HttpMethod.Get, $"/api/structure/marches/{marche}/gestion");
            Assert.Equal((485m, 824.50m), (g["realise"]!["total_ht"]!.GetValue<decimal>(), g["facture_ht"]!.GetValue<decimal>()));
            foreach (var (type, id) in new[] { (TypesFiche.Marche, marche), (TypesFiche.Chantier, chantier) })
                Assert.StartsWith("485", (await SynthesesFiches.CalculerAsync(db, type, id.ToString(), default))!.Indicateurs.Single(i => i.Code == "realise").Valeur);
        }
        finally
        {
            await ServeurDocumentsEssai.ExecuterAsync("""
                UPDATE marche SET mar_ent_id = NULL WHERE mar_id = @m;
                UPDATE document SET ent_marche_id = NULL, ent_chantier_id = NULL WHERE ent_marche_id = @m;
                DELETE FROM marche_document WHERE mdo_mar_id = @m;
                DELETE FROM marche WHERE mar_id = @m;
                DELETE FROM chantier WHERE cha_id = @c
                """, ("m", marche), ("c", chantier));
        }
    }

    /// <summary>
    /// Marché de sous-traitance (T1223d, S9-3 à S9-5) : situation du sous-traitant créée depuis le marché, total égal à la
    /// somme des lignes, pièce précédente en brouillon annoncée à la suivante.
    /// </summary>
    [Fact]
    public async Task Marche_de_sous_traitance_total_des_lignes_et_situation_precedente_en_brouillon()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(api => api.MapStructure(), x => x.AddModuleSousTraitance<SpecialisationSousTraitanceBtp>(
            (sp, o) => o.ConfigurerBase(sp).UseSnakeCaseNamingConvention()));
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var commande = await s.CreerAsync(TypesDocument.TCommande, tiers, 10m, 1380m);
        var chantier = await ServeurDocumentsEssai.ScalaireAsync<int>("INSERT INTO chantier (cha_code, cha_libelle, cha_tiers_id) VALUES ('ZZGEST2', 'Essai gestion', @t) RETURNING cha_id", ("t", tiers));
        var marche = await ServeurDocumentsEssai.ScalaireAsync<int>("""
            INSERT INTO marche (mar_code, mar_libelle, mar_cha_id, mar_tiers_id, mar_ent_id, mar_sens) VALUES ('ZZGEST2-1', 'Essai gestion', @c, @t, @e, 'ST') RETURNING mar_id
            """, ("c", chantier), ("t", tiers), ("e", commande));
        async Task<long> SituationAsync(decimal pct)
        {
            var id = s.Suivre(await s.ReussirAsync(HttpMethod.Post, $"/api/structure/marches/{marche}/documents", new { type = TypesDocument.TFactureAvt }));
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document_ligne SET lig_avt_mode = 'P', lig_avt_valeur = @p WHERE lig_ent_id = @e AND lig_code = 'ZZPIECE'", ("p", pct), ("e", id));
            return id;
        }
        try
        {
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_marche_id = @m, ent_chantier_id = @c WHERE ent_id = @e", ("m", marche), ("c", chantier), ("e", commande));
            await s.ValiderAsync(commande);
            var premiere = await SituationAsync(70m);
            var seconde = await SituationAsync(100m);
            var a = await s.ReussirAsync(HttpMethod.Get, $"/api/structure/documents/{seconde}/avancement");
            Assert.Equal(premiere, Assert.Single(a["brouillons"]!.AsArray())!["ent_id"]!.GetValue<long>());
            Assert.Empty((await s.ReussirAsync(HttpMethod.Get, $"/api/structure/documents/{premiere}/avancement"))["brouillons"]!.AsArray());

            await s.ValiderAsync(premiere);
            Assert.Empty((await s.ReussirAsync(HttpMethod.Get, $"/api/structure/documents/{seconde}/avancement"))["brouillons"]!.AsArray());
            var g = await s.ReussirAsync(HttpMethod.Get, $"/api/structure/marches/{marche}/gestion");
            var c = Assert.Single(g["commandes"]!.AsArray())!;
            Assert.Equal((9660m, 9660m), (c["facture_net_ht"]!.GetValue<decimal>(), g["facture_ht"]!.GetValue<decimal>()));
            await s.ValiderAsync(seconde);
            var d = (await s.LireAsync(seconde))["document"]!;
            Assert.Equal((4140m, 2), (d["ent_total_ht"]!.GetValue<decimal>(), d["ent_rang_avancement"]!.GetValue<int>()));
        }
        finally
        {
            await ServeurDocumentsEssai.ExecuterAsync("""
                UPDATE marche SET mar_ent_id = NULL WHERE mar_id = @m;
                UPDATE document_ligne SET lig_cha_id = NULL WHERE lig_cha_id = @c;
                UPDATE document SET ent_marche_id = NULL, ent_chantier_id = NULL WHERE ent_marche_id = @m;
                DELETE FROM marche_document WHERE mdo_mar_id = @m;
                DELETE FROM marche WHERE mar_id = @m;
                DELETE FROM chantier WHERE cha_id = @c
                """, ("m", marche), ("c", chantier));
        }
    }
}
