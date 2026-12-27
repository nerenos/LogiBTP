using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.FactureElectronique;
using LogiBTP.FactureElectronique.Web;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// « Validé » et « Envoyé » distincts (campagne B1227A, Q3 ; règle ENVOI_DISTINCT, db/1.28) : valider n'envoie pas ; l'envoi
/// vient de « Marquer envoyé », d'un courriel ou de la plateforme de facturation ; le tiers accepte avec ou sans envoi noté.
/// </summary>
public sealed class EnvoiDistinctTests
{
    private static Task<string> Etat(long id) => ServeurDocumentsEssai.ScalaireAsync<string>(
        "SELECT s.std_code || '/' || s.std_libelle || '/' || v.etat FROM document d JOIN statut_document s ON s.std_id = d.ent_std_id JOIN v_liste_documents v ON v.id = d.ent_id WHERE d.ent_id = @e", ("e", id));

    private static Task<long> Tiers() => ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");

    [Fact]
    public async Task Devis_valide_puis_envoye_puis_accepte()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var devis = await s.CreerAsync(TypesDocument.VDevis, await Tiers());
        await s.ValiderAsync(devis);
        Assert.Equal("APPROUVE/Validé/VALIDE", await Etat(devis));
        await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{devis}/envoyer");
        Assert.Equal("ENVOYE/Envoyé/ENVOYE", await Etat(devis));
        Assert.Equal(422, (await s.EnvoyerAsync(HttpMethod.Post, $"/api/documents/{devis}/envoyer")).Statut);
        await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{devis}/valider-tiers");
        Assert.Equal("VALIDE/Accepté/ACCEPTE", await Etat(devis));
        Assert.Equal(422, (await s.EnvoyerAsync(HttpMethod.Post, $"/api/documents/{devis}/rejeter", new { motif = "trop tard" })).Statut);
    }

    /// <summary>Accord donné de vive voix, ou devis transformé : accepté sans envoi noté ; un brouillon ne s'accepte pas.</summary>
    [Fact]
    public async Task Accepte_sans_envoi_note()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var devis = await s.CreerAsync(TypesDocument.VDevis, await Tiers());
        Assert.Equal(422, (await s.EnvoyerAsync(HttpMethod.Post, $"/api/documents/{devis}/valider-tiers")).Statut);
        await s.ValiderAsync(devis);
        await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{devis}/valider-tiers");
        Assert.Equal("VALIDE/Accepté/ACCEPTE", await Etat(devis));

        var transforme = await s.CreerAsync(TypesDocument.VDevis, await Tiers());
        await s.ValiderAsync(transforme);
        var facture = s.Suivre(await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{transforme}/transformer", new { cible_tyd_id = await ServeurDocumentsEssai.TypeAsync(TypesDocument.VFacture) }));
        Assert.Equal("VALIDE/Accepté/ACCEPTE", await Etat(transforme));

        // La pièce créée ne reprend ni l'envoi ni l'acceptation de sa source, même transformée après son acceptation.
        await s.ValiderAsync(facture);
        Assert.Equal("APPROUVE/Validé/VALIDE", await Etat(facture));
        var seconde = s.Suivre(await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{devis}/transformer", new { cible_tyd_id = await ServeurDocumentsEssai.TypeAsync(TypesDocument.VFacture) }));
        await s.ValiderAsync(seconde);
        Assert.Equal("APPROUVE/Validé/VALIDE", await Etat(seconde));
    }

    /// <summary>Ordre créé depuis une commande validée : pris en charge dès sa validation, sans attendre le service.</summary>
    [Fact]
    public async Task Ordre_issu_d_une_piece_validee_pris_en_charge()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var commande = await s.CreerAsync(TypesDocument.VCommande, await Tiers());
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_marche_id = (SELECT min(mar_id) FROM marche), ent_chantier_id = (SELECT mar_cha_id FROM marche ORDER BY mar_id LIMIT 1) WHERE ent_id = @e", ("e", commande));
        await s.ValiderAsync(commande);
        var ordre = s.Suivre(await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{commande}/transformer", new { cible_tyd_id = await ServeurDocumentsEssai.TypeAsync("E_OE") }));
        await s.ValiderAsync(ordre);
        Assert.StartsWith("VALIDE/Pris en charge/", await Etat(ordre));
    }

    /// <summary>Pièce reçue : validée aussitôt, sans étape d'envoi.</summary>
    [Fact]
    public async Task Piece_recue_inchangee()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var retour = await s.CreerAsync(TypesDocument.ARetour, await Tiers());
        await s.ValiderAsync(retour);
        Assert.Equal("VALIDE/Validé/VALIDE", await Etat(retour));
    }

    /// <summary>Facture transmise à la plateforme : « Envoyé » d'office, une seule fois ; un autre signalement ne change rien.</summary>
    [Fact]
    public async Task Facture_transmise_a_la_plateforme()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var facture = await s.CreerAsync(TypesDocument.VFacture, await Tiers());
        await s.ValiderAsync(facture);
        await Signaler(EvenementFe.Accuse);
        Assert.Equal("APPROUVE/Validé/VALIDE", await Etat(facture));
        for (var i = 0; i < 2; i++) await Signaler(EvenementFe.Depot);
        Assert.Equal("ENVOYE/Envoyé/ENVOYE", await Etat(facture));

        async Task Signaler(string evenement)
        {
            await using var portee = s.Portee();
            var flux = new FluxFe { FflSens = SensFlux.Sortant, FflType = TypeFlux.FactureClient, FflTypeElement = TypesElementFe.Document, FflIdElement = facture.ToString() };
            await new SpecialisationFactureElectroniqueBtp(portee.ServiceProvider, NullLogger<SpecialisationFactureElectroniqueBtp>.Instance)
                .SignalerAsync(new SignalementFe(evenement, flux, EtatFlux.Envoye), default);
        }
    }
}
