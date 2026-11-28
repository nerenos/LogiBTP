using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using Microsoft.AspNetCore.Http;
using Npgsql;
using NpgsqlTypes;
using System.Text;
using System.Text.Json;

namespace LogiBTP.Traitements.Web;

/// <summary>
/// Magasin PostgreSQL des tâches (table <c>traitement</c>, une base par société : connexion de la <see cref="SocieteCourante"/>).
/// Chaque méthode ouvre sa propre connexion, hors de la transaction du traitement. Prise atomique : verrou consultatif de
/// transaction (plafond et identiques vérifiés sans course entre instances) puis <c>FOR UPDATE SKIP LOCKED</c> (Q9) ;
/// rattachement (Q2 a) garanti par l'index unique partiel des tâches en attente. SQL constant, valeurs en paramètres.
/// </summary>
public sealed class MagasinTachesPg(TimeProvider horloge) : IMagasinTaches
{
    private const string Colonnes = """
        tra_id, tra_code, tra_cle, tra_parametres::text, tra_etat, tra_demandeur, tra_profil, tra_groupe, tra_usurpateur,
        tra_delegation, tra_client, tra_rattaches::text, tra_noeud, tra_action, tra_arretable, tra_demande_le,
        tra_commence_le, tra_fini_le, tra_etape, tra_faits, tra_total, tra_resultat::text, tra_erreur_code,
        tra_erreur_message, tra_arret_demande, tra_instance, tra_battement
        """;

    /// <summary>Clé du verrou consultatif de la prise (propre à la base).</summary>
    private const long CleVerrouPrise = 0x4C4F474954524149;

    private static readonly string[] Finaux = [EtatsTraitement.Termine, EtatsTraitement.Erreur, EtatsTraitement.Interrompu, EtatsTraitement.Arrete];

    private DateTimeOffset Maintenant => horloge.GetUtcNow();

    private static async Task<NpgsqlConnection> OuvrirAsync(SocieteCourante societe, CancellationToken ct)
    {
        var c = new NpgsqlConnection(societe.Connexion);
        await c.OpenAsync(ct);
        return c;
    }

    private static NpgsqlParameter P(string nom, object valeur) => new(nom, valeur);

    private static NpgsqlParameter Json(string nom, string? valeur) =>
        new(nom, NpgsqlDbType.Jsonb) { Value = (object?)valeur ?? DBNull.Value };

    private static NpgsqlParameter Texte(string nom, string? valeur) =>
        new(nom, NpgsqlDbType.Text) { Value = (object?)valeur ?? DBNull.Value };

    private static NpgsqlParameter Date(string nom, DateTimeOffset valeur) =>
        new(nom, NpgsqlDbType.TimestampTz) { Value = valeur.ToUniversalTime() };

    private static NpgsqlParameter ListeTextes(string nom, string[]? valeur) =>
        new(nom, NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = (object?)valeur ?? DBNull.Value };

    private static NpgsqlCommand Commande(NpgsqlConnection c, NpgsqlTransaction? tx, string sql, params NpgsqlParameter[] parametres)
    {
        var cmd = new NpgsqlCommand(sql, c, tx);
        cmd.Parameters.AddRange(parametres);
        return cmd;
    }

    private static string? Chaine(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetString(i);

    private static DateTimeOffset? Dh(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetFieldValue<DateTimeOffset>(i);

    private static Tache Lire(NpgsqlDataReader r) => new()
    {
        Id = r.GetGuid(0),
        Code = r.GetString(1),
        Cle = r.GetString(2),
        Parametres = r.GetString(3),
        Etat = r.GetString(4),
        Demandeur = new DemandeurTraitement(r.GetString(5), r.GetString(6), Chaine(r, 7), Chaine(r, 8), Chaine(r, 9), Chaine(r, 10)),
        Rattaches = JsonSerializer.Deserialize<string[]>(r.GetString(11)) ?? [],
        Noeud = r.GetString(12),
        Action = r.GetString(13),
        Arretable = r.GetBoolean(14),
        DemandeLe = r.GetFieldValue<DateTimeOffset>(15),
        CommenceLe = Dh(r, 16),
        FiniLe = Dh(r, 17),
        Etape = Chaine(r, 18),
        Faits = r.GetInt64(19),
        Total = r.GetInt64(20),
        Resultat = Chaine(r, 21),
        ErreurCode = Chaine(r, 22),
        ErreurMessage = Chaine(r, 23),
        ArretDemande = r.GetBoolean(24),
        Instance = Chaine(r, 25),
        Battement = Dh(r, 26),
    };

    private static async Task<Tache?> UneAsync(NpgsqlCommand cmd, CancellationToken ct)
    {
        await using var r = await cmd.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? Lire(r) : null;
    }

    private static ExceptionMetier Introuvable() =>
        new(StatusCodes.Status404NotFound, ErreursTraitement.TraitementIntrouvable, "Traitement introuvable");

    public async Task<(Tache Tache, bool Rattachee)> CreerOuRattacherAsync(SocieteCourante societe, DemandeTache demande, CancellationToken ct)
    {
        await using var c = await OuvrirAsync(societe, ct);
        var d = demande.Demandeur;
        // Une tâche en attente peut être prise entre l'insertion refusée et le rattachement : on recommence.
        for (var essai = 0; essai < 5; essai++)
        {
            await using (var ins = Commande(c, null, $"""
                INSERT INTO traitement (tra_id, tra_code, tra_cle, tra_parametres, tra_demandeur, tra_profil, tra_groupe, tra_usurpateur,
                    tra_delegation, tra_client, tra_noeud, tra_action, tra_arretable, tra_demande_le)
                VALUES (@id, @code, @cle, @parametres, @demandeur, @profil, @groupe, @usurpateur, @delegation, @client, @noeud, @action, @arretable, @maintenant)
                ON CONFLICT (tra_code, tra_cle) WHERE tra_etat = 'EN_ATTENTE' DO NOTHING
                RETURNING {Colonnes}
                """,
                P("id", Guid.NewGuid()), P("code", demande.Code), P("cle", demande.Cle), Json("parametres", demande.Parametres),
                P("demandeur", d.Code), P("profil", d.Profil), Texte("groupe", d.Groupe), Texte("usurpateur", d.Usurpateur),
                Texte("delegation", d.Delegation), Texte("client", d.Client), P("noeud", demande.Noeud), P("action", demande.Action),
                P("arretable", demande.Arretable), Date("maintenant", Maintenant)))
            {
                if (await UneAsync(ins, ct) is { } creee) return (creee, false);
            }
            await using var rat = Commande(c, null, $"""
                UPDATE traitement SET tra_rattaches = CASE
                        WHEN tra_demandeur = @compte OR tra_rattaches @> to_jsonb(@compte::text) THEN tra_rattaches
                        ELSE tra_rattaches || to_jsonb(@compte::text) END
                WHERE tra_code = @code AND tra_cle = @cle AND tra_etat = 'EN_ATTENTE'
                RETURNING {Colonnes}
                """,
                P("compte", d.Code), P("code", demande.Code), P("cle", demande.Cle));
            if (await UneAsync(rat, ct) is { } attente) return (attente, true);
        }
        throw new InvalidOperationException("Création de la tâche impossible : état concurrent instable");
    }

    public async Task<Tache?> PrendreAsync(SocieteCourante societe, string instance, int plafondBase, CancellationToken ct)
    {
        await using var c = await OuvrirAsync(societe, ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        // Sérialise les prises de la base : plafond et identiques en cours vérifiés sans course entre instances.
        await using (var verrou = Commande(c, tx, "SELECT pg_advisory_xact_lock(@cle)", new NpgsqlParameter("cle", CleVerrouPrise))) await verrou.ExecuteNonQueryAsync(ct);
        await using var cmd = Commande(c, tx, $"""
            WITH candidate AS (
                SELECT t.tra_id FROM traitement t
                WHERE t.tra_etat = 'EN_ATTENTE'
                  AND (SELECT count(*) FROM traitement e WHERE e.tra_etat = 'EN_COURS') < @plafond
                  AND NOT EXISTS (SELECT 1 FROM traitement e WHERE e.tra_etat = 'EN_COURS' AND e.tra_code = t.tra_code AND e.tra_cle = t.tra_cle)
                ORDER BY t.tra_ordre
                LIMIT 1
                FOR UPDATE SKIP LOCKED)
            UPDATE traitement SET tra_etat = 'EN_COURS', tra_instance = @instance, tra_commence_le = @maintenant, tra_battement = @maintenant
            WHERE tra_id IN (SELECT tra_id FROM candidate)
            RETURNING {Colonnes}
            """,
            P("plafond", (long)plafondBase), P("instance", instance), Date("maintenant", Maintenant));
        var prise = await UneAsync(cmd, ct);
        await tx.CommitAsync(ct);
        return prise;
    }

    public async Task<bool> AvancerAsync(SocieteCourante societe, Guid id, AvancementTraitement avancement, CancellationToken ct)
    {
        var etape = avancement.Etape is { Length: > LimitesTraitement.LongueurMaxEtape } e ? e[..LimitesTraitement.LongueurMaxEtape] : avancement.Etape;
        await using var c = await OuvrirAsync(societe, ct);
        await using var maj = Commande(c, null, """
            UPDATE traitement SET tra_etape = @etape, tra_faits = @faits, tra_total = @total, tra_battement = @maintenant
            WHERE tra_id = @id AND tra_etat = 'EN_COURS'
            RETURNING tra_arret_demande
            """,
            P("id", id), Texte("etape", etape), P("faits", avancement.Faits), P("total", avancement.Total), Date("maintenant", Maintenant));
        if (await maj.ExecuteScalarAsync(ct) is bool demande) return demande;
        await using var lecture = Commande(c, null, "SELECT tra_arret_demande FROM traitement WHERE tra_id = @id", P("id", id));
        return await lecture.ExecuteScalarAsync(ct) is bool arret ? arret : throw Introuvable();
    }

    public async Task<Tache> TerminerAsync(SocieteCourante societe, Guid id, string? resultat, string etat, CancellationToken ct)
    {
        if (etat is not (EtatsTraitement.Termine or EtatsTraitement.Arrete)) throw new ArgumentException("État final attendu : TERMINE ou ARRETE", nameof(etat));
        if (resultat is not null && Encoding.UTF8.GetByteCount(resultat) > LimitesTraitement.TailleMaxResultat)
            throw new ArgumentException($"Résultat de plus de {LimitesTraitement.TailleMaxResultat} octets : garder le produit lourd dans le module", nameof(resultat));
        await using var c = await OuvrirAsync(societe, ct);
        await using var cmd = Commande(c, null, $"""
            UPDATE traitement SET tra_etat = @etat, tra_resultat = @resultat, tra_fini_le = @maintenant, tra_battement = @maintenant
            WHERE tra_id = @id AND tra_etat = 'EN_COURS'
            RETURNING {Colonnes}
            """,
            P("id", id), P("etat", etat), Json("resultat", resultat), Date("maintenant", Maintenant));
        return await UneAsync(cmd, ct) ?? throw await RefusEtatAsync(c, id, "non en cours", ct);
    }

    public async Task<Tache> EchouerAsync(SocieteCourante societe, Guid id, string code, string message, CancellationToken ct)
    {
        var masque = Masquage.Texte(message) ?? "";
        if (masque.Length > LimitesTraitement.LongueurMaxMessage) masque = masque[..LimitesTraitement.LongueurMaxMessage];
        await using var c = await OuvrirAsync(societe, ct);
        await using var cmd = Commande(c, null, $"""
            UPDATE traitement SET tra_etat = 'ERREUR', tra_erreur_code = @code, tra_erreur_message = @message, tra_fini_le = @maintenant
            WHERE tra_id = @id AND tra_etat IN ('EN_ATTENTE', 'EN_COURS')
            RETURNING {Colonnes}
            """,
            P("id", id), P("code", code), P("message", masque), Date("maintenant", Maintenant));
        return await UneAsync(cmd, ct) ?? throw await RefusEtatAsync(c, id, "déjà finie", ct);
    }

    /// <summary>Tâche inconnue : 404 ; sinon refus d'état (<see cref="InvalidOperationException"/>, comme le magasin en mémoire).</summary>
    private static async Task<Exception> RefusEtatAsync(NpgsqlConnection c, Guid id, string motif, CancellationToken ct)
    {
        await using var cmd = Commande(c, null, "SELECT tra_etat FROM traitement WHERE tra_id = @id", P("id", id));
        return await cmd.ExecuteScalarAsync(ct) is string etat ? new InvalidOperationException($"Tâche {id} {motif} ({etat})") : Introuvable();
    }

    public async Task<Tache> DemanderArretAsync(SocieteCourante societe, Guid id, CancellationToken ct)
    {
        await using var c = await OuvrirAsync(societe, ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        Tache t;
        await using (var lecture = Commande(c, tx, $"SELECT {Colonnes} FROM traitement WHERE tra_id = @id FOR UPDATE", P("id", id)))
            t = await UneAsync(lecture, ct) ?? throw Introuvable();
        string sql;
        if (t.Etat == EtatsTraitement.EnAttente)
            sql = "UPDATE traitement SET tra_etat = 'ARRETE', tra_arret_demande = TRUE, tra_fini_le = @maintenant WHERE tra_id = @id RETURNING ";
        else if (t.Etat == EtatsTraitement.EnCours && t.Arretable)
            sql = "UPDATE traitement SET tra_arret_demande = TRUE WHERE tra_id = @id RETURNING ";
        else throw ExceptionMetier.Conflit(ErreursTraitement.TraitementNonArretable, "Ce traitement ne peut pas être arrêté");
        // Une seule des deux requêtes (textes constants) utilise la date : l'autre l'ignore.
        await using var maj = Commande(c, tx, sql + Colonnes, P("id", id), Date("maintenant", Maintenant));
        var apres = await UneAsync(maj, ct) ?? throw Introuvable();
        await tx.CommitAsync(ct);
        return apres;
    }

    public async Task<Tache?> LireAsync(SocieteCourante societe, Guid id, CancellationToken ct)
    {
        await using var c = await OuvrirAsync(societe, ct);
        await using var cmd = Commande(c, null, $"SELECT {Colonnes} FROM traitement WHERE tra_id = @id", P("id", id));
        return await UneAsync(cmd, ct);
    }

    public async Task<IReadOnlyList<Tache>> ListerAsync(SocieteCourante societe, FiltreTaches filtre, CancellationToken ct)
    {
        await using var c = await OuvrirAsync(societe, ct);
        await using var cmd = Commande(c, null, $"""
            SELECT {Colonnes} FROM traitement
            WHERE (@compte::text IS NULL OR tra_demandeur = @compte OR tra_rattaches @> to_jsonb(@compte::text))
              AND (@etats::text[] IS NULL OR tra_etat = ANY(@etats))
              AND (@depuis::timestamptz IS NULL OR NOT (tra_etat = ANY(@finaux)) OR tra_fini_le >= @depuis)
            ORDER BY tra_ordre DESC
            LIMIT @limite
            """,
            Texte("compte", filtre.Compte),
            ListeTextes("etats", filtre.Etats is { Count: > 0 } ? [.. filtre.Etats] : null),
            new NpgsqlParameter("depuis", NpgsqlDbType.TimestampTz) { Value = filtre.DepuisLe is { } d ? d.ToUniversalTime() : DBNull.Value },
            ListeTextes("finaux", Finaux),
            P("limite", (long)Math.Max(1, filtre.Limite)));
        var liste = new List<Tache>();
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct)) liste.Add(Lire(r));
        return liste;
    }

    public async Task<int> InterrompreAsync(SocieteCourante societe, DateTimeOffset battementAvant, CancellationToken ct)
    {
        await using var c = await OuvrirAsync(societe, ct);
        await using var cmd = Commande(c, null, """
            UPDATE traitement SET tra_etat = 'INTERROMPU', tra_fini_le = @maintenant
            WHERE tra_etat = 'EN_COURS' AND COALESCE(tra_battement, '-infinity'::timestamptz) < @avant
            """,
            Date("maintenant", Maintenant), Date("avant", battementAvant));
        return await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<int> PurgerAsync(SocieteCourante societe, DateTimeOffset finiAvant, CancellationToken ct)
    {
        await using var c = await OuvrirAsync(societe, ct);
        await using var cmd = Commande(c, null, "DELETE FROM traitement WHERE tra_etat = ANY(@finaux) AND tra_fini_le < @avant",
            ListeTextes("finaux", Finaux), Date("avant", finiAvant));
        return await cmd.ExecuteNonQueryAsync(ct);
    }
}
