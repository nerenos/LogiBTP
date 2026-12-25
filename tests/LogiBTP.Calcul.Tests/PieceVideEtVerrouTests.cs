using LogiBTP.Documents.Web;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Campagne T1223d, plan 6, lot 4 : pièce créée puis quittée sans rien enregistrer (Q4), verrou sans activité depuis
/// douze heures (Q14). Base LOGIBTP_TEST_PG ; sans elle, les tests ne font rien.
/// </summary>
public class PieceVideEtVerrouTests
{
    private static async Task<long> NouveauAsync(ServeurDocumentsEssai s) =>
        s.Suivre(await s.ReussirAsync(HttpMethod.Post, "/api/documents", new { ent_tyd_id = await ServeurDocumentsEssai.TypeAsync("V_DEVIS") }));

    [Fact]
    public async Task Piece_jamais_enregistree_retiree()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var id = await NouveauAsync(s);
        Assert.Equal(204, (await s.EnvoyerAsync(HttpMethod.Delete, $"/api/documents/{id}?vide=true")).Statut);
        Assert.Equal(404, (await s.EnvoyerAsync(HttpMethod.Get, $"/api/documents/{id}")).Statut);
    }

    [Theory]
    [InlineData("UPDATE document SET ent_version = 2 WHERE ent_id = @e")]
    [InlineData("UPDATE document SET ent_cree_par = 'autre' WHERE ent_id = @e")]
    [InlineData("INSERT INTO crm_note_lien (nli_not_id, nli_type_element, nli_id_element) SELECT not_id, 'document', @e::text FROM crm_note ORDER BY not_id LIMIT 1")]
    public async Task Piece_qui_a_servi_gardee(string sql)
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        if (sql.Contains("crm_note", StringComparison.Ordinal) && await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT count(*) FROM crm_note") == 0) return;
        var id = await NouveauAsync(s);
        await ServeurDocumentsEssai.ExecuterAsync(sql, ("e", id));
        try
        {
            var (statut, corps) = await s.EnvoyerAsync(HttpMethod.Delete, $"/api/documents/{id}?vide=true");
            Assert.Equal(409, statut);
            Assert.Contains("DOCUMENT_NON_VIDE", corps!.ToJsonString(), StringComparison.Ordinal);
            await s.LireAsync(id);
        }
        finally { await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM crm_note_lien WHERE nli_type_element = 'document' AND nli_id_element = @e::text", ("e", id)); }
    }

    [Fact]
    public async Task Piece_avec_ligne_gardee()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var id = await s.CreerAsync("V_DEVIS");
        Assert.Equal(409, (await s.EnvoyerAsync(HttpMethod.Delete, $"/api/documents/{id}?vide=true")).Statut);
    }

    [Theory]
    [InlineData(1, false)]
    [InlineData(1 + VerrouEssai.Heures, true)]
    public async Task Verrou_d_un_autre_repris_apres_douze_heures(int heures, bool pris)
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var id = await NouveauAsync(s);
        await ServeurDocumentsEssai.ExecuterAsync("""
            INSERT INTO verrou_document (vdo_ent_id, vdo_utilisateur, vdo_jeton, vdo_depuis, vdo_vu)
            VALUES (@e, 'autre', gen_random_uuid(), now() - make_interval(hours => @h), now() - make_interval(hours => @h))
            """, ("e", id), ("h", heures));
        var r = await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{id}/verrou", new { jeton = Guid.NewGuid() });
        Assert.Equal(pris, r["ok"]!.GetValue<bool>());
        Assert.Equal(pris ? "zzpieces" : "autre", r["verrou"]!["utilisateur"]!.GetValue<string>());
    }

    private static class VerrouEssai
    {
        public const int Heures = VerrouDocumentService<LogiBTP.Domaine.DocumentBtp, LogiBTP.Domaine.DocumentLigneBtp, LogiBTP.Api.Btp.DocumentCompletBtp>.HeuresInactivite;
    }
}
