using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Lignes d'un ordre d'exécution précochées selon leur nature (campagne T1223d, S11-1, S11-2, Q8 a).</summary>
public sealed class NaturesOrdreTests
{
    private const int Fabat = 1, Mat = 2, St = 3, Ouvrages = 4;

    private static readonly ILookup<int, string> Types = new (int Nature, string Type)[]
    {
        (Fabat, TypesDocument.EOf), (Mat, TypesDocument.EDap), (Mat, TypesDocument.EDac), (St, TypesDocument.EOst),
    }.ToLookup(x => x.Nature, x => x.Type);

    // Porte fabriquée, BA13 en stock, quincaillerie achetée, ouvrage (fabrication et sous-traitance), titre.
    private static readonly List<LigneAiguillee> Lignes =
    [
        new(1, null, TL.Element, Fabat, false), new(2, null, TL.Element, Mat, true), new(3, null, TL.Element, Mat, false),
        new(4, null, TL.Ouvrage, Ouvrages, false), new(5, 4, TL.Element, Fabat, false), new(6, 4, TL.Element, St, false),
        new(7, null, TL.Titre, null, false),
    ];

    [Theory]
    [InlineData(TypesDocument.EOf, new long[] { 1, 4, 5 })]
    [InlineData(TypesDocument.EDap, new long[] { 2 })]
    [InlineData(TypesDocument.EDac, new long[] { 3 })]
    [InlineData(TypesDocument.EOst, new long[] { 4, 6 })]
    [InlineData(TypesDocument.ESav, new long[] { })]
    public void Chaque_ligne_va_a_l_ordre_de_sa_nature(string cible, long[] attendues) =>
        Assert.Equal(attendues, NaturesOrdreBtp.Precochees(Lignes, Types, cible));
}
