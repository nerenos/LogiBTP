using LogiBTP.Api.Btp;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle.Web;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Lot 8 de la campagne B1226B contre la base LOGIBTP_TEST_PG : un acheteur sans le droit VALIDER retient une offre en
/// brouillon (M22, Q9) ; l'auteur supprime son brouillon numéroté jamais validé (M17, Q5).
/// </summary>
public class DroitsBrouillonB1226bTests
{
    private const string Saisie = "SAISIE";

    private static Task<long> TiersAsync() => ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id FROM personne WHERE per_casquettes ? 'FOURNISSEUR' AND per_actif ORDER BY per_id LIMIT 1");

    private static Task<string> StatutAsync(long id) => ServeurDocumentsEssai.ScalaireAsync<string>(
        "SELECT s.std_code FROM document d JOIN statut_document s ON s.std_id = d.ent_std_id WHERE d.ent_id = @e", ("e", id));

    [Fact]
    public async Task Offre_en_brouillon_retenue_par_un_acheteur_sans_droit_de_valider()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(routes: g => g.MapPost("/structure/documents/{id:long}/consultation/retenir",
            (long id, DemandeRetenue d, HttpContext http, LogiBtpContext db, TransformationService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> t, CancellationToken ct) =>
                Consultations.RetenirAsync(db, t, id, d, Utilisateur.Depuis(http), ct)));
        if (s is null) return;
        var tiers = await TiersAsync();
        long a = await s.CreerAsync("A_DEVIS", tiers), b = await s.CreerAsync("A_DEVIS", tiers, pv: 6m);
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_consultation = @c WHERE ent_id IN (@a, @b); UPDATE document_ligne SET lig_date_livraison = '2027-01-10' WHERE lig_ent_id = @a",
            ("c", $"ZZ{a}"), ("a", a), ("b", b));
        s.Profil = Saisie;
        // Sans retenir, l'acheteur ne valide pas et ne transforme pas un brouillon.
        var cible = await ServeurDocumentsEssai.TypeAsync("A_COMMANDE");
        var (refus, _) = await s.EnvoyerAsync(HttpMethod.Post, $"/api/documents/{a}/transformer", new { cible_tyd_id = cible });
        Assert.NotEqual(200, refus);

        // Cible refusée : rien n'est validé, tout ou rien.
        var (interdit, _) = await s.EnvoyerAsync(HttpMethod.Post, $"/api/structure/documents/{a}/consultation/retenir", new { transformation = new { cible_tyd_id = await ServeurDocumentsEssai.TypeAsync("V_FACTURE") } });
        Assert.NotEqual(200, interdit);
        Assert.Equal("BROUILLON", await StatutAsync(a));

        var r = await s.ReussirAsync(HttpMethod.Post, $"/api/structure/documents/{a}/consultation/retenir",
            new { transformation = new { cible_tyd_id = cible }, motif = "Délai tenu", livraison = "2027-01-20" });
        var commande = await s.LireAsync(r["ent_id"]!.GetValue<long>());
        var id = s.Suivre(commande);
        Assert.Equal(1, r["non_retenues"]!.GetValue<int>());
        Assert.Equal("NON_RETENU", await StatutAsync(b));
        Assert.False(commande["document"]!["ent_verrouille"]!.GetValue<bool>());
        Assert.Equal("2027-01-20", commande["document"]!["ent_date_livraison"]!.GetValue<string>());
        Assert.Equal("2027-01-20", commande["lignes"]![0]!["lig_date_livraison"]!.GetValue<string>());
        Assert.Equal("Délai tenu", await ServeurDocumentsEssai.ScalaireAsync<string>("SELECT his_motif FROM document_historique WHERE his_ent_id = @e AND his_action = 'CREATION'", ("e", id)));
        Assert.Equal(1L, await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT count(*) FROM document_lien WHERE lie_source_ent_id = @a AND lie_cible_ent_id = @e", ("a", a), ("e", id)));
        // Seconde transformation de la même offre : la commande encore en brouillon est signalée.
        var alertes = await s.ReussirAsync(HttpMethod.Get, $"/api/documents/{a}/avertissements?action=transformer");
        Assert.Contains(alertes.AsArray(), m => m!["code"]!.GetValue<string>() == AvertissementsGestion.SuiteEnBrouillon);
        // La commande reste à valider par une personne habilitée.
        var (valide, _) = await s.EnvoyerAsync(HttpMethod.Post, $"/api/documents/{id}/valider", new { ent_version = commande["document"]!["ent_version"]!.GetValue<long>() });
        Assert.Equal(403, valide);
    }

    [Fact]
    public async Task Auteur_supprime_son_brouillon_numerote_jamais_valide()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await TiersAsync();
        long sien = await s.CreerAsync("A_COMMANDE", tiers), autre = await s.CreerAsync("A_COMMANDE", tiers), revalide = await s.CreerAsync("V_DEVIS", await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id FROM personne WHERE per_casquettes ? 'CLIENT' AND per_actif ORDER BY per_id LIMIT 1"));
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_cree_par = 'zzautre' WHERE ent_id = @e", ("e", autre));
        await s.ValiderAsync(revalide);
        var indice = s.Suivre(await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{revalide}/devalider", new { motif = "essai" }));
        Assert.False(string.IsNullOrEmpty((await s.LireAsync(sien))["document"]!["ent_numero"]?.GetValue<string>()));

        s.Profil = Saisie;
        Assert.Equal(204, (await s.EnvoyerAsync(HttpMethod.Delete, $"/api/documents/{sien}")).Statut);
        Assert.Equal(403, (await s.EnvoyerAsync(HttpMethod.Delete, $"/api/documents/{autre}")).Statut);
        // Une version du groupe a été validée : le droit SUPPRIMER reste exigé.
        Assert.Equal(403, (await s.EnvoyerAsync(HttpMethod.Delete, $"/api/documents/{indice}")).Statut);
    }
}
