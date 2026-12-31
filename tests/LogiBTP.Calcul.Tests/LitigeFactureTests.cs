using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Facture reçue contestée (T1231a, M8) : ce qui se conteste, levée, et sort du litige à la duplication.</summary>
public class LitigeFactureTests
{
    private static readonly DemandeLitige Poser = new(true, "Quantités fausses", 120m);
    private static readonly DemandeLitige Lever = new(false, null, null);

    [Theory]
    [InlineData(TypesDocument.AFacture, "BROUILLON")]
    [InlineData(TypesDocument.AFacture, "VALIDE")]
    [InlineData(TypesDocument.AFactureAvt, "ENVOYE")]
    [InlineData(TypesDocument.TFactureAvt, "BROUILLON")]
    public void Facture_recue_contestee_brouillon_ou_validee(string type, string statut) => Assert.Null(LitigeFactureBtp.Refus(type, statut, Poser));

    [Theory]
    [InlineData(TypesDocument.AAvoir)]
    [InlineData(TypesDocument.ACommande)]
    [InlineData(TypesDocument.VFacture)]
    public void Autres_pieces_refusees(string type) => Assert.Equal("LITIGE_TYPE", LitigeFactureBtp.Refus(type, "VALIDE", Poser)?.Code);

    [Fact]
    public void Motif_obligatoire_montant_positif_et_piece_en_vigueur()
    {
        Assert.Equal("LITIGE_MOTIF", LitigeFactureBtp.Refus(TypesDocument.AFacture, "VALIDE", Poser with { Motif = " " })?.Code);
        Assert.Equal("LITIGE_MONTANT", LitigeFactureBtp.Refus(TypesDocument.AFacture, "VALIDE", Poser with { Montant = 0 })?.Code);
        Assert.Equal("LITIGE_STATUT", LitigeFactureBtp.Refus(TypesDocument.AFacture, StatutsDocument.Remplace, Poser)?.Code);
        Assert.Null(LitigeFactureBtp.Refus(TypesDocument.AFacture, "VALIDE", Poser with { Montant = null }));
    }

    [Fact]
    public void Levee_sans_motif_meme_sur_une_piece_remplacee() =>
        Assert.Null(LitigeFactureBtp.Refus(TypesDocument.AFacture, StatutsDocument.Remplace, Lever));

    [Fact]
    public void Litige_garde_sur_un_nouvel_indice_pas_sur_une_copie()
    {
        var source = new DocumentBtp { EntTydId = 1, EntGroupeId = 5, EntLitigeLe = DateTimeOffset.UtcNow, EntLitigeMotif = "Prix", EntLitigePar = "adm", EntLitigeMontant = 1 };
        var specialisation = new SpecialisationBtp();
        DocumentBtp Copie(long? groupe, int type) => new() { EntTydId = type, EntGroupeId = groupe, EntLitigeLe = source.EntLitigeLe, EntLitigeMotif = "Prix", EntLitigePar = "adm", EntLitigeMontant = 1 };

        var indice = Copie(5, 1);
        specialisation.PreparerDuplication(source, indice);
        var copie = Copie(null, 1);
        specialisation.PreparerDuplication(source, copie);
        var avoir = Copie(5, 2);
        specialisation.PreparerDuplication(source, avoir);

        Assert.Equal("Prix", indice.EntLitigeMotif);
        Assert.All(new[] { copie, avoir }, d => Assert.True(d.EntLitigeLe is null && d.EntLitigeMotif is null && d.EntLitigePar is null && d.EntLitigeMontant is null));
    }
}
