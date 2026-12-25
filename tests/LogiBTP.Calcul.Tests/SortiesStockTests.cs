using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Donnees;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Sorties et entrées contrôlées (campagne T1223d, plan 4 lot 3, Q18), contre la base LOGIBTP_TEST_PG : au-delà du
/// disponible averti, stock négatif refusé (sauf borne), article non géré en stock refusé.
/// </summary>
public sealed class SortiesStockTests
{
    [Fact]
    public async Task Une_sortie_se_controle_contre_le_stock_et_les_reservations_du_lieu()
    {
        if (Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG") is not { Length: > 0 } connexion) return;
        await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(connexion).UseSnakeCaseNamingConvention().Options);
        await using var tx = await db.Unite().CommencerAsync(default);
        async Task<long> ArticleAsync(string code, string gestion) => (await db.Database.SqlQuery<long>($"""
            INSERT INTO element (ele_bib_id, ele_type, ele_code, ele_libelle_html, ele_gestion, ele_unt_stock, ele_nat_id)
            SELECT (SELECT min(bib_id) FROM bibliotheque), 'ARTICLE', {code}, 'Essai sortie', {gestion}, 'u', min(nat_id) FROM nature_element
            RETURNING ele_id AS "Value"
            """).ToListAsync())[0];
        var article = await ArticleAsync("ZZSORTIE", "STOCK");
        var negoce = await ArticleAsync("ZZNEGOCE", "ACHAT");
        var depot = await db.Database.SqlQuery<int>($"SELECT cha_id AS \"Value\" FROM chantier WHERE cha_depot ORDER BY cha_id LIMIT 1").FirstAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO stk_mouvement (mvt_ele_id, mvt_lieu_id, mvt_date, mvt_quantite, mvt_origine) VALUES ({article}, {depot}, now() - interval '1 hour', 10, 'DOCUMENT')");
        // Réservation validée de 4 u sur le dépôt.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            WITH d AS (
                INSERT INTO document (ent_tyd_id, ent_std_id, ent_date, ent_stk_origine_id, ent_verrouille, ent_is_reference, ent_cree_par)
                SELECT t.tyd_id, s.std_id, current_date, {depot}, TRUE, TRUE, 'essai' FROM type_document t JOIN statut_document s ON s.std_tyd_id = t.tyd_id AND s.std_code = 'VALIDE'
                WHERE t.tyd_code = 'S_RESERVATION' RETURNING ent_id)
            INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_art_id, lig_code, lig_qte, lig_qte_totale, lig_unt_code, lig_type_prix)
            SELECT ent_id, 1, {TL.Element}, {article}, 'ZZSORTIE', 4, 4, 'u', 'V' FROM d
            """);
        // Même réservation laissée en brouillon : montrée à part, jamais comptée dans le disponible.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            WITH d AS (
                INSERT INTO document (ent_tyd_id, ent_std_id, ent_date, ent_stk_origine_id, ent_verrouille, ent_is_reference, ent_cree_par)
                SELECT t.tyd_id, s.std_id, current_date, {depot}, FALSE, TRUE, 'essai' FROM type_document t JOIN statut_document s ON s.std_tyd_id = t.tyd_id AND s.std_code = 'BROUILLON'
                WHERE t.tyd_code = 'S_RESERVATION' RETURNING ent_id)
            INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_art_id, lig_code, lig_qte, lig_qte_totale, lig_unt_code, lig_type_prix)
            SELECT ent_id, 1, {TL.Element}, {article}, 'ZZSORTIE', 3, 3, 'u', 'V' FROM d
            """);
        Assert.Equal(4m, (await SpecialisationStockBtp.PrevisionsLieuAsync(db, depot, default)).Where(p => p.Ele == article).Sum(p => p.Quantite));
        Assert.Equal(3m, (await SpecialisationStockBtp.PrevisionsLieuAsync(db, depot, default, brouillon: true)).Where(p => p.Ele == article).Sum(p => p.Quantite));
        var type = await db.TypesDocument.AsNoTracking().FirstAsync(t => t.TydCode == TypesDocument.SSortie);
        var piece = new DocumentBtp { EntStkOrigineId = depot };
        List<DocumentLigneBtp> Lignes(decimal qte, long art = 0) => [new() { LigId = 1, LigArtId = art == 0 ? article : art, LigCode = "ZZSORTIE", LigUntCode = "u", LigQte = qte, LigQteTotale = qte, LigTypePrix = "V" }];
        async Task<(int Avertis, int Refuses)> ControlerAsync(decimal qte, HttpContext? http = null)
        {
            List<MessageCalcul> a = [], e = [];
            await MouvementsStockBtp.AvertirSortiesAsync(db, piece, Lignes(qte), type, a, default);
            await MouvementsStockBtp.ControlerSortiesAsync(db, piece, Lignes(qte), type, http, e, default);
            Assert.All(a, m => Assert.Equal(AvertissementsGestion.StockDisponible, m.Code));
            Assert.All(e, m => Assert.Equal(ErreursPieceStock.Negatif, m.Code));
            return (a.Count, e.Count);
        }

        Assert.Equal((0, 0), await ControlerAsync(6));
        Assert.Equal((1, 0), await ControlerAsync(7));
        Assert.Equal((1, 0), await ControlerAsync(10));
        Assert.Equal((1, 1), await ControlerAsync(11));
        // Saisie à la borne : l'article est déjà pris, avertissement seul.
        var borne = new DefaultHttpContext();
        borne.Items[MouvementsStockBtp.ElementBorne] = true;
        Assert.Equal((1, 0), await ControlerAsync(11, borne));

        List<MessageCalcul> refus = [];
        var entree = await db.TypesDocument.AsNoTracking().FirstAsync(t => t.TydCode == TypesDocument.SEntree);
        await MouvementsStockBtp.ControlerGestionAsync(db, Lignes(1), entree, refus, default);
        Assert.Empty(refus);
        await MouvementsStockBtp.ControlerGestionAsync(db, Lignes(1, negoce), entree, refus, default);
        Assert.Equal(ErreursPieceStock.ArticleNonGere, Assert.Single(refus).Code);
    }
}
