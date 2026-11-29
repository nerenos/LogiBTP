using System.Text.Json;
using LogiBTP.Documents.Web;
using LogiBTP.Socle.Web.Traitements;
using Xunit;

namespace LogiBTP.Documents.Tests;

/// <summary>Traitement long de la transformation multiple (plan traitements longs, lot 16) : code, clé de périmètre, seuil.</summary>
public class TraitementTransformationMultipleTests
{
    private static readonly TraitementTransformationMultiple<Document, DocumentLigne, DocumentComplet<Document, DocumentLigne>> Traitement = new(null!);

    private static JsonElement Demande(int cible, params long[] sources) =>
        TraitementTransformationMultiple<Document, DocumentLigne, DocumentComplet<Document, DocumentLigne>>.Ecrire(new DemandeTransformationMultiple { CibleTydId = cible, Sources = [.. sources] });

    [Fact]
    public void Code_du_traitement_et_non_arretable()
    {
        ITraitementLong t = Traitement;
        Assert.Equal(TraitementsDocument.TransformationMultiple, t.Code);
        Assert.False(t.Arretable);
        Assert.Null(t.ModuleFacultatif);
    }

    [Fact]
    public void Cle_identique_quel_que_soit_l_ordre_et_les_doublons()
    {
        Assert.Equal(Traitement.CleDePerimetre(Demande(7, 3, 1, 2)), Traitement.CleDePerimetre(Demande(7, 2, 3, 1, 1)));
    }

    [Fact]
    public void Cle_differente_selon_le_type_cible_ou_les_sources()
    {
        var cle = Traitement.CleDePerimetre(Demande(7, 1, 2));
        Assert.NotEqual(cle, Traitement.CleDePerimetre(Demande(8, 1, 2)));
        Assert.NotEqual(cle, Traitement.CleDePerimetre(Demande(7, 1, 3)));
    }

    [Fact]
    public void Seuil_synchrone_fixe_d_apres_la_mesure()
    {
        Assert.Equal(10, TraitementTransformationMultiple<Document, DocumentLigne, DocumentComplet<Document, DocumentLigne>>.SeuilSynchrone);
        Assert.True(Traitement.DelaiCommandes > TimeSpan.FromMinutes(2));
    }
}
