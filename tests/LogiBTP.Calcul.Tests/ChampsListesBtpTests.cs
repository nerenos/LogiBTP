using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Colonnes « x_ » dans les listes des fiches et des ordres (db/1.8, module Fiche 1.2) sur la base jetable
/// (LOGIBTP_TEST_PG_JETABLE) : un champ supplémentaire du chantier apparaît dans les vues « …_champs » des chantiers et des
/// dépôts, une zone d'entête dans v_liste_ordres_zones ; la vue des salariés reste modifiable ; le retrait n'est pas bloqué
/// par les vues et en retire la colonne.
/// </summary>
[Collection(EnvoiFactureBtpTests.CollectionBase)]
public class ChampsListesBtpTests
{
    [Fact]
    public async Task Champ_supplementaire_et_zone_d_entete_suivis_par_les_vues_de_liste()
    {
        var connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG_JETABLE");
        if (string.IsNullOrEmpty(connexion)) return;
        await using var cnx = new NpgsqlConnection(connexion);
        await cnx.OpenAsync();
        async Task<object?> Scalaire(string sql, params (string, object)[] p)
        {
            await using var k = new NpgsqlCommand(sql, cnx);
            foreach (var (n, v) in p) k.Parameters.AddWithValue(n, v);
            var r = await k.ExecuteScalarAsync();
            return r is DBNull ? null : r;
        }
        async Task<bool> Colonne(string vue, string colonne) =>
            await Scalaire("SELECT 1 FROM information_schema.columns WHERE table_name = @v AND column_name = @c", ("v", vue), ("c", colonne)) is not null;
        if (await Scalaire("SELECT to_regprocedure('fiche_champ_vue_liste(text,text)')::text") is null) return;

        const string champ = "x_essai_liste", zone = "x_essai_liste_ordre", salarie = "x_essai_liste_sal";
        try
        {
            await Scalaire("SELECT fiche_champ_creer('chantier', @c, 'texte', 'Essai liste', 1, NULL)", ("c", champ));
            await Scalaire("SELECT fiche_champ_creer('salarie', @c, 'nombre', 'Essai salarié', 1, NULL)", ("c", salarie));
            await Scalaire("SELECT document_zone_creer(@c, 'texte', 'Essai ordre', NULL, 0, FALSE, NULL, NULL, NULL)", ("c", zone));

            Assert.True(await Colonne("v_liste_chantiers_champs", champ));
            Assert.True(await Colonne("v_liste_depots_champs", champ));
            Assert.False(await Colonne("v_liste_affaires_champs", champ));
            Assert.True(await Colonne("v_liste_ordres_zones", zone));
            Assert.True(await Colonne("v_liste_documents_zones", zone));

            var chantier = await Scalaire("SELECT min(cha_id) FROM chantier");
            if (chantier is not null)
            {
                await Scalaire($"UPDATE chantier SET {champ} = 'Valeur' WHERE cha_id = @i", ("i", chantier));
                Assert.Equal("Valeur", await Scalaire($"SELECT {champ} FROM v_liste_chantiers_champs WHERE id = @i", ("i", chantier)));
            }

            // Source modifiable : la vue des salariés reste modifiable, la colonne x_ y est en lecture seule.
            Assert.Equal("YES", await Scalaire("SELECT is_insertable_into FROM information_schema.tables WHERE table_name = 'v_liste_salaries_champs'"));
            Assert.Equal("NO", await Scalaire("SELECT is_updatable FROM information_schema.columns WHERE table_name = 'v_liste_salaries_champs' AND column_name = @c", ("c", salarie)));

            // Les sources de liste pointent sur des vues existantes.
            Assert.Null(await Scalaire("SELECT sli_code FROM source_liste WHERE to_regclass(sli_vue) IS NULL LIMIT 1"));
        }
        finally
        {
            foreach (var (table, c) in new[] { ("chantier", champ), ("salarie", salarie) })
                if (await Scalaire("SELECT 1 FROM fiche_champ_supplementaire WHERE fcs_table = @t AND fcs_colonne = @c", ("t", table), ("c", c)) is not null)
                    await Scalaire("SELECT fiche_champ_retirer(@t, @c)", ("t", table), ("c", c));
            if (await Scalaire("SELECT 1 FROM document_zone_entete WHERE zed_colonne = @c", ("c", zone)) is not null)
                await Scalaire("SELECT document_zone_retirer(@c)", ("c", zone));
        }
        Assert.False(await Colonne("v_liste_chantiers_champs", champ));
        Assert.False(await Colonne("v_liste_ordres_zones", zone));
    }
}
