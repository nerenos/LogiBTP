using System.Text.Json;
using LogiBTP.Api.Reprise;
using LogiBTP.Import;
using LogiBTP.Import.Reprise;
using LogiBTP.Socle;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Reprise de données en traitement long (plan traitements longs, lot 24) : contrat, étape d'avancement, connexion chiffrée.</summary>
public class TraitementRepriseTests
{
    private static readonly TraitementReprise Traitement = new(null!, new Chiffrement("chaine-de-test"), null!);

    [Fact]
    public void Code_arretable_cle_unique_par_base()
    {
        Assert.Equal(TraitementsReprise.Reprise, Traitement.Code);
        Assert.True(Traitement.Arretable);
        Assert.Equal(TimeSpan.FromSeconds(RepriseBase.DelaiCommandesCible), Traitement.DelaiCommandes);
        var a = new ParametresReprise { Source = "MDE", Simulation = true }.Ecrire();
        var b = new ParametresReprise { Source = "OPTIM", Simulation = false }.Ecrire();
        Assert.Equal(Traitement.CleDePerimetre(a), Traitement.CleDePerimetre(b));
    }

    [Fact]
    public void Etape_d_avancement_rangee_dans_l_etape_de_la_tache()
    {
        var etape = EtapeSuiviReprise.Ecrire(new AvancementReprise(EtapeReprise.Domaine, "A|B", 3, 14, 12, 1200, 35, 9000));
        Assert.Equal("DOMAINE|A B|12|1200|35|9000", etape);
        Assert.True(etape.Length <= 200);
    }

    [Fact]
    public void Parametres_conservent_la_demande_et_la_connexion_chiffree()
    {
        var chiffrement = new Chiffrement("chaine-de-test");
        var p = new ParametresReprise { Source = "MDE", Connexion = chiffrement.Chiffrer("Server=x;Password=secret")!, Societes = ["1", "2"], DecimalesQte = 3 };
        var json = p.Ecrire();
        Assert.DoesNotContain("secret", json.GetRawText());
        var relu = ParametresReprise.Lire(JsonDocument.Parse(json.GetRawText()).RootElement);
        Assert.Equal("Server=x;Password=secret", chiffrement.Dechiffrer(relu.Connexion));
        Assert.Equal(["1", "2"], relu.Societes);
        Assert.Equal((short)3, relu.DecimalesQte);
    }
}
