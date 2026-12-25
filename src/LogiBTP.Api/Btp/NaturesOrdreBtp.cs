using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>Types d'ordre d'une nature (paramétrage de l'exécution, db/1.15).</summary>
public sealed record NatureOrdre(int Id, string Code, string Libelle, List<string> Types);

/// <summary>Types d'ordre saisis pour une nature.</summary>
public sealed record NatureOrdreSaisie(int Id, List<string>? Types);

/// <summary>Ligne d'un ordre vue par l'aiguillage : nature (de la ligne, sinon de l'article) et article géré en stock ou non.</summary>
public sealed record LigneAiguillee(long LigId, long? ParentId, short Tyl, int? NatId, bool Stock);

/// <summary>
/// Aiguillage des lignes d'un ordre d'exécution vers ses ordres suivants (campagne T1223d, plan 4 lot 2, Q8 a) : lignes
/// précochées à la transformation selon la table nature → types d'ordre (<c>nature_type_ordre</c>).
/// </summary>
public static class NaturesOrdreBtp
{
    private sealed record NatureSql(int Id, string Code, string Libelle);
    private sealed record TypeSql(int NatId, string TypeOrdre);

    /// <summary>Types d'ordre proposés au paramétrage : ceux qui naissent d'un ordre d'exécution pour une partie de ses lignes.</summary>
    public static readonly IReadOnlyList<string> Types = [TypesDocument.EBe, TypesDocument.EBm, TypesDocument.EOf, TypesDocument.EPo, TypesDocument.EOst, TypesDocument.EDap, TypesDocument.EDac];

    /// <summary>
    /// Lignes à précocher pour un type d'ordre. Une ligne sans nature paramétrée (ouvrage) suit ses composantes. Nature
    /// menant à l'approvisionnement et à l'achat : article géré en stock → approvisionnement, sinon → achat. Aucune
    /// nature ne mène au type visé (livraison, colisage…) : liste vide, tout est repris.
    /// </summary>
    public static List<long> Precochees(IReadOnlyList<LigneAiguillee> lignes, ILookup<int, string> types, string cible)
    {
        var enfants = lignes.Where(l => l.ParentId is not null).ToLookup(l => l.ParentId!.Value);
        bool Convient(LigneAiguillee l)
        {
            var t = l.NatId is int n ? types[n].ToList() : [];
            if (t.Count == 0) return enfants[l.LigId].Any(Convient);
            if (!t.Contains(cible)) return false;
            if (cible == TypesDocument.EDap && t.Contains(TypesDocument.EDac)) return l.Stock;
            return cible != TypesDocument.EDac || !t.Contains(TypesDocument.EDap) || !l.Stock;
        }
        return [.. lignes.Where(l => l.Tyl == TL.Element || l.Tyl == TL.Ouvrage).Where(Convient).Select(l => l.LigId)];
    }

    private static async Task<ILookup<int, string>> TypesParNatureAsync(DbContext db, CancellationToken ct) =>
        (await db.Database.SqlQuery<TypeSql>($"SELECT nto_nat_id AS nat_id, nto_tyd_code AS type_ordre FROM nature_type_ordre ORDER BY 1, 2").ToListAsync(ct))
            .ToLookup(x => x.NatId, x => x.TypeOrdre);

    public static async Task<List<long>> LignesAsync(DbContext db, long entId, string cible, CancellationToken ct) =>
        Precochees(await db.Database.SqlQuery<LigneAiguillee>($"""
            SELECT l.lig_id, l.lig_parent_id AS parent_id, l.lig_tyl_id::smallint AS tyl, coalesce(l.lig_nat_id, e.ele_nat_id) AS nat_id, coalesce(e.ele_gestion = 'STOCK', FALSE) AS stock
            FROM document_ligne l LEFT JOIN element e ON e.ele_id = l.lig_art_id WHERE l.lig_ent_id = {entId} ORDER BY l.lig_id
            """).ToListAsync(ct), await TypesParNatureAsync(db, ct), cible);

    public static async Task<List<NatureOrdre>> LireAsync(DbContext db, CancellationToken ct)
    {
        var types = await TypesParNatureAsync(db, ct);
        return [.. (await db.Database.SqlQuery<NatureSql>($"SELECT nat_id AS id, nat_code AS code, nat_libelle AS libelle FROM nature_element WHERE nat_actif ORDER BY nat_libelle, nat_code").ToListAsync(ct))
            .Select(n => new NatureOrdre(n.Id, n.Code, n.Libelle, [.. types[n.Id]]))];
    }

    public static async Task<List<NatureOrdre>> EnregistrerAsync(DbContext db, List<NatureOrdreSaisie> saisies, Utilisateur u, CancellationToken ct)
    {
        u.ExigerAdmin();
        if (saisies.SelectMany(s => s.Types ?? []).FirstOrDefault(t => !Types.Contains(t)) is { } inconnu)
            throw ExceptionMetier.Invalide("EXE_TYPE_ORDRE", $"Type d'ordre inconnu : {inconnu}");
        await using var tx = await db.Unite().CommencerAsync(ct);
        foreach (var s in saisies)
        {
            var types = (s.Types ?? []).Distinct().ToArray();
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM nature_type_ordre WHERE nto_nat_id = {s.Id} AND nto_tyd_code <> ALL({types})", ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO nature_type_ordre (nto_nat_id, nto_tyd_code) SELECT n.nat_id, t FROM nature_element n, unnest({types}) t WHERE n.nat_id = {s.Id} ON CONFLICT DO NOTHING
                """, ct);
        }
        await tx.CommitAsync(ct);
        return await LireAsync(db, ct);
    }

    public static void MapNaturesOrdre(this RouteGroupBuilder g)
    {
        g.MapGet("/natures-ordres", (LogiBtpContext db, CancellationToken ct) => LireAsync(db, ct));
        g.MapPut("/natures-ordres", (List<NatureOrdreSaisie> l, HttpContext http, LogiBtpContext db, CancellationToken ct) => EnregistrerAsync(db, l, Utilisateur.Depuis(http), ct));
        g.MapGet("/documents/{id:long}/lignes-ordre", (long id, string cible, LogiBtpContext db, CancellationToken ct) => LignesAsync(db, id, cible, ct));
    }
}
