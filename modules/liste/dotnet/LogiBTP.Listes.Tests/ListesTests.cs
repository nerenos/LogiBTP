using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Socle;
using LogiBTP.Socle.Testing;
using Npgsql;
using NpgsqlTypes;
using Xunit;

namespace LogiBTP.Listes.Tests;

public class ValidationRequeteTests
{
    [Theory]
    [InlineData("SELECT * FROM document")]
    [InlineData("  select id, 'a;b' AS t from x ;  ")]
    [InlineData("WITH t AS (SELECT 1 AS id) SELECT * FROM t")]
    [InlineData("(SELECT 1 AS id)")]
    [InlineData("SELECT 1 AS id -- ; DROP TABLE x")]
    [InlineData("SELECT \"update\" FROM x")]
    [InlineData("SELECT commentaire, settings_id FROM x")]
    public void Requetes_acceptees(string sql) => ValidationRequete.Valider(sql);

    [Theory]
    [InlineData("", "REQUETE_VIDE")]
    [InlineData("SELECT 1; SELECT 2", "REQUETE_MULTIPLE")]
    [InlineData("DELETE FROM document", "REQUETE_SELECT")]
    [InlineData("WITH d AS (DELETE FROM document RETURNING *) SELECT * FROM d", "REQUETE_INTERDITE")]
    [InlineData("SELECT * FROM x FOR UPDATE", "REQUETE_INTERDITE")]
    [InlineData("SELECT set_config('a', 'b', false); SET ROLE postgres", "REQUETE_MULTIPLE")]
    [InlineData("SELECT $$; DROP TABLE x; $$", "REQUETE_INTERDITE")]
    [InlineData("SELECT 'non terminé", "REQUETE_SYNTAXE")]
    public void Requetes_refusees(string sql, string code) =>
        Assert.Equal(code, Assert.Throws<ErreurListe>(() => ValidationRequete.Valider(sql)).Code);
}

/// <summary>Date de référence et début d'exercice d'un cas du jeu partagé (périodes de vue).</summary>
internal static class CasPeriode
{
    public static ConstructeurRequete AvecPeriode(this ConstructeurRequete c, JsonNode? cas)
    {
        if (cas?["reference"] is { } r) c.Reference = DateOnly.Parse(r.GetValue<string>());
        if (cas?["debut_exercice"] is { } e) c.DebutExercice = DateOnly.Parse(e.GetValue<string>());
        return c;
    }
}

public class PeriodesDeVueTests
{
    private readonly JsonObject _jeu = CasPartages.Lire(CasPartages.Chemin("modules", "liste", "tests", "cas", "02_requete.json"));

    private SourceResolue Source() => new("SELECT * FROM \"v\"",
        _jeu["source"]!["colonnes"]!.AsArray().Select(c => new ColonneSource(c!["code"]!.GetValue<string>(), c["type"]!.GetValue<string>())).ToList(),
        "id", "type_element", null);

    /// <summary>Bornes (paramètres du SQL) et refus des cas « période de vue » du jeu partagé, sans base de données.</summary>
    [Fact]
    public void Bornes_et_refus_identiques_au_jeu_partage()
    {
        var vus = 0;
        foreach (var c in _jeu["cas"]!.AsArray().Where(n => n!["filtres"]?.AsArray().Any(f => f!["op"]!.GetValue<string>() == "periode") == true))
        {
            var def = new DefinitionVue
            {
                Colonnes = Source().Colonnes.Select(x => new ColonneVue { Code = x.Code }).ToList(),
                Filtres = c!["filtres"].Deserialize<List<FiltreVue>>(JsonCalcul.Options)!,
            };
            var construit = new ConstructeurRequete(Source(), def, new DemandeListe()).AvecPeriode(c);
            if (c["erreur"] is { } erreur)
            {
                Assert.Equal(erreur.GetValue<string>(), Assert.Throws<ErreurListe>(() => construit.Lot(2)).Code);
                continue;
            }
            var r = construit.Lot(2);
            var bornes = c["bornes"]!.AsArray().Select(n => n!.GetValue<string>()).ToArray();
            var colonne = c["filtres"]![0]!["colonne"]!.GetValue<string>();
            Assert.Contains($"(s.\"{colonne}\")::date BETWEEN CAST(@p0 AS date) AND CAST(@p1 AS date)", r.Texte);
            Assert.Equal(bornes, new[] { r.Parametres[0].Valeur?.ToString(), r.Parametres[1].Valeur?.ToString() });
            vus++;
        }
        Assert.True(vus >= 5);
    }

    /// <summary>Période d'un agrégat sur une colonne inconnue : même refus que le JS, sans base de données.</summary>
    [Fact]
    public void Agregats_refuses_comme_le_js()
    {
        foreach (var c in _jeu["agregats"]!.AsArray().Where(n => n!["erreur"] is not null))
        {
            var agregats = c!["agregats"].Deserialize<List<AgregatListe>>(JsonCalcul.Options)!;
            var def = new DefinitionVue { Colonnes = Source().Colonnes.Select(x => new ColonneVue { Code = x.Code }).ToList() };
            var construit = new ConstructeurRequete(Source(), def, new DemandeListe()).AvecPeriode(c);
            Assert.Equal(c["erreur"]!.GetValue<string>(), Assert.Throws<ErreurListe>(() => construit.Agregats(agregats)).Code);
        }
    }
}

public class ConstructeurRequeteTests
{
    private static readonly SourceResolue Source = new("SELECT * FROM \"v\"",
        [new("id", "integer"), new("nom", "text"), new("montant", "numeric"), new("ville", "text")], "id", null, "salarie");

    private static DefinitionVue Def() => new()
    {
        Colonnes = [new() { Code = "nom" }, new() { Code = "montant", Recherche = false }, new() { Code = "calcul", Calcul = true }],
    };

    [Fact]
    public void Colonne_inconnue_refusee_dans_les_segments()
    {
        var d = new DemandeListe { Segments = new() { ["nom\"; DROP TABLE x; --"] = ["a"] } };
        Assert.Equal("COLONNE_INCONNUE", Assert.Throws<ErreurListe>(() => new ConstructeurRequete(Source, Def(), d).Lot(10)).Code);
    }

    [Fact]
    public void Tri_sur_colonne_inconnue_ignore_et_colonnes_calculees_jamais_lues()
    {
        var d = new DemandeListe { Tri = [new() { Colonne = "inconnue" }, new() { Colonne = "montant", Sens = "desc" }] };
        var r = new ConstructeurRequete(Source, Def(), d).Lot(10);
        Assert.Contains("ORDER BY (s.\"montant\" IS NULL), s.\"montant\" DESC, s.\"id\" ASC", r.Texte);
        Assert.DoesNotContain("inconnue", r.Texte);
        Assert.DoesNotContain("calcul", r.Texte);
    }

    [Fact]
    public void Recherche_parametree_sur_les_colonnes_de_recherche()
    {
        var r = new ConstructeurRequete(Source, Def(), new DemandeListe { Recherche = "50% lyon_" }).Lot(10);
        Assert.Contains("f_sans_accent(s.\"nom\"::text) LIKE", r.Texte);
        Assert.DoesNotContain("s.\"montant\"::text) LIKE", r.Texte);
        Assert.Contains(r.Parametres, p => (string?)p.Valeur == "%50\\%%");
        Assert.Contains(r.Parametres, p => (string?)p.Valeur == "%lyon\\_%");
    }

    [Fact]
    public void Filtre_de_vue_parametre_et_type()
    {
        var def = Def();
        def.Filtres = [new() { Colonne = "montant", Op = "entre", Valeur = "10,5", Valeur2 = "20" }, new() { Colonne = "nom", Op = "contient", Valeur = "é%" }];
        var r = new ConstructeurRequete(Source, def, new DemandeListe()).Lot(10);
        Assert.Contains("s.\"montant\" BETWEEN CAST(@p0 AS numeric) AND CAST(@p1 AS numeric)", r.Texte);
        Assert.Equal("10.5", r.Parametres[0].Valeur);
        Assert.Contains(r.Parametres, p => (string?)p.Valeur == "%é\\%%");
    }

    /// <summary>B1228A-M3 : montant vidé dès la source pour les seules lignes de vente, donc aussi au tri, aux totaux et aux filtres.</summary>
    [Fact]
    public void Colonnes_videes_par_type_des_la_source()
    {
        var c = new ConstructeurRequete(Source, Def(), new DemandeListe()) { ColonnesVidees = ["montant", "absente"], TypesVides = ["V_DEVIS"] };
        var r = c.Lot(10);
        Assert.Contains("THEN NULL ELSE b.\"montant\" END AS \"montant\"", r.Texte);
        Assert.DoesNotContain("absente", r.Texte);
        Assert.Contains(r.Parametres, p => p.Valeur is string[] t && t.SequenceEqual(["V_DEVIS"]));
        Assert.DoesNotContain("CASE WHEN", new ConstructeurRequete(Source, Def(), new DemandeListe()) { ColonnesVidees = ["montant"] }.Lot(10).Texte);
    }

    [Fact]
    public void Fiches_en_sommeil_masquees_sauf_option_de_la_vue()
    {
        var avecUsage = new SourceResolue("SELECT * FROM \"v\"", [new("id", "integer"), new("nom", "text"), new("usage", "text")], "id", null, "salarie");
        var def = Def();
        Assert.Contains("s.\"usage\"", new ConstructeurRequete(avecUsage, def, new DemandeListe()).Lot(10).Texte);
        Assert.DoesNotContain("usage", new ConstructeurRequete(Source, def, new DemandeListe()).Lot(10).Texte);
        def.Sommeil = true;
        Assert.DoesNotContain("usage", new ConstructeurRequete(avecUsage, def, new DemandeListe()).Lot(10).Texte);
    }

    [Fact]
    public void Filtre_de_vue_operateur_ou_colonne_inconnus_refuses()
    {
        var def = Def();
        def.Filtres = [new() { Colonne = "nom", Op = "; DROP" }];
        Assert.Equal("FILTRE_OPERATEUR", Assert.Throws<ErreurListe>(() => new ConstructeurRequete(Source, def, new DemandeListe()).Lot(10)).Code);
        def.Filtres = [new() { Colonne = "inconnue", Op = "=" }];
        Assert.Equal("COLONNE_INCONNUE", Assert.Throws<ErreurListe>(() => new ConstructeurRequete(Source, def, new DemandeListe()).Lot(10)).Code);
    }

    [Fact]
    public void Types_du_theme_sur_la_colonne_type_ou_le_type_constant()
    {
        var c = new ConstructeurRequete(Source, Def(), new DemandeListe()) { TypesTheme = ["salarie", "interim"] };
        var r = c.Lot(10);
        Assert.Contains("(@p0)::text = ANY(@p1)", r.Texte);
        Assert.Equal(new[] { "salarie", "interim" }, (string[])r.Parametres[1].Valeur!);
        var avecColonne = Source with { ColonneType = "ville", TypeElement = null };
        Assert.Contains("(s.\"ville\")::text = ANY(@p0)", new ConstructeurRequete(avecColonne, Def(), new DemandeListe()) { TypesTheme = ["x"] }.Lot(10).Texte);
    }

    [Fact]
    public void Types_refuses_et_colonnes_masquees_par_les_droits()
    {
        var avecColonne = Source with { ColonneType = "ville", TypeElement = null };
        var r = new ConstructeurRequete(avecColonne, Def(), new DemandeListe { Recherche = "dupont" })
            { TypesRefuses = ["V_FACTURE"], ColonnesMasquees = new HashSet<string> { "nom" } }.Lot(10);
        Assert.Contains("NOT ((s.\"ville\")::text = ANY(@p0))", r.Texte);
        Assert.DoesNotContain("s.\"nom\"", r.Texte);
        var def = Def();
        def.Filtres = [new() { Colonne = "nom", Op = "=", Valeur = "x" }];
        Assert.Equal("COLONNE_CONFIDENTIELLE", Assert.Throws<ErreurListe>(() =>
            new ConstructeurRequete(Source, def, new DemandeListe()) { ColonnesMasquees = new HashSet<string> { "nom" } }.Lot(10)).Code);
    }

    [Fact]
    public void Saisie_colonnes_controlees_valeurs_typees()
    {
        var source = Source with
        {
            Colonnes = [new("id", "integer"), new("nom", "text", true), new("montant", "numeric", true), new("ville", "text", false)],
            Table = "\"v\"",
        };
        var def = new DefinitionVue { Colonnes = [new() { Code = "nom", Modifiable = true }, new() { Code = "montant", Modifiable = true }, new() { Code = "ville", Modifiable = true }] };
        var c = new ConstructeurRequete(source, def, new DemandeListe());
        var r = c.MiseAJour("12", new Dictionary<string, string?> { ["montant"] = "10,5", ["nom"] = null });
        Assert.Equal("UPDATE \"v\" SET \"montant\" = CAST(@p0 AS numeric), \"nom\" = NULL WHERE \"id\" = CAST(@p1 AS integer)", r.Texte);
        Assert.Equal("10.5", r.Parametres[0].Valeur);
        // Colonne non modifiable dans la base, ou non cochée dans la vue, ou source en lecture seule : refus.
        Assert.Equal("COLONNE_NON_MODIFIABLE", Assert.Throws<ErreurListe>(() => c.MiseAJour("12", new Dictionary<string, string?> { ["ville"] = "x" })).Code);
        Assert.Equal("COLONNE_NON_MODIFIABLE", Assert.Throws<ErreurListe>(() => c.MiseAJour("12", new Dictionary<string, string?> { ["\"; DROP"] = "x" })).Code);
        var lecture = new ConstructeurRequete(source with { Table = null }, def, new DemandeListe());
        Assert.Equal("SOURCE_LECTURE_SEULE", Assert.Throws<ErreurListe>(() => lecture.MiseAJour("12", new Dictionary<string, string?> { ["nom"] = "x" })).Code);
        Assert.Contains("FOR UPDATE", c.Verrou("12").Texte);
    }

    [Fact]
    public void Curseur_incompatible_refuse()
    {
        var d = new DemandeListe { Tri = [new() { Colonne = "nom" }], Apres = ["x"] };
        Assert.Equal("CURSEUR", Assert.Throws<ErreurListe>(() => new ConstructeurRequete(Source, Def(), d).Lot(10)).Code);
    }

    [Fact]
    public void Valeurs_chiffrees_masquees()
    {
        var m = LogiBTP.Listes.Web.ServiceListe.SecretMasque;
        Assert.Equal(m, LogiBTP.Listes.Web.ServiceListe.MasquerSecret("chiffre:v1:QUJD+/=="));
        Assert.Equal($"{{\"code\": \"{m}\", \"x\": 1}}", LogiBTP.Listes.Web.ServiceListe.MasquerSecret("{\"code\": \"chiffre:v1:QUJD\", \"x\": 1}"));
        Assert.Equal("texte", LogiBTP.Listes.Web.ServiceListe.MasquerSecret("texte"));
        Assert.Equal(12, LogiBTP.Listes.Web.ServiceListe.MasquerSecret(12));
    }
}

/// <summary>
/// Jeux partagés exécutés sur PostgreSQL (schéma du module Liste requis : f_sans_accent). Ignorés sans la
/// variable d'environnement LOGIBTP_TEST_PG (chaîne de connexion), par exemple :
/// Host=localhost;Port=5433;Database=logibtp;Username=logibtp;Password=logibtp
/// </summary>
public sealed class IntegrationPostgresTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private readonly string _table = $"test_liste_{Guid.NewGuid():N}";
    private NpgsqlConnection? _cnx;
    private readonly JsonObject _jeu = CasPartages.Lire(CasPartages.Chemin("modules", "liste", "tests", "cas", "02_requete.json"));

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        _cnx = new NpgsqlConnection(Connexion);
        await _cnx.OpenAsync();
        await Executer($"CREATE TABLE {_table} (id integer PRIMARY KEY, nom text, ville text, service text, montant numeric, actif boolean, type_element text, etiquettes text[], embauche date, embauche_le timestamp)");
        foreach (var l in _jeu["source"]!["lignes"]!.AsArray())
        {
            await using var cmd = new NpgsqlCommand($"INSERT INTO {_table} VALUES (@id, @nom, @ville, @service, @montant, @actif, @type_element, @etiquettes, @embauche, @embauche_le)", _cnx);
            cmd.Parameters.AddWithValue("id", l!["id"]!.GetValue<int>());
            foreach (var c in new[] { "nom", "ville", "service", "type_element" }) cmd.Parameters.Add(new NpgsqlParameter(c, NpgsqlDbType.Text) { Value = (object?)l[c]?.GetValue<string>() ?? DBNull.Value });
            cmd.Parameters.Add(new NpgsqlParameter("montant", NpgsqlDbType.Numeric) { Value = (object?)l["montant"]?.GetValue<decimal>() ?? DBNull.Value });
            cmd.Parameters.Add(new NpgsqlParameter("embauche", NpgsqlDbType.Date) { Value = l["embauche"] is { } e ? (object)DateOnly.Parse(e.GetValue<string>()).ToDateTime(TimeOnly.MinValue) : DBNull.Value });
            cmd.Parameters.Add(new NpgsqlParameter("embauche_le", NpgsqlDbType.Timestamp) { Value = l["embauche_le"] is { } le ? (object)DateTime.Parse(le.GetValue<string>(), System.Globalization.CultureInfo.InvariantCulture) : DBNull.Value });
            cmd.Parameters.AddWithValue("actif", l["actif"]!.GetValue<bool>());
            cmd.Parameters.Add(new NpgsqlParameter("etiquettes", NpgsqlDbType.Array | NpgsqlDbType.Text)
            {
                Value = (object?)l["etiquettes"]?.AsArray().Select(n => n!.GetValue<string>()).ToArray() ?? DBNull.Value,
            });
            await cmd.ExecuteNonQueryAsync();
        }
    }

    public async Task DisposeAsync()
    {
        if (_cnx is null) return;
        await Executer($"DROP TABLE IF EXISTS {_table}");
        await _cnx.DisposeAsync();
    }

    private async Task Executer(string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, _cnx);
        await cmd.ExecuteNonQueryAsync();
    }

    private async Task<List<Dictionary<string, object?>>> Lire(RequeteSql r)
    {
        await using var cmd = new NpgsqlCommand(r.Texte, _cnx);
        foreach (var p in r.Parametres)
        {
            cmd.Parameters.Add(p.Valeur switch
            {
                int n => new NpgsqlParameter(p.Nom, NpgsqlDbType.Integer) { Value = n },
                string[] t => new NpgsqlParameter(p.Nom, NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = t },
                var v => new NpgsqlParameter(p.Nom, NpgsqlDbType.Text) { Value = (object?)v?.ToString() ?? DBNull.Value },
            });
        }
        var res = new List<Dictionary<string, object?>>();
        await using var rd = await cmd.ExecuteReaderAsync();
        while (await rd.ReadAsync())
        {
            var l = new Dictionary<string, object?>();
            for (var i = 0; i < rd.FieldCount; i++) l[rd.GetName(i)] = rd.IsDBNull(i) ? null : rd.GetValue(i);
            res.Add(l);
        }
        return res;
    }

    private SourceResolue Source() => new($"SELECT * FROM {_table}",
        [new("id", "integer"), new("nom", "text"), new("ville", "text"), new("service", "text"), new("montant", "numeric"), new("actif", "boolean"), new("type_element", "text"), new("etiquettes", "ARRAY"), new("embauche", "date"), new("embauche_le", "timestamp")],
        "id", "type_element", null);

    private static IReadOnlyList<string> Types(JsonNode? types) => types?.AsArray().Select(n => n!.GetValue<string>()).ToList() ?? [];

    private DefinitionVue Def(JsonNode? filtres = null)
    {
        var recherche = _jeu["recherche"]!.AsArray().Select(n => n!.GetValue<string>()).ToHashSet();
        return new DefinitionVue
        {
            Colonnes = Source().Colonnes.Select(c => new ColonneVue { Code = c.Code, Recherche = recherche.Contains(c.Code) }).ToList(),
            Filtres = filtres?.Deserialize<List<FiltreVue>>(JsonCalcul.Options) ?? [],
        };
    }

    private static DemandeListe Demande(JsonNode? requete) =>
        requete?.Deserialize<DemandeListe>(JsonCalcul.Options) ?? new DemandeListe();

    [Fact]
    public async Task Normalisation_identique_au_js()
    {
        if (_cnx is null) return;
        foreach (var c in CasPartages.Lire(CasPartages.Chemin("modules", "liste", "tests", "cas", "01_normalisation.json"))["cas"]!.AsArray())
        {
            await using var cmd = new NpgsqlCommand("SELECT f_sans_accent(@t)", _cnx);
            cmd.Parameters.AddWithValue("t", c!["texte"]!.GetValue<string>());
            Assert.Equal(c["attendu"]!.GetValue<string>(), (string?)await cmd.ExecuteScalarAsync());
        }
    }

    [Fact]
    public async Task Lots_par_cle_identiques_au_js()
    {
        if (_cnx is null) return;
        foreach (var c in _jeu["cas"]!.AsArray())
        {
            var d = Demande(c!["requete"]);
            var ids = new List<int>();
            for (var tour = 0; tour < 20; tour++)
            {
                var constructeur = new ConstructeurRequete(Source(), Def(c["filtres"]), d) { TypesTheme = Types(c["types"]) }.AvecPeriode(c);
                var tri = constructeur.Tri();
                if (c["erreur"] is { } erreur)
                {
                    Assert.Equal(erreur.GetValue<string>(), Assert.Throws<ErreurListe>(() => constructeur.Lot(2)).Code);
                    ids = c["attendu"]!.AsArray().Select(n => n!.GetValue<int>()).ToList();
                    break;
                }
                var lignes = await Lire(constructeur.Lot(2));
                var suite = lignes.Count > 2;
                if (suite) lignes.RemoveAt(2);
                ids.AddRange(lignes.Select(l => Convert.ToInt32(l["_id"])));
                if (!suite) break;
                var derniere = lignes[^1];
                d.Apres = [.. Enumerable.Range(0, tri.Count).Select(i => derniere[$"_t{i}"] as string), derniere["_tid"] as string];
            }
            Assert.True(c["attendu"]!.AsArray().Select(n => n!.GetValue<int>()).SequenceEqual(ids), $"{c["nom"]} : obtenu [{string.Join(", ", ids)}]");
        }
    }

    [Fact]
    public async Task Comptes_de_segments_identiques_au_js()
    {
        if (_cnx is null) return;
        foreach (var c in _jeu["segments"]!.AsArray())
        {
            var r = new ConstructeurRequete(Source(), Def(c!["filtres"]), Demande(c["requete"])) { TypesTheme = Types(c["types"]) }.Segments(c["colonne"]!.GetValue<string>());
            var obtenus = (await Lire(r)).Select(l => (l["valeur"] as string, Convert.ToInt64(l["nombre"]))).ToList();
            var attendus = c["attendu"]!.AsArray().Select(a => (a!["valeur"]?.GetValue<string>(), a["nombre"]!.GetValue<long>())).ToList();
            Assert.Equal(attendus, obtenus);
        }
    }
    [Fact]
    public async Task Agregats_identiques_au_js()
    {
        if (_cnx is null) return;
        foreach (var c in _jeu["agregats"]!.AsArray())
        {
            var agregats = c!["agregats"].Deserialize<List<AgregatListe>>(JsonCalcul.Options)!;
            var constructeur = new ConstructeurRequete(Source(), Def(c["filtres"]), Demande(c["requete"])).AvecPeriode(c);
            if (c["erreur"] is { } erreur)
            {
                Assert.Equal(erreur.GetValue<string>(), Assert.Throws<ErreurListe>(() => constructeur.Agregats(agregats)).Code);
                continue;
            }
            var l = (await Lire(constructeur.Agregats(agregats))).Single();
            decimal? Valeur(string cle) => l[cle] is null or DBNull ? null : Convert.ToDecimal(l[cle]);
            var obtenus = new Dictionary<string, decimal?> { ["_lignes"] = Valeur("_lignes") };
            for (var i = 0; i < agregats.Count; i++)
            {
                obtenus[agregats[i].Code] = agregats[i].Calcul == "ratio"
                    ? (Valeur($"a{i}d") is { } d && d != 0 ? Valeur($"a{i}n") / d : null)
                    : Valeur($"a{i}");
            }
            foreach (var (code, attendu) in c["attendu"]!.AsObject())
            {
                var o = obtenus[code];
                if (attendu is null) Assert.True(o is null, $"{c["nom"]} : {code}");
                else Assert.True(o is { } x && Math.Abs(x - attendu.GetValue<decimal>()) < 0.000001m, $"{c["nom"]} : {code} = {o}");
            }
        }
    }
}
