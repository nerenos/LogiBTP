using LogiBTP.Domaine;
using LogiBTP.FactureElectronique;
using LogiBTP.FactureElectronique.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LogiBTP.Api.Btp;

/// <summary>Signal de notification de la facturation électronique (db/295, facture_electronique_signal) : niveau et activation.</summary>
public sealed record SignalFeParametre(string Code, string Libelle, string Niveau, bool Actif);

/// <summary>Type de pièce de vente et son code BT-3 émis (db/299, type_document.tyd_fe_type_facture) ; null : jamais émis.</summary>
public sealed record TypePieceFeParametre(string Code, string Libelle, string? TypeFacture);

/// <summary>Nature d'article et sa nature biens / services (db/299, nature_element.nat_fe_nature) ; null : selon le type de ligne.</summary>
public sealed record NatureFeParametre(int Id, string Code, string Libelle, bool Actif, string? Nature);

/// <summary>Écriture d'un signal.</summary>
public sealed record ReglageSignalFe(string Niveau, bool Actif);

/// <summary>Écriture du code BT-3 d'un type de pièce (vide : type jamais émis).</summary>
public sealed record ReglageTypePieceFe(string? TypeFacture);

/// <summary>Écriture de la nature biens / services d'une nature d'article (vide : selon le type de ligne).</summary>
public sealed record ReglageNatureFe(string? Nature);

/// <summary>Paramétrage BTP de la facturation électronique : signaux, BT-3 par type de pièce, nature par nature d'article.</summary>
public sealed record ParametrageFe(List<SignalFeParametre> Signaux, List<TypePieceFeParametre> Types, List<NatureFeParametre> Natures);

/// <summary>
/// Écrans de paramétrage de la facturation électronique jusque-là réglés en SQL seulement (TODO § RFE) : niveau et activation
/// des signaux de notification, code BT-3 émis par type de pièce de vente (famille V), nature biens / services par nature
/// d'article. Lecture : droit du module ; écriture : paramétrage (<see cref="SpecialisationFactureElectronique.ExigerParametrage"/>).
/// Les valeurs sont relues à chaque émission et à chaque signal (aucun cache).
/// </summary>
public static class ParametrageFeBtp
{
    /// <summary>Codes BT-3 permis (BR-FR-04 : contrainte ck_tyd_fe_type_facture de db/299).</summary>
    public static readonly IReadOnlySet<string> TypesFacture = new HashSet<string>(StringComparer.Ordinal)
    {
        TypeFacture.Facture, TypeFacture.Autofacture, TypeFacture.Affacturee, TypeFacture.AutofactureAffacturee, TypeFacture.Acompte,
        TypeFacture.AcompteAutofacture, TypeFacture.Rectificative, TypeFacture.RectificativeAutofacturee, TypeFacture.RectificativeAffacturee,
        TypeFacture.RectificativeAutofactureeAffacturee, TypeFacture.AvoirAutofacture, TypeFacture.AvoirRemiseGlobale, TypeFacture.Avoir,
        TypeFacture.AvoirAffacture, TypeFacture.AvoirAutofactureAffacture, TypeFacture.AvoirAcompte,
    };

    private static readonly IReadOnlySet<string> Niveaux = new HashSet<string>(StringComparer.Ordinal)
        { NiveauNotification.Info, NiveauNotification.Attention, NiveauNotification.Urgent };

    private static readonly IReadOnlySet<string> NaturesLigne = new HashSet<string>(StringComparer.Ordinal) { NaturesFe.Biens, NaturesFe.Services };

    /// <summary>Code de refus d'une valeur hors des listes permises (422).</summary>
    public const string ErreurValeur = "PARAMETRE_FE";

    private static string? Vide(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();

    public static async Task<ParametrageFe> LireAsync(DbContext db, CancellationToken ct)
    {
        var signaux = await db.Database.SqlQueryRaw<SignalFeParametre>("""
            SELECT fsi_code AS code, fsi_libelle AS libelle, fsi_niveau AS niveau, fsi_actif AS actif
            FROM facture_electronique_signal ORDER BY fsi_libelle, fsi_code
            """).ToListAsync(ct);
        var types = await db.Database.SqlQueryRaw<TypePieceFeParametre>("""
            SELECT tyd_code AS code, tyd_libelle AS libelle, tyd_fe_type_facture AS type_facture
            FROM type_document WHERE tyd_famille::text = 'V' AND tyd_actif ORDER BY tyd_libelle, tyd_code
            """).ToListAsync(ct);
        var natures = await db.Database.SqlQueryRaw<NatureFeParametre>("""
            SELECT nat_id AS id, nat_code AS code, nat_libelle AS libelle, nat_actif AS actif, nat_fe_nature::text AS nature
            FROM nature_element ORDER BY nat_actif DESC, nat_libelle, nat_code
            """).ToListAsync(ct);
        return new(signaux, types, natures);
    }

    public static async Task<ParametrageFe> EnregistrerSignalAsync(DbContext db, string code, ReglageSignalFe r, CancellationToken ct)
    {
        if (!Niveaux.Contains(r.Niveau)) throw ExceptionMetier.Invalide(ErreurValeur, $"Niveau de notification inconnu : {r.Niveau}");
        var n = await db.Database.ExecuteSqlRawAsync("UPDATE facture_electronique_signal SET fsi_niveau = @n, fsi_actif = @a WHERE fsi_code = @c",
            [new NpgsqlParameter("n", r.Niveau), new NpgsqlParameter("a", r.Actif), new NpgsqlParameter("c", code)], ct);
        if (n == 0) throw ExceptionMetier.Introuvable("Signal");
        return await LireAsync(db, ct);
    }

    public static async Task<ParametrageFe> EnregistrerTypeAsync(DbContext db, string code, ReglageTypePieceFe r, CancellationToken ct)
    {
        var type = Vide(r.TypeFacture);
        if (type is not null && !TypesFacture.Contains(type)) throw ExceptionMetier.Invalide(ErreurValeur, $"Code BT-3 non permis : {type}");
        var n = await db.Database.ExecuteSqlRawAsync("UPDATE type_document SET tyd_fe_type_facture = @t WHERE tyd_code = @c AND tyd_famille::text = 'V'",
            [SqlBtp.P("t", type, NpgsqlTypes.NpgsqlDbType.Varchar), new NpgsqlParameter("c", code)], ct);
        if (n == 0) throw ExceptionMetier.Introuvable("Type de pièce");
        return await LireAsync(db, ct);
    }

    public static async Task<ParametrageFe> EnregistrerNatureAsync(DbContext db, int id, ReglageNatureFe r, CancellationToken ct)
    {
        var nature = Vide(r.Nature);
        if (nature is not null && !NaturesLigne.Contains(nature)) throw ExceptionMetier.Invalide(ErreurValeur, $"Nature biens / services inconnue : {nature}");
        var n = await db.Database.ExecuteSqlRawAsync("UPDATE nature_element SET nat_fe_nature = @v WHERE nat_id = @i",
            [SqlBtp.P("v", nature, NpgsqlTypes.NpgsqlDbType.Char), new NpgsqlParameter("i", id)], ct);
        if (n == 0) throw ExceptionMetier.Introuvable("Nature");
        return await LireAsync(db, ct);
    }

    /// <summary>Routes sous le groupe du module : lecture (droit du module), écritures (paramétrage).</summary>
    public static RouteGroupBuilder MapParametrageFe(this RouteGroupBuilder api)
    {
        static LogiBtpContext Db(HttpContext http) => http.RequestServices.GetRequiredService<LogiBtpContext>();
        static void Exiger(HttpContext http) =>
            http.RequestServices.GetRequiredService<SpecialisationFactureElectronique>().ExigerParametrage(Utilisateur.Depuis(http));

        api.MapGet("/facture-electronique/parametrage", (HttpContext http, CancellationToken ct) => LireAsync(Db(http), ct));
        api.MapPut("/facture-electronique/parametrage/signaux/{code}", async (string code, ReglageSignalFe r, HttpContext http, CancellationToken ct) =>
        {
            Exiger(http);
            return await EnregistrerSignalAsync(Db(http), code, r, ct);
        });
        api.MapPut("/facture-electronique/parametrage/types/{code}", async (string code, ReglageTypePieceFe r, HttpContext http, CancellationToken ct) =>
        {
            Exiger(http);
            return await EnregistrerTypeAsync(Db(http), code, r, ct);
        });
        api.MapPut("/facture-electronique/parametrage/natures/{id:int}", async (int id, ReglageNatureFe r, HttpContext http, CancellationToken ct) =>
        {
            Exiger(http);
            return await EnregistrerNatureAsync(Db(http), id, r, ct);
        });
        return api;
    }
}
