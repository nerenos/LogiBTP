using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Socle;
using LogiBTP.Socle.Testing;
using Xunit;

namespace LogiBTP.Bibliotheque.Tests;

public class CalculElementTests
{
    private static JsonObject Jeu() => CasPartages.Lire(CasPartages.Chemin("modules", "bibliotheque", "tests", "cas", "01_calcul.json"));

    public static TheoryData<string> Cas()
    {
        var data = new TheoryData<string>();
        foreach (var c in Jeu()["cas"]!.AsArray()) data.Add(c!["nom"]!.GetValue<string>());
        return data;
    }

    private static JsonNode? Valeur(decimal? v) => v is null ? null : JsonValue.Create(v.Value);

    /// <summary>Jeu partagé avec calcul.js : PA, PR, PV, coefficient, PV net, prix par unité et alertes identiques.</summary>
    [Theory]
    [MemberData(nameof(Cas))]
    public void Calcul_identique_au_js(string nom)
    {
        var jeu = Jeu();
        var cas = jeu["cas"]!.AsArray().First(c => c!["nom"]!.GetValue<string>() == nom)!;
        var entree = cas["entree"].Deserialize<EntreeElement>(JsonCalcul.Options)!;
        var r = CalculElement.Calculer(entree, jeu["date"]!.GetValue<string>());
        var attendu = cas["attendu"]!.AsObject();
        var fautes = new List<string>();
        foreach (var (champ, v) in new[] { ("pa", r.Pa), ("pr", r.Pr), ("pv", r.Pv), ("coef_benef", r.CoefBenef), ("pv_net", r.PvNet) })
            if (!CasPartages.Egal(Valeur(v), attendu[champ])) fautes.Add($"{champ} : attendu {attendu[champ]?.ToJsonString() ?? "null"}, obtenu {v}");
        Assert.Equal(attendu["alertes"]!.AsArray().Select(a => a!.GetValue<string>()), r.Alertes);
        var unites = attendu["prix_unites"]!.AsArray();
        Assert.Equal(unites.Count, r.PrixUnites.Count);
        for (var i = 0; i < unites.Count; i++)
        {
            var a = unites[i]!.AsObject();
            var o = r.PrixUnites[i];
            Assert.Equal(a["unite"]!.GetValue<string>(), o.Unite);
            foreach (var (champ, v) in new[] { ("ratio", o.Ratio), ("pa", o.Pa), ("pr", o.Pr), ("pv_net", o.PvNet) })
                if (!CasPartages.Egal(Valeur(v), a[champ])) fautes.Add($"{o.Unite}.{champ} : attendu {a[champ]?.ToJsonString() ?? "null"}, obtenu {v}");
        }
        Assert.True(fautes.Count == 0, string.Join(Environment.NewLine, fautes));
    }

    [Fact]
    public void Conversions_identiques_au_js()
    {
        foreach (var c in Jeu()["conversions"]!.AsArray())
        {
            var e = c!["element"].Deserialize<EntreeElement>(JsonCalcul.Options)!;
            var q = CalculElement.Convertir(decimal.Parse(c["quantite"]!.GetValue<string>(), System.Globalization.CultureInfo.InvariantCulture), c["de"]!.GetValue<string>(), c["vers"]!.GetValue<string>(), e);
            Assert.True(CasPartages.Egal(JsonValue.Create(Math.Round(q, 6, MidpointRounding.AwayFromZero)), c["attendu"]), c["nom"]!.GetValue<string>());
        }
    }

    [Fact]
    public void Code_d_appel_avec_prefixe_hors_de_la_bibliotheque()
    {
        Assert.Equal("BET01", CalculElement.CodeAppel("GEN", "BET01", "GEN"));
        Assert.Equal("FOUR:BET01", CalculElement.CodeAppel("FOUR", "BET01", "GEN"));
        Assert.Equal(("FOUR", "BET01"), CalculElement.AnalyserCodeAppel("four: BET01", "GEN"));
        Assert.Equal(("GEN", "BET01"), CalculElement.AnalyserCodeAppel("BET01", "GEN"));
    }
}

public class CoefficientsElementTests
{
    private static JsonObject Jeu() => CasPartages.Lire(CasPartages.Chemin("modules", "bibliotheque", "tests", "cas", "02_coefficients.json"));

    public static TheoryData<string> Cas()
    {
        var data = new TheoryData<string>();
        foreach (var c in Jeu()["cas"]!.AsArray()) data.Add(c!["nom"]!.GetValue<string>());
        return data;
    }

    /// <summary>Jeu partagé avec coefficientsEffectifs (calcul.js) : valeurs et sources identiques.</summary>
    [Theory]
    [MemberData(nameof(Cas))]
    public void Resolution_identique_au_js(string nom)
    {
        var jeu = Jeu();
        var cas = jeu["cas"]!.AsArray().First(c => c!["nom"]!.GetValue<string>() == nom)!;
        var periodes = jeu["periodes"].Deserialize<List<PeriodeCoefficients>>(JsonCalcul.Options)!;
        var e = cas["element"].Deserialize<CoefficientsSaisis>(JsonCalcul.Options)!;
        var d = jeu["defauts"]!;
        var r = CoefficientsElement.Resoudre(e, periodes, cas["date"]!.GetValue<string>(), d["coef_fg_defaut"]!.GetValue<decimal>(), d["coef_benef_defaut"]!.GetValue<decimal>());
        var a = cas["attendu"]!;
        Assert.True(CasPartages.Egal(JsonValue.Create(r.CoefFg), a["coef_fg"]), $"FG {r.CoefFg}");
        Assert.True(CasPartages.Egal(JsonValue.Create(r.CoefBenef), a["coef_benef"]), $"Bénéfice {r.CoefBenef}");
        Assert.Equal(a["sources"]!["coef_fg"]!["portee"]!.GetValue<string>(), r.SourceFg.Portee);
        Assert.Equal(a["sources"]!["coef_benef"]!["portee"]!.GetValue<string>(), r.SourceBenef.Portee);
        Assert.Equal(a["sources"]!["coef_fg"]!["debut"]?.GetValue<string>(), r.SourceFg.Debut);
    }
}

/// <summary>Codes du module : Codes.cs ↔ modules/bibliotheque/js/src/codes.js.</summary>
public class CodesTests
{
    [Fact]
    public void Parite_avec_le_js()
    {
        Assert.Empty(Constantes.Ecarts(CasPartages.Chemin("modules", "bibliotheque", "js", "src", "codes.js"), "GESTION_ELEMENT", typeof(GestionElement)));
        Assert.Empty(Constantes.Ecarts(CasPartages.Chemin("modules", "bibliotheque", "js", "src", "codes.js"), "GENRE_POSTE", typeof(GenrePoste)));
        Assert.Empty(Constantes.Ecarts(CasPartages.Chemin("modules", "bibliotheque", "js", "src", "codes.js"), "SCENARIO_PA", typeof(ScenarioPa)));
        Assert.Empty(Constantes.Ecarts(CasPartages.Chemin("modules", "bibliotheque", "js", "src", "codes.js"), "ACTION_MAJ_PA", typeof(ActionMajPa)));
        Assert.Empty(Constantes.Ecarts(CasPartages.Chemin("modules", "bibliotheque", "js", "src", "codes.js"), "MOTIF_MAJ_PA", typeof(MotifMajPa)));
        Assert.Empty(Constantes.Ecarts(CasPartages.Chemin("modules", "bibliotheque", "js", "src", "codes.js"), "SOURCE_PA_REFERENCE", typeof(SourcePaReference)));
        Assert.Empty(Constantes.Ecarts(CasPartages.Chemin("modules", "bibliotheque", "js", "src", "codes.js"), "TYPE_ELEMENT", typeof(TypeElement)));
        Assert.Empty(Constantes.Ecarts(CasPartages.Chemin("modules", "bibliotheque", "js", "src", "codes.js"), "ERREUR_CALCUL", typeof(ErreurCalculElement)));
        Assert.Empty(Constantes.Ecarts(CasPartages.Chemin("modules", "bibliotheque", "js", "src", "codes.js"), "ERREUR_PROVISOIRE", typeof(ErreurProvisoire)));
    }

    [Theory]
    [InlineData("ARTICLE", true), InlineData("OUVRAGE", true), InlineData("ENSEMBLE", false), InlineData("POSTE_PIED", false), InlineData("TEXTE", false), InlineData(null, false)]
    public void Element_vendu(string? type, bool vendu) => Assert.Equal(vendu, TypeElement.EstVendu(type));
}

public class PremierTarifTests
{
    public static IEnumerable<object[]> NomsDesCas()
        => CasPartages.Lire(CasPartages.Chemin("modules", "bibliotheque", "tests", "cas", "03_premier_tarif.json"))["cas"]!.AsArray().Select(c => new object[] { c!["nom"]!.GetValue<string>() });

    [Theory]
    [MemberData(nameof(NomsDesCas))]
    public void Cas_partages_avec_le_js(string nom)
    {
        var cas = CasPartages.Lire(CasPartages.Chemin("modules", "bibliotheque", "tests", "cas", "03_premier_tarif.json"))["cas"]!.AsArray().First(c => c!["nom"]!.GetValue<string>() == nom)!;
        decimal? pa = cas["pa_fixe"] is null ? null : decimal.Parse(cas["pa_fixe"]!.GetValue<string>(), System.Globalization.CultureInfo.InvariantCulture);
        var r = PremierTarif.Appliquer(cas["autres"]!.GetValue<int>(), cas["principal"]!.GetValue<bool>(), cas["scenario"]?.GetValue<string>(), pa);
        Assert.Equal(cas["attendu"]!["principal"]!.GetValue<bool>(), r.Principal);
        Assert.Equal(cas["attendu"]!["scenario"]!.GetValue<string>(), r.Scenario);
    }

    [Fact]
    public void Premier_tarif_sans_pa_devient_principal_et_change_le_scenario()
        => Assert.Equal((true, "FOURNISSEUR_PRINCIPAL"), PremierTarif.Appliquer(0, false, "FIXE", null));

    [Fact]
    public void Second_tarif_ne_change_rien()
        => Assert.Equal((false, "FIXE"), PremierTarif.Appliquer(2, false, "FIXE", null));

    [Fact]
    public void Element_avec_pa_saisi_garde_son_scenario()
        => Assert.Equal((true, "FIXE"), PremierTarif.Appliquer(0, false, "FIXE", 5m));
}

/// <summary>Point d'accroche des choix : sans spécialisation aucun filtre, spécialisé l'élément écarté disparaît des recherches.</summary>
public class FiltreChoixTests
{
    private class ServiceFiltre(bool filtre) : LogiBTP.Bibliotheque.Web.ServiceBibliotheque(null!, null!)
    {
        public List<string> Codes(IQueryable<LogiBTP.Bibliotheque.Web.Element> source) => FiltreChoix(source).Select(e => e.EleCode).ToList();
        protected override IQueryable<LogiBTP.Bibliotheque.Web.Element> FiltreChoix(IQueryable<LogiBTP.Bibliotheque.Web.Element> elements)
            => filtre ? elements.Where(e => e.EleCode != "B") : base.FiltreChoix(elements);
    }

    private static IQueryable<LogiBTP.Bibliotheque.Web.Element> Elements()
        => new[] { "A", "B", "C" }.Select(c => new LogiBTP.Bibliotheque.Web.Element { EleCode = c }).AsQueryable();

    [Fact]
    public void Sans_specialisation_aucun_filtre() => Assert.Equal(["A", "B", "C"], new ServiceFiltre(false).Codes(Elements()));

    [Fact]
    public void Specialise_l_element_ecarte_disparait_des_choix() => Assert.Equal(["A", "C"], new ServiceFiltre(true).Codes(Elements()));
}

/// <summary>Pagination de la recherche : même contrat que le fournisseur mémoire JS (page de 50, une ligne lue en plus).</summary>
public class PaginationRechercheTests
{
    private static LogiBTP.Bibliotheque.Web.ElementRechercheDto Dto(int n)
        => new(n, "GEN", $"E{n:000}", "ARTICLE", null, "", "u", null, null, null, null, 0m, 0m);

    private static LogiBTP.Bibliotheque.Web.PageRechercheDto Page(int lues)
        => LogiBTP.Bibliotheque.Web.ServiceBibliotheque.Paginer(Enumerable.Range(0, lues).ToList(), Dto);

    [Fact]
    public void Cinquante_et_un_resultats_levent_le_signal_et_rendent_cinquante()
    {
        var p = Page(51);
        Assert.Equal(50, p.Elements.Count);
        Assert.True(p.Tronque);
    }

    [Fact]
    public void Cinquante_resultats_sans_signal()
    {
        var p = Page(50);
        Assert.Equal(50, p.Elements.Count);
        Assert.False(p.Tronque);
    }
}

/// <summary>« BIB:CODE » dans la recherche : mêmes découpages que referenceElement (fournisseurs.js).</summary>
public class ReferenceElementTests
{
    [Fact]
    public void Deux_parties()
        => Assert.Equal(("GEN", "PARP20"), LogiBTP.Bibliotheque.Web.ServiceBibliotheque.ReferenceElement("GEN:PARP20"));

    [Theory]
    [InlineData("PARP20")]
    [InlineData("GEN:")]
    [InlineData(":PARP20")]
    [InlineData(":")]
    public void Sinon_mot_ordinaire(string mot)
        => Assert.Null(LogiBTP.Bibliotheque.Web.ServiceBibliotheque.ReferenceElement(mot));
}

public class PaReferenceTests
{
    private static JsonObject Jeu() => CasPartages.Lire(CasPartages.Chemin("modules", "bibliotheque", "tests", "cas", "04_mise_a_jour_pa.json"));

    public static TheoryData<string> Cas()
    {
        var data = new TheoryData<string>();
        foreach (var c in Jeu()["cas"]!.AsArray()) data.Add(c!["nom"]!.GetValue<string>());
        return data;
    }

    private static JsonNode? V(decimal? v) => v is null ? null : JsonValue.Create(v.Value);

    /// <summary>Jeu partagé avec paReference et planMiseAJourPa (calcul.js) : PA de référence et plan identiques.</summary>
    [Theory]
    [MemberData(nameof(Cas))]
    public void Reference_et_plan_identiques_au_js(string nom)
    {
        var jeu = Jeu();
        var date = jeu["date"]!.GetValue<string>();
        var cas = jeu["cas"]!.AsArray().First(c => c!["nom"]!.GetValue<string>() == nom)!;
        var entree = cas["entree"].Deserialize<EntreeElement>(JsonCalcul.Options)!;
        long? tiers = cas["tiers_id"] is null ? null : cas["tiers_id"]!.GetValue<long>();
        decimal? nouveau = cas["nouveau_pa"] is null ? null : decimal.Parse(cas["nouveau_pa"]!.GetValue<string>(), System.Globalization.CultureInfo.InvariantCulture);

        var attendu = cas["attendu"]!;
        var r = PaReference.Calculer(entree, date, tiers);
        var ar = attendu["reference"]!;
        Assert.True(CasPartages.Egal(V(r.Pa), ar["pa"]), $"référence : attendu {ar["pa"]?.ToJsonString()}, obtenu {r.Pa}");
        Assert.Equal(ar["source"]!.GetValue<string>(), r.Source);
        Assert.Equal(ar["tarif_id"]?.GetValue<long>(), r.TarifId);
        Assert.Equal(ar["alertes"]!.AsArray().Select(a => a!.GetValue<string>()), r.Alertes);

        var p = PaReference.Planifier(entree, nouveau, date, tiers);
        var ap = attendu["plan"]!;
        Assert.Equal(ap["action"]!.GetValue<string>(), p.Action);
        Assert.Equal(ap["motif"]?.GetValue<string>(), p.Motif);
        Assert.True(CasPartages.Egal(V(p.PaFixe), ap["pa_fixe"]), $"pa_fixe : attendu {ap["pa_fixe"]?.ToJsonString()}, obtenu {p.PaFixe}");
        var at = ap["tarif"];
        if (at is null) { Assert.Null(p.Tarif); return; }
        var t = p.Tarif!;
        Assert.Equal(at["id"]?.GetValue<long>(), t.Id);
        Assert.Equal(at["tiers_id"]?.GetValue<long>(), t.TiersId);
        Assert.Equal(at["unite"]!.GetValue<string>(), t.Unite);
        Assert.Equal(at["debut"]?.GetValue<string>(), t.Debut);
        foreach (var (champ, v) in new[] { ("prix", (decimal?)t.Prix), ("prix_public", t.PrixPublic), ("remise1", t.Remise1), ("remise2", t.Remise2) })
            Assert.True(CasPartages.Egal(V(v), at[champ]), $"{champ} : attendu {at[champ]?.ToJsonString()}, obtenu {v}");
    }
}

/// <summary>Code d'un article provisoire : mêmes refus que FournisseurBibliothequeMemoire.creerProvisoire (test JS « article provisoire »).</summary>
public class ArticleProvisoireTests
{
    [Theory]
    [InlineData("tmp1", "TMP1"), InlineData("  a_b-9 ", "A_B-9")]
    public void Code_normalise(string saisie, string attendu) => Assert.Equal(attendu, LogiBTP.Bibliotheque.Web.ServiceBibliotheque.CodeProvisoire(saisie));

    [Theory]
    [InlineData("A:B"), InlineData("A B"), InlineData("")]
    public void Code_refuse(string saisie) => Assert.ThrowsAny<Exception>(() => LogiBTP.Bibliotheque.Web.ServiceBibliotheque.CodeProvisoire(saisie));

    [Fact]
    public void Code_de_31_caracteres_refuse_et_de_30_accepte()
    {
        Assert.Equal(new string('A', 30), LogiBTP.Bibliotheque.Web.ServiceBibliotheque.CodeProvisoire(new string('a', 30)));
        Assert.ThrowsAny<Exception>(() => LogiBTP.Bibliotheque.Web.ServiceBibliotheque.CodeProvisoire(new string('A', 31)));
    }

    [Fact]
    public void Le_resultat_de_recherche_porte_le_marqueur_provisoire()
    {
        var dto = new LogiBTP.Bibliotheque.Web.ElementRechercheDto(1, "GEN", "T", "ARTICLE", null, "", "u", null, null, null, null, 1m, 1m, true);
        Assert.True(dto.Provisoire);
    }
}
