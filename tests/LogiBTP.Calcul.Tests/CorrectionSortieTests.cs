using LogiBTP.Api.Btp;
using LogiBTP.Socle.Web;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Correction d'une sortie du magasin (campagne T1231a, M4) : refus et lignes de la nouvelle sortie.</summary>
public class CorrectionSortieTests
{
    private static readonly EtatSortie Corrigeable = new(Transfert: true, Validee: true, Annulee: false, DuDepot: true, AValider: false, DejaCorrigee: false, Rendus: [], Suivis: []);

    [Fact]
    public void Sortie_validee_du_magasin_corrigeable() => Assert.Null(CorrectionSortieBtp.Refus(Corrigeable));

    [Fact]
    public void Double_correction_refusee() => Assert.Equal("STK_CORRECTION_DEJA", CorrectionSortieBtp.Refus(Corrigeable with { DejaCorrigee = true })?.Code);

    [Fact]
    public void Autres_refus()
    {
        Assert.Equal("STK_CORRECTION_PIECE", CorrectionSortieBtp.Refus(Corrigeable with { DuDepot = false })?.Code);
        Assert.Equal("STK_CORRECTION_ANNULEE", CorrectionSortieBtp.Refus(Corrigeable with { Annulee = true })?.Code);
        Assert.Equal("STK_CORRECTION_NON_VALIDEE", CorrectionSortieBtp.Refus(Corrigeable with { Validee = false })?.Code);
        Assert.Equal("STK_CORRECTION_A_VALIDER", CorrectionSortieBtp.Refus(Corrigeable with { AValider = true })?.Code);
        Assert.Equal("STK_CORRECTION_RENDUE", CorrectionSortieBtp.Refus(Corrigeable with { Rendus = ["PARP20"] })?.Code);
        Assert.Equal("STK_CORRECTION_SUIVI", CorrectionSortieBtp.Refus(Corrigeable with { Suivis = ["PERCEUSE"] })?.Code);
    }

    [Fact]
    public void Nouvelles_lignes_aux_quantites_saisies()
    {
        List<LigneMagasin> origine = [new(1, 10), new(2, 3), new(3, 5)];
        var lignes = CorrectionSortieBtp.NouvellesLignes(origine, [new(1, 8), new(2, 0)]);
        Assert.Equal([new LigneMagasin(1, 8), new LigneMagasin(3, 5)], lignes);
    }

    [Theory]
    [InlineData(1, 10, "STK_CORRECTION_IDENTIQUE")]
    [InlineData(1, 0, "STK_CORRECTION_VIDE")]
    [InlineData(1, -1, "STK_QUANTITE")]
    [InlineData(9, 2, "STK_QUANTITE")]
    public void Saisie_refusee(long article, int quantite, string code)
    {
        var e = Assert.Throws<ExceptionMetier>(() => CorrectionSortieBtp.NouvellesLignes([new(1, 10)], [new(article, quantite)]));
        Assert.Equal(code, e.Code);
    }
}
