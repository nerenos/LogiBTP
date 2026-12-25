using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Pose après la fabrication, réception signée (campagne T1223d, plan 4 lot 6, S11-3), contre la base LOGIBTP_TEST_PG.</summary>
public sealed class PoseFabricationTests
{
    [Fact]
    public async Task La_pose_attend_la_fin_des_fabrications_du_meme_ordre_d_execution()
    {
        if (Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG") is not { Length: > 0 } connexion) return;
        await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(connexion).UseSnakeCaseNamingConvention().Options);
        await using var tx = await db.Unite().CommencerAsync(default);
        async Task<long> OrdreAsync(string type, string numero, long? source, bool verrouille = true)
        {
            var id = (await db.Database.SqlQuery<long>($"""
                INSERT INTO document (ent_tyd_id, ent_std_id, ent_date, ent_numero, ent_verrouille, ent_is_reference, ent_cree_par)
                SELECT t.tyd_id, s.std_id, current_date, {numero}, {verrouille}, TRUE, 'essai' FROM type_document t JOIN statut_document s ON s.std_tyd_id = t.tyd_id AND s.std_code = 'VALIDE'
                WHERE t.tyd_code = {type} RETURNING ent_id AS "Value"
                """).ToListAsync())[0];
            if (source is long s)
                await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO document_lien (lie_source_ent_id, lie_cible_ent_id, lie_type) VALUES ({s}, {id}, 'TRANSFORMATION')");
            return id;
        }
        var oe = await OrdreAsync(TypesDocument.EOe, "ZZOE1", null);
        var of = await OrdreAsync(TypesDocument.EOf, "ZZOF1", oe);
        await OrdreAsync(TypesDocument.EOf, "ZZOF2", oe, verrouille: false);
        await OrdreAsync(TypesDocument.EOf, "ZZOF3", await OrdreAsync(TypesDocument.EOe, "ZZOE2", null));
        var po = await OrdreAsync(TypesDocument.EPo, "ZZPO1", oe);

        // Seul l'ordre de fabrication validé du même ordre d'exécution compte.
        Assert.StartsWith("ZZOF1", Assert.Single(await SpecialisationExecutionBtp.FabricationsOuvertesAsync(db, po, default)));
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE document SET ent_exe_etat = 'TERMINE' WHERE ent_id = {of}");
        Assert.Empty(await SpecialisationExecutionBtp.FabricationsOuvertesAsync(db, po, default));

        // Réception : refusée tant qu'elle n'est pas signée ; les autres étapes passent.
        await AtelierBtp.ExigerReceptionSigneeAsync(db, po, EtapesOrdre.Pose, default);
        Assert.Equal("ETP_RECEPTION", (await Assert.ThrowsAsync<ExceptionMetier>(() => AtelierBtp.ExigerReceptionSigneeAsync(db, po, EtapesOrdre.Reception, default))).Code);
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO reception_pose (rec_ent_id, rec_etat, rec_reserves, rec_cree_par) VALUES ({po}, 'SANS_RESERVE', '[]', 'essai')");
        await AtelierBtp.ExigerReceptionSigneeAsync(db, po, EtapesOrdre.Reception, default);
    }
}
