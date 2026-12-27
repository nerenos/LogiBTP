using LogiBTP.Api.Btp;
using LogiBTP.Comptabilite;
using LogiBTP.Comptabilite.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle.Web;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Écritures des encaissements (B1227A, M3 et M7) contre la base LOGIBTP_TEST_PG : reçu d'acompte et facture réglés, export,
/// règlement dépointé ensuite. Les lignes créées sont retirées à la fin.
/// </summary>
public class ComptabiliteEncaissementsTests
{
    private static readonly DateOnly Jour = new(2033, 5, 10);

    private static Task<long> ReglerAsync(long tiers, long piece, decimal montant) => ServeurDocumentsEssai.ScalaireAsync<long>("""
        WITH r AS (INSERT INTO reglement (reg_tiers_id, reg_sens, reg_date, reg_mode, reg_montant) VALUES (@t, 'E', '2033-05-10', 'VIREMENT', @m) RETURNING reg_id)
        INSERT INTO pointage (poi_reg_id, poi_echeance_id, poi_montant)
        SELECT r.reg_id, (SELECT min(ech_id) FROM document_echeance WHERE ech_ent_id = @e), @m FROM r RETURNING poi_reg_id
        """, ("t", tiers), ("e", piece), ("m", montant));

    [Fact]
    public async Task Acompte_et_facture_encaisses()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var recu = await s.CreerAsync(TypesDocument.VRecuAcompte, tiers);
        await s.ValiderAsync(recu);
        var facture = await s.CreerAsync(TypesDocument.VFacture, tiers);
        await s.ValiderAsync(facture);
        Assert.Equal(60m, await ServeurDocumentsEssai.ScalaireAsync<decimal>("SELECT ent_total_ttc FROM document WHERE ent_id = @e", ("e", facture)));
        var r1 = await ReglerAsync(tiers, recu, 60m);
        var r2 = await ReglerAsync(tiers, facture, 30m);
        await using var db = ServeurDocumentsEssai.Contexte<ComptabiliteDbContext>();
        var specialisation = new SpecialisationComptabiliteBtp();
        var service = new ServiceExport(db, specialisation);
        var demande = new DemandeExport(Jour, Jour, [SpecialisationComptabiliteBtp.TypeEncaissement]);
        long? lot = null;
        try
        {
            var pieces = await specialisation.PiecesAsync(db, new FiltrePieces(Jour, Jour, demande.Types!, "A"), default);
            var acompte = pieces.Single(p => p.Detail == r1).Piece.Od!;
            Assert.Equal([("419100", -50m), ("445710", -10m)], acompte.Skip(1).Select(l => (l.Compte!, l.Montant)));
            Assert.Equal(60m, acompte[0].Montant);
            Assert.Equal([("445740", 5m), ("445710", -5m)], pieces.Single(p => p.Detail == r2).Piece.Od!.Select(l => (l.Compte!, l.Montant)));
            // Hors période : rien ; la TVA exigible du mois réunit les deux.
            Assert.DoesNotContain(await specialisation.PiecesAsync(db, new FiltrePieces(Jour.AddDays(1), null, demande.Types!, "A"), default), p => p.Detail == r1 || p.Detail == r2);
            Assert.Equal(15m, (await service.ApercuAsync(demande, default)).Tva.Single(t => t.Compte == "445710").Solde);

            lot = (await service.ExporterAsync(demande, new Utilisateur("zz", "ADMIN"), default)).Lot!.Id;
            Assert.DoesNotContain((await service.ApercuAsync(demande, default)).Pieces, p => p.Detail == r2);
            Assert.DoesNotContain((await service.ApercuAsync(demande, default)).Modifiees, p => p.Detail == r2);
            await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM pointage WHERE poi_reg_id = @r", ("r", r2));
            Assert.Contains((await service.ApercuAsync(demande, default)).Modifiees, p => p.Detail == r2 && p.Lignes.Count == 0);
        }
        finally
        {
            if (lot is long id) await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM comptabilite_export WHERE cex_id = @l", ("l", id));
            await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM pointage WHERE poi_reg_id IN (@a, @b); DELETE FROM reglement WHERE reg_id IN (@a, @b)", ("a", r1), ("b", r2));
        }
    }
}
