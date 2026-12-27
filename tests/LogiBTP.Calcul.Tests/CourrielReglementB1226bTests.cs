using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Reglements.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Campagne B1226B, lot 7 : courriel direct d'une pièce (texte proposé, dernière édition jointe, N13 et M59), client
/// remboursable (N14), retour fournisseur rappelé au paiement (M26). Base LOGIBTP_TEST_PG, sinon rien.
/// </summary>
public sealed class CourrielReglementB1226bTests
{
    [Fact]
    public void Texte_propose_nomme_la_piece_jointe_ou_non()
    {
        var jointe = SpecialisationMailBtp.CorpsParDefaut("Facture FA-1", "Murs & dalle", "Léa", true);
        Assert.Contains("ci-joint la pièce suivante : Facture FA-1 – Murs &amp; dalle.", jointe);
        Assert.DoesNotContain("ci-joint", SpecialisationMailBtp.CorpsParDefaut("Facture FA-1", null, "Léa", false));
    }

    [Fact]
    public async Task Courriel_d_une_piece_joint_sa_derniere_edition()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var facture = await s.CreerAsync(TypesDocument.VFacture, tiers, 1m, 100m);
        // Édition de l'indice précédent (antérieure à la pièce) écartée ; la plus récente jointe.
        async Task<long> Edition(string nom, string quand) => await ServeurDocumentsEssai.ScalaireAsync<long>("""
            WITH c AS (INSERT INTO contenu_ged (cge_empreinte, cge_taille, cge_chemin) VALUES (md5(@n) || md5(@n || 'b1226b'), 10, @n) RETURNING cge_empreinte),
            g AS (INSERT INTO document_ged (dge_titre, dge_categorie, dge_type_element, dge_id_element, dge_cree_le, dge_cree_par)
                SELECT @n, 'edition', 'V_FACTURE', coalesce(ent_groupe_id, ent_id)::text, ent_cree_le + @q::interval, 'test' FROM document WHERE ent_id = @e RETURNING dge_id)
            INSERT INTO version_ged (vge_document, vge_numero, vge_genre, vge_empreinte, vge_nom_fichier, vge_taille, vge_auteur)
            SELECT dge_id, 1, 'edition', cge_empreinte, @n, 10, 'test' FROM g, c RETURNING vge_document
            """, ("n", nom), ("q", quand), ("e", facture));
        var ids = new List<long> { await Edition("ancienne.pdf", "-1 day"), await Edition("v1.pdf", "1 second"), await Edition("v2.pdf", "2 seconds") };
        try
        {
            await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>()
                .UseNpgsql(Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG")).UseSnakeCaseNamingConvention().Options);
            var mail = new SpecialisationMailBtp(db, null!, null!, null!, null!);
            var e = (await mail.DecrireAsync("document", facture.ToString(), new Utilisateur("lea", Profils.Admin), default))!;
            Assert.Equal("v2.pdf", Assert.Single(e.Pieces, p => p.Cochee).Nom);
            Assert.Contains("ci-joint", e.CorpsPropose);
        }
        finally
        {
            foreach (var id in ids)
                await ServeurDocumentsEssai.ExecuterAsync("""
                    DELETE FROM version_ged WHERE vge_document = @i; DELETE FROM document_ged WHERE dge_id = @i;
                    """, ("i", id));
            await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM contenu_ged WHERE cge_chemin IN ('ancienne.pdf', 'v1.pdf', 'v2.pdf')");
        }
    }

    [Fact]
    public async Task Client_propose_dans_les_deux_sens_de_reglement()
    {
        if (Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG") is not { Length: > 0 } connexion) return;
        await using var db = new ReglementDbContext(new DbContextOptionsBuilder<ReglementDbContext>().UseNpgsql(connexion).UseSnakeCaseNamingConvention().Options);
        await using var tx = await db.Database.BeginTransactionAsync();
        var client = (await db.Database.SqlQueryRaw<long>("""
            INSERT INTO personne (per_niv_code, per_raison_sociale, per_casquettes)
            VALUES ('SOCIETE', 'ZZ Client à rembourser', jsonb_build_array((SELECT cas_code FROM casquette WHERE cas_groupes @> '["client"]'::jsonb ORDER BY cas_code LIMIT 1)))
            RETURNING per_id AS "Value"
            """).ToListAsync())[0];
        var service = new SpecialisationReglementBtp();
        Assert.Equal(["D", "E"], (await service.TiersAsync(db, default)).Where(t => t.Id == client).Select(t => t.Sens).Order());
        Assert.Empty(await service.AvertissementsPaiementAsync(db, client, default));
        await tx.RollbackAsync();
    }
}
