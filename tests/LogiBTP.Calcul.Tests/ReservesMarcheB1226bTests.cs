using LogiBTP.Api.Btp;
using LogiBTP.Crm;
using LogiBTP.Crm.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle.Donnees;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Réserves de réception saisies au bureau (campagne B1226B, M55 et M56, db/1.24) contre la base LOGIBTP_TEST_PG : ajout
/// après la réception, vue du chantier, retenue bloquée puis débloquée par la dernière levée.
/// </summary>
public class ReservesMarcheB1226bTests
{
    [Fact]
    public async Task Reserve_du_marche_vue_du_chantier_et_levee()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(api =>
        {
            api.MapReservesMarche();
            api.MapRetenuesMarche();
            api.MapGet("/structure/chantiers/{id}/synthese-essai", (string id, LogiBtpContext db, CancellationToken ct) => SynthesesFiches.CalculerAsync(db, TypesFiche.Chantier, id, ct));
        }, services => services.AddModuleCrm<SpecialisationCrmBtp>((sp, o) => o.ConfigurerBase(sp).UseSnakeCaseNamingConvention()));
        if (s is null) return;
        var chantier = await ServeurDocumentsEssai.ScalaireAsync<int>("SELECT cha_id FROM chantier ORDER BY cha_id LIMIT 1");
        var marche = await ServeurDocumentsEssai.ScalaireAsync<int>("""
            INSERT INTO marche (mar_cha_id, mar_code, mar_libelle, mar_tiers_id, mar_retenue_pct)
            VALUES (@c, 'ZZRES', 'Essai réserves', (SELECT per_id FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1), 5) RETURNING mar_id
            """, ("c", chantier));
        var route = $"/api/structure/marches/{marche}/reserves";
        Task<string> TacheAsync(object reserve) => ServeurDocumentsEssai.ScalaireAsync<string>("SELECT not_etat FROM crm_note WHERE not_id = @n", ("n", reserve));
        var notes = new List<long>();
        try
        {
            var (statut, refus) = await s.EnvoyerAsync(HttpMethod.Post, route, new { libelle = "Joint à reprendre" });
            Assert.Equal((422, "RESERVE_SANS_RECEPTION"), (statut, refus!["code"]!.GetValue<string>()));
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE marche SET mar_date_reception = CURRENT_DATE - 10 WHERE mar_id = @m", ("m", marche));
            Assert.Equal(422, (await s.EnvoyerAsync(HttpMethod.Post, route, new { libelle = " " })).Statut);

            await s.ReussirAsync(HttpMethod.Post, route, new { libelle = "Joint à reprendre", echeance = "2027-01-15" });
            var deux = await s.ReussirAsync(HttpMethod.Post, route, new { libelle = "Erreur de saisie" });
            var reserves = deux["reserves"]!.AsArray();
            Assert.Equal(2, reserves.Count);
            Assert.Equal("2027-01-15", reserves[0]!["echeance"]!.GetValue<string>());
            Assert.True(deux["receptions"]![0]!["reserves"]!.GetValue<bool>());
            // Une tâche du CRM par réserve, close avec elle.
            notes.AddRange(reserves.Select(r => r!["note_id"]!.GetValue<long>()));
            Assert.Equal(EtatNote.AFaire, await TacheAsync(notes[0]));
            await s.ReussirAsync(HttpMethod.Delete, $"{route}/{reserves[1]!["id"]}");
            Assert.Equal(EtatNote.Termine, await TacheAsync(notes[1]));

            var vu = await s.ReussirAsync(HttpMethod.Get, $"/api/structure/chantiers/{chantier}/reserves");
            Assert.Contains(vu["reserves"]!.AsArray(), r => r!["marche"]?.GetValue<string>() == "ZZRES" && r["etat"]!.GetValue<string>() == EtatsReserve.Ouverte);
            Assert.Contains(vu["receptions"]!.AsArray(), r => r!["id"]!.GetValue<int>() == marche && r["reception"] is not null);
            Assert.Equal(1, (await s.ReussirAsync(HttpMethod.Get, $"/api/structure/marches/{marche}/retenue"))["reserves_ouvertes"]!.GetValue<int>());
            var synthese = await s.ReussirAsync(HttpMethod.Get, $"/api/structure/chantiers/{chantier}/synthese-essai");
            Assert.Contains(synthese["indicateurs"]!.AsArray(), i => i!["code"]!.GetValue<string>() == "reserves");

            var levee = await s.ReussirAsync(HttpMethod.Post, $"{route}/{reserves[0]!["id"]}/lever", new { commentaire = "Repris" });
            Assert.Equal(EtatsReserve.Levee, levee["reserves"]![0]!["etat"]!.GetValue<string>());
            Assert.Equal(EtatNote.Termine, await TacheAsync(notes[0]));
            Assert.NotNull(levee["receptions"]![0]!["levees_le"]);
            Assert.Equal(409, (await s.EnvoyerAsync(HttpMethod.Delete, $"{route}/{reserves[0]!["id"]}")).Statut);
            Assert.Equal(0, (await s.ReussirAsync(HttpMethod.Get, $"/api/structure/marches/{marche}/retenue"))["reserves_ouvertes"]!.GetValue<int>());
        }
        finally
        {
            await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM marche WHERE mar_id = @m", ("m", marche));
            await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM crm_note WHERE not_id = ANY(@n)", ("n", notes.ToArray()));
        }
    }
}
