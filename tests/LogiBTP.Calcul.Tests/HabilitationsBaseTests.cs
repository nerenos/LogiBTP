using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Alerte des habilitations (campagne T1223d, Q9) contre la base LOGIBTP_TEST_PG, dans une transaction annulée : le
/// responsable du service du salarié et les membres des services administratifs (RH), sans doublon.
/// </summary>
public sealed class HabilitationsBaseTests
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");

    [Fact]
    public async Task Habilitation_expiree_d_un_salarie_au_responsable_et_a_la_RH()
    {
        if (Connexion is null) return;
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync();
        await using var tx = await c.BeginTransactionAsync();
        await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(c).UseSnakeCaseNamingConvention().Options);
        await db.Database.UseTransactionAsync(tx);
        await using (var k = new NpgsqlCommand("""
            DELETE FROM habilitation;
            INSERT INTO individu (ind_nom, ind_utilisateur) VALUES ('zzha_chef', 'zzha_chef'), ('zzha_rh', 'zzha_rh'), ('zzha_salarie', 'zzha_salarie');
            INSERT INTO service (srv_code, srv_libelle, srv_nature, srv_ordre, srv_responsable_id)
              SELECT 'ZZHA_P', 'Pose', 'PRODUCTION', 900, ind_id FROM individu WHERE ind_utilisateur = 'zzha_chef';
            INSERT INTO service (srv_code, srv_libelle, srv_nature, srv_ordre) VALUES ('ZZHA_R', 'RH', 'ADMINISTRATIF', 901);
            INSERT INTO service_membre (sme_srv_id, sme_ind_id, sme_principal)
              SELECT s.srv_id, i.ind_id, TRUE FROM (VALUES ('ZZHA_P', 'zzha_salarie'), ('ZZHA_R', 'zzha_rh'), ('ZZHA_R', 'zzha_chef')) v (service, compte)
              JOIN service s ON s.srv_code = v.service JOIN individu i ON i.ind_utilisateur = v.compte;
            INSERT INTO habilitation (hab_tha_code, hab_type_element, hab_id_element, hab_obtenue_le, hab_valide_jusqu_au)
              SELECT (SELECT tha_code FROM type_habilitation ORDER BY 1 LIMIT 1), 'salarie', s.sal_id, DATE '2020-01-01', DATE '2021-01-01'
              FROM (SELECT min(sal_id) AS sal_id FROM salarie WHERE sal_actif) s;
            """, c, tx)) await k.ExecuteNonQueryAsync();
        await using (var k = new NpgsqlCommand("""
            UPDATE salarie SET sal_ind_id = (SELECT ind_id FROM individu WHERE ind_utilisateur = 'zzha_salarie')
            WHERE sal_id = (SELECT hab_id_element FROM habilitation)
            """, c, tx)) await k.ExecuteNonQueryAsync();

        var produites = (await new SourceHabilitations(db).ProduireAsync(new ServiceCollection().BuildServiceProvider(), DateTimeOffset.UtcNow, default)).ToList();

        var notre = produites.Where(n => n.Utilisateur.StartsWith("zzha_", StringComparison.Ordinal)).OrderBy(n => n.Utilisateur).ToList();
        Assert.Equal(["zzha_chef", "zzha_rh"], notre.Select(n => n.Utilisateur));
        Assert.All(notre, n => Assert.Contains("1 expirée", n.Titre));
    }
}
