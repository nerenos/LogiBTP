using LogiBTP.Crm;
using LogiBTP.Crm.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LogiBTP.Api.Btp;

/// <summary>Réserve saisie au bureau : texte, délai de levée et responsable (vide : conducteur ou chargé d'affaires du chantier).</summary>
public sealed record ReserveSaisie(string? Libelle, DateOnly? Echeance = null, long? ResponsableId = null);

/// <summary>Levée d'une réserve au bureau : jour (aujourd'hui par défaut) et commentaire.</summary>
public sealed record LeveeReserveMarche(DateOnly? Le = null, string? Commentaire = null);

/// <summary>Réserve d'un marché, saisie au bureau ou signée sur le terrain (<c>EntId</c> : son ordre de pose ; <c>Marche</c> vide : ordre rattaché au seul chantier).</summary>
public sealed record ReserveMarche(long Id, int MarcheId, string? Marche, long? EntId, string? Ordre, string Libelle, DateOnly RecueLe, DateOnly? Echeance, long? ResponsableId,
    string? Responsable, string Etat, DateOnly? LeveeLe, string? LeveePar, string? Commentaire, long? NoteId);

/// <summary>Réception d'un marché de vente, telle que la fiche du marché la porte.</summary>
public sealed record ReceptionMarche(int Id, string Code, string? Libelle, DateOnly? Reception, bool Reserves, DateOnly? LeveesLe);

/// <summary>
/// Réception et réserves, vues du marché et de son chantier (campagne B1226B, M55 et M56, db/1.24). Une réserve du bureau a
/// un texte, un délai et un responsable, et crée sa tâche du CRM ; les réserves signées sur le terrain sont montrées avec
/// elles. Première réserve : le marché passe « avec réserves » ; dernière levée : la levée est datée sur le marché, ce qui
/// débloque la retenue de garantie (<see cref="RetenuesMarche"/>). Routes : <c>/api/structure/marches/{id}/reserves</c> et
/// <c>/api/structure/chantiers/{id}/reserves</c>.
/// </summary>
public static class ReservesMarcheBtp
{
    /// <summary>Délai proposé de la tâche quand la réserve n'en a pas, en jours (comme les réserves du terrain).</summary>
    private const int Delai = 7;

    private sealed record MarcheLu(string Code, int ChaId, DateOnly? Reception, long? Responsable);
    private sealed record ReserveLue(string Etat, long? NoteId, bool Terrain);

    /// <summary>Réserves d'un marché : les siennes, et celles des ordres de pose de son chantier (mêmes règles que la retenue de garantie).</summary>
    private const string Portee = """
        (r.rre_mar_id = m.mar_id OR (r.rre_mar_id IS NULL AND (d.ent_marche_id = m.mar_id OR (m.mar_sens <> 'ST' AND d.ent_marche_id IS NULL AND d.ent_chantier_id = m.mar_cha_id))))
        """;

    private const string Colonnes = """
        SELECT DISTINCT ON (r.rre_id) r.rre_id AS id, m.mar_id AS marche_id,
               CASE WHEN r.rre_mar_id IS NOT NULL OR d.ent_marche_id IS NOT NULL THEN m.mar_code END AS marche, d.ent_id, d.ent_numero AS ordre, r.rre_libelle AS libelle,
               coalesce(p.rec_le, r.rre_cree_le::date) AS recue_le, r.rre_echeance AS echeance, r.rre_responsable_ind_id AS responsable_id,
               nullif(trim(concat_ws(' ', i.ind_prenom, i.ind_nom)), '') AS responsable, r.rre_etat AS etat, r.rre_levee_le::date AS levee_le,
               r.rre_levee_par AS levee_par, r.rre_levee_commentaire AS commentaire, r.rre_note_id AS note_id
        FROM reception_reserve r LEFT JOIN document d ON d.ent_id = r.rre_ent_id LEFT JOIN reception_pose p ON p.rec_id = r.rre_rec_id
        LEFT JOIN individu i ON i.ind_id = r.rre_responsable_ind_id
        """;

    private const string SqlMarche = Colonnes + " JOIN marche m ON m.mar_id = @id AND " + Portee + " ORDER BY r.rre_id, m.mar_id";
    private const string SqlChantier = Colonnes + " JOIN marche m ON m.mar_cha_id = @id AND m.mar_sens <> 'ST' AND " + Portee + " ORDER BY r.rre_id, m.mar_id";

    private static async Task<object> DuMarcheAsync(DbContext db, int id, CancellationToken ct) => new
    {
        receptions = await db.Database.SqlQueryRaw<ReceptionMarche>("""
            SELECT mar_id AS id, mar_code AS code, mar_libelle AS libelle, mar_date_reception AS reception, mar_reserves AS reserves, mar_reserves_levees_le AS levees_le
            FROM marche WHERE mar_id = @id
            """, new NpgsqlParameter("id", id)).ToListAsync(ct),
        reserves = await db.Database.SqlQueryRaw<ReserveMarche>(SqlMarche, new NpgsqlParameter("id", id)).ToListAsync(ct),
    };

    /// <summary>Réceptions des marchés de vente du chantier et toutes leurs réserves.</summary>
    public static async Task<object> DuChantierAsync(DbContext db, int id, CancellationToken ct) => new
    {
        receptions = await db.Database.SqlQueryRaw<ReceptionMarche>("""
            SELECT mar_id AS id, mar_code AS code, mar_libelle AS libelle, mar_date_reception AS reception, mar_reserves AS reserves, mar_reserves_levees_le AS levees_le
            FROM marche WHERE mar_cha_id = @id AND mar_sens <> 'ST' ORDER BY mar_code
            """, new NpgsqlParameter("id", id)).ToListAsync(ct),
        reserves = await db.Database.SqlQueryRaw<ReserveMarche>(SqlChantier, new NpgsqlParameter("id", id)).ToListAsync(ct),
    };

    private static async Task<MarcheLu> MarcheAsync(DbContext db, int id, CancellationToken ct) =>
        await db.Database.SqlQueryRaw<MarcheLu>("""
            SELECT m.mar_code AS code, m.mar_cha_id AS cha_id, m.mar_date_reception AS reception,
                   coalesce(c.cha_conducteur_ind_id, c.cha_charge_ind_id, a.aff_responsable_ind_id) AS responsable
            FROM marche m JOIN chantier c ON c.cha_id = m.mar_cha_id LEFT JOIN affaire a ON a.aff_id = c.cha_aff_id WHERE m.mar_id = @id
            """, new NpgsqlParameter("id", id)).FirstOrDefaultAsync(ct) ?? throw ExceptionMetier.Introuvable($"Marché {id}");

    /// <summary>Réserve ajoutée au marché réceptionné, avec sa tâche. Responsable vide : conducteur, sinon chargé d'affaires, sinon l'auteur.</summary>
    public static async Task<object> AjouterAsync(LogiBtpContext db, IServiceProvider services, int id, ReserveSaisie s, Utilisateur u, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(s.Libelle)) throw ExceptionMetier.Invalide("RESERVE_LIBELLE", "Décrivez la réserve");
        var m = await MarcheAsync(db, id, ct);
        if (m.Reception is null) throw ExceptionMetier.Invalide("RESERVE_SANS_RECEPTION", "Saisissez d'abord la date de réception du marché");
        var responsable = s.ResponsableId ?? m.Responsable ?? await ComptesBtp.IndividuAsync(db, u.Code, ct);
        await using var tx = await db.Unite().CommencerAsync(ct);
        var rre = (await db.Database.SqlQueryRaw<long>("""
            INSERT INTO reception_reserve (rre_mar_id, rre_ordre, rre_libelle, rre_echeance, rre_responsable_ind_id, rre_cree_par)
            VALUES (@id, (SELECT coalesce(max(rre_ordre), 0) + 1 FROM reception_reserve WHERE rre_mar_id = @id), @l, @e, @r, @u) RETURNING rre_id AS "Value"
            """, new NpgsqlParameter("id", id), new NpgsqlParameter("l", s.Libelle.Trim()), SqlBtp.P("e", s.Echeance, NpgsqlTypes.NpgsqlDbType.Date),
            SqlBtp.P("r", responsable, NpgsqlTypes.NpgsqlDbType.Bigint), new NpgsqlParameter("u", u.Code)).ToListAsync(ct))[0];
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE marche SET mar_reserves = TRUE, mar_reserves_levees_le = NULL WHERE mar_id = {id}", ct);
        if (responsable is not null && await services.GetRequiredService<ModulesSociete>().EstActifAsync(ModulesFacultatifs.Crm, ct))
        {
            var echeance = s.Echeance ?? DateOnly.FromDateTime(DateTime.Today).AddDays(Delai);
            var note = await services.GetRequiredService<ServiceCrm>().Enregistrer(null, new NoteSaisie(NatureNote.Tache, EtatNote.AFaire, null, null,
                Objet(m.Code, s.Libelle.Trim()), null, responsable, new DateTimeOffset(echeance.ToDateTime(new TimeOnly(12, 0)), TimeSpan.Zero), null, false, false, false,
                [new LienSaisi(TypesFiche.Marche, id.ToString(), true), new LienSaisi(TypesFiche.Chantier, m.ChaId.ToString())], null), u, ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE reception_reserve SET rre_note_id = {note.Note.Id} WHERE rre_id = {rre}", ct);
        }
        await tx.CommitAsync(ct);
        return await DuMarcheAsync(db, id, ct);
    }

    /// <summary>Objet de la tâche, à la longueur admise par le CRM.</summary>
    private static string Objet(string marche, string libelle)
    {
        var objet = $"Réserve à lever ({marche}) : {libelle}";
        return objet.Length <= ReglesNote.LongueurObjet ? objet : objet[..ReglesNote.LongueurObjet];
    }

    private static async Task<ReserveLue> ReserveAsync(DbContext db, int marche, long rre, CancellationToken ct) =>
        await db.Database.SqlQueryRaw<ReserveLue>("SELECT r.rre_etat AS etat, r.rre_note_id AS note_id, r.rre_mar_id IS NULL AS terrain FROM reception_reserve r LEFT JOIN document d ON d.ent_id = r.rre_ent_id JOIN marche m ON m.mar_id = @id AND " + Portee + " WHERE r.rre_id = @r",
            new NpgsqlParameter("id", marche), new NpgsqlParameter("r", rre)).FirstOrDefaultAsync(ct) ?? throw ExceptionMetier.Introuvable($"Réserve {rre} du marché");

    /// <summary>
    /// Réserve levée au bureau (du bureau ou du terrain) ; sa tâche est close. Plus aucune réserve ouverte : la levée est datée
    /// sur le marché. Réserve déjà levée : inchangée.
    /// </summary>
    public static async Task<object> LeverAsync(LogiBtpContext db, int id, long rre, LeveeReserveMarche s, Utilisateur u, CancellationToken ct)
    {
        var m = await MarcheAsync(db, id, ct);
        var r = await ReserveAsync(db, id, rre, ct);
        var le = s.Le ?? DateOnly.FromDateTime(DateTime.Today);
        if (le < m.Reception) throw ExceptionMetier.Invalide("RET_RESERVES", "La levée des réserves ne précède pas la réception");
        await using var tx = await db.Unite().CommencerAsync(ct);
        if (r.Etat == EtatsReserve.Ouverte)
        {
            await db.Database.ExecuteSqlRawAsync("""
                UPDATE reception_reserve SET rre_etat = @levee, rre_levee_le = @le, rre_levee_par = @u, rre_levee_commentaire = @c WHERE rre_id = @r AND rre_etat = @ouverte
                """, [new NpgsqlParameter("levee", EtatsReserve.Levee), new NpgsqlParameter("ouverte", EtatsReserve.Ouverte),
                    new NpgsqlParameter("le", new DateTimeOffset(le.ToDateTime(new TimeOnly(12, 0)), TimeSpan.Zero)), new NpgsqlParameter("u", u.Code),
                    SqlBtp.P("c", string.IsNullOrWhiteSpace(s.Commentaire) ? null : s.Commentaire.Trim()), new NpgsqlParameter("r", rre)], ct);
            await CloreTacheAsync(db, r.NoteId, u, ct);
            await DaterLeveeAsync(db, id, le, ct);
        }
        await tx.CommitAsync(ct);
        return await DuMarcheAsync(db, id, ct);
    }

    /// <summary>Réserve du bureau saisie par erreur, encore ouverte : supprimée, sa tâche close.</summary>
    public static async Task<object> SupprimerAsync(LogiBtpContext db, int id, long rre, Utilisateur u, CancellationToken ct)
    {
        var r = await ReserveAsync(db, id, rre, ct);
        if (r.Terrain || r.Etat != EtatsReserve.Ouverte) throw ExceptionMetier.Conflit("RESERVE_FIGEE", "Une réserve levée, ou signée par le client sur le terrain, ne se supprime pas");
        await using var tx = await db.Unite().CommencerAsync(ct);
        await CloreTacheAsync(db, r.NoteId, u, ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM reception_reserve WHERE rre_id = {rre}", ct);
        // Plus aucune réserve, ni levée ni ouverte : le marché redevient reçu sans réserve.
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE marche SET mar_reserves = FALSE WHERE mar_id = {id} AND NOT EXISTS (SELECT 1 FROM reception_reserve WHERE rre_mar_id = {id})", ct);
        await DaterLeveeAsync(db, id, DateOnly.FromDateTime(DateTime.Today), ct);
        await tx.CommitAsync(ct);
        return await DuMarcheAsync(db, id, ct);
    }

    private static Task CloreTacheAsync(DbContext db, long? note, Utilisateur u, CancellationToken ct) => note is not long n ? Task.CompletedTask
        : db.Database.ExecuteSqlInterpolatedAsync($"UPDATE crm_note SET not_etat = {EtatNote.Termine}, not_maj_par = {u.Code}, not_maj_le = now() WHERE not_id = {n} AND not_etat <> ALL({ReglesNote.EtatsClos})", ct);

    /// <summary>Levée datée sur le marché « avec réserves » quand plus aucune n'est ouverte ; une date déjà portée est gardée.</summary>
    private static Task DaterLeveeAsync(DbContext db, int id, DateOnly le, CancellationToken ct) =>
        db.Database.ExecuteSqlRawAsync("UPDATE marche m SET mar_reserves_levees_le = @le WHERE m.mar_id = @id AND m.mar_reserves AND m.mar_reserves_levees_le IS NULL AND NOT EXISTS (SELECT 1 FROM reception_reserve r LEFT JOIN document d ON d.ent_id = r.rre_ent_id WHERE r.rre_etat = @o AND " + Portee + ")",
            [new NpgsqlParameter("le", le), new NpgsqlParameter("id", id), new NpgsqlParameter("o", EtatsReserve.Ouverte)], ct);

    public static RouteGroupBuilder MapReservesMarche(this RouteGroupBuilder api)
    {
        var g = api.MapGroup("/structure/marches/{id:int}/reserves");
        g.MapGet("", (int id, LogiBtpContext db, CancellationToken ct) => DuMarcheAsync(db, id, ct));
        g.MapPost("", (int id, ReserveSaisie s, HttpContext http, LogiBtpContext db, CancellationToken ct) => AjouterAsync(db, http.RequestServices, id, s, Utilisateur.Depuis(http), ct));
        g.MapPost("/{rre:long}/lever", (int id, long rre, LeveeReserveMarche s, HttpContext http, LogiBtpContext db, CancellationToken ct) => LeverAsync(db, id, rre, s, Utilisateur.Depuis(http), ct));
        g.MapDelete("/{rre:long}", (int id, long rre, HttpContext http, LogiBtpContext db, CancellationToken ct) => SupprimerAsync(db, id, rre, Utilisateur.Depuis(http), ct));
        api.MapGet("/structure/chantiers/{id:int}/reserves", (int id, LogiBtpContext db, CancellationToken ct) => DuChantierAsync(db, id, ct));
        return api;
    }
}
