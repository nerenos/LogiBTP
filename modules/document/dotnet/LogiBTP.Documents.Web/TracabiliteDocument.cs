using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Documents.Web;

/// <summary>Origine d'un document importé, enregistrée après sa création (fichier source conservé par l'application).</summary>
public sealed class OrigineDocumentDto
{
    public string Format { get; set; } = "";
    public long? FichierId { get; set; }
    public string? NomFichier { get; set; }
    public string? Reference { get; set; }
    public JsonDocument? Rapport { get; set; }
}

/// <summary>Document lié (source ou cible d'une transformation ou d'une copie).</summary>
public sealed record DocumentLie(long EntId, string? Numero, string? Indice, string TypeCode, string TypeLibelle, string? Objet, string? Statut, string Lien, DateOnly Date,
    string? StatutCode = null, decimal? TotalHt = null);

/// <summary>Traçabilité d'un document : origine (import), documents dont il est issu et qui en sont issus, historique.</summary>
public sealed record Tracabilite(object? Origine, List<DocumentLie> Sources, List<DocumentLie> Cibles, List<VersionHistorique> Historique)
{
    /// <summary>Indices du groupe, du premier au dernier (vide : un seul indice).</summary>
    public List<IndiceDocument> Indices { get; init; } = [];
    /// <summary>Code du statut de la pièce lue (une pièce annulée est « remplacée par » sa copie).</summary>
    public string? StatutCode { get; init; }
}

/// <summary>
/// Indice d'un document (B1226B-M9) : motif de sa création (dévalidation de l'indice précédent) et lignes changées depuis
/// l'indice précédent (au plus <see cref="ComparaisonIndices.Maximum"/>, <paramref name="AutresChangements"/> au-delà).
/// </summary>
public sealed record IndiceDocument(long EntId, string? Indice, string? Statut, DateOnly Date, bool Reference, bool Courant, decimal? TotalHt, string? Motif,
    List<LigneChangee> Lignes, int AutresChangements);

/// <summary>Version enregistrée d'un document : action, auteur, motif, total HT et nombre de lignes de l'instantané.</summary>
public sealed record VersionHistorique(long HisId, int HisVersion, string HisAction, DateTimeOffset HisDate, string HisUtilisateur, string? HisMotif,
    decimal? TotalHt, int NombreLignes);

/// <summary>
/// Traçabilité des documents : origine d'un import (format, fichier source réutilisable, rapport), liens de
/// transformation et de copie dans les deux sens, historique des versions.
/// </summary>
public class TracabiliteService<TDoc, TLigne, TComplet>(DocumentDbContext<TDoc, TLigne> db, DocumentService<TDoc, TLigne, TComplet> documents,
    PersistanceDocument<TDoc, TLigne, TComplet> persistance, SpecialisationDocument<TDoc, TLigne, TComplet> specialisation)
    where TDoc : Document, new()
    where TLigne : DocumentLigne, new()
    where TComplet : DocumentComplet<TDoc, TLigne>, new()
{
    public async Task<Tracabilite> Lire(long id, CancellationToken ct)
    {
        if (!await db.Documents.AnyAsync(d => d.EntId == id, ct)) throw ExceptionMetier.Introuvable($"Document {id}");
        var origine = await db.Origines.AsNoTracking().Where(o => o.DorEntId == id)
            .Select(o => new { o.DorType, o.DorFormat, o.DorFichierId, o.DorNomFichier, o.DorReference, o.DorRapport, o.DorDate, o.DorUtilisateur })
            .FirstOrDefaultAsync(ct);
        var liens = await db.DocumentsLien.AsNoTracking().Where(l => l.LieSourceEntId == id || l.LieCibleEntId == id).ToListAsync(ct);
        var ids = liens.Select(l => l.LieSourceEntId == id ? l.LieCibleEntId : l.LieSourceEntId).Distinct().ToList();
        var docs = await (from d in db.Documents.AsNoTracking()
                          join t in db.TypesDocument.AsNoTracking() on d.EntTydId equals t.TydId
                          join s in db.StatutsDocument.AsNoTracking() on d.EntStdId equals s.StdId
                          where ids.Contains(d.EntId)
                          select new { d.EntId, d.EntNumero, d.EntIndice, t.TydCode, t.TydLibelle, d.EntObjet, s.StdLibelle, s.StdCode, d.EntDate, d.EntTotalHt }).ToListAsync(ct);
        DocumentLie? Lie(long autre, string lien)
        {
            var d = docs.FirstOrDefault(x => x.EntId == autre);
            return d is null ? null : new DocumentLie(d.EntId, d.EntNumero, d.EntIndice, d.TydCode, d.TydLibelle, d.EntObjet, d.StdLibelle, lien, d.EntDate, d.StdCode, d.EntTotalHt);
        }
        var sources = liens.Where(l => l.LieCibleEntId == id).Select(l => Lie(l.LieSourceEntId, l.LieType)).OfType<DocumentLie>().ToList();
        var cibles = liens.Where(l => l.LieSourceEntId == id).Select(l => Lie(l.LieCibleEntId, l.LieType)).OfType<DocumentLie>().ToList();
        var statut = await (from d in db.Documents.AsNoTracking() join s in db.StatutsDocument.AsNoTracking() on d.EntStdId equals s.StdId
                            where d.EntId == id select s.StdCode).FirstOrDefaultAsync(ct);
        return new Tracabilite(origine, sources, cibles, await Versions(id, ct)) { Indices = await Indices(id, ct), StatutCode = statut };
    }

    /// <summary>Indices du groupe de la pièce, avec le motif de chacun et ses écarts avec le précédent.</summary>
    private async Task<List<IndiceDocument>> Indices(long id, CancellationToken ct)
    {
        var groupe = await db.Documents.AsNoTracking().Where(d => d.EntId == id).Select(d => d.EntGroupeId).FirstOrDefaultAsync(ct);
        if (groupe is null) return [];
        var pieces = await (from d in db.Documents.AsNoTracking()
                            join s in db.StatutsDocument.AsNoTracking() on d.EntStdId equals s.StdId
                            where d.EntGroupeId == groupe
                            orderby d.EntId
                            select new { d.EntId, d.EntIndice, s.StdCode, s.StdLibelle, d.EntDate, d.EntIsReference, d.EntTotalHt }).ToListAsync(ct);
        if (pieces.Count < 2) return [];
        var ids = pieces.Select(p => p.EntId).ToList();
        var lignes = (await db.Lignes.AsNoTracking().Where(l => ids.Contains(l.LigEntId)).OrderBy(l => l.LigOrdre)
                .Select(l => new { l.LigEntId, l.LigTylId, Ligne = new LigneComparee(l.LigNumerotation, l.LigCode, l.LigLibelleBrut, l.LigQteVendue ?? l.LigQte, l.LigPvRemise ?? l.LigPv, l.LigMontantHt) })
                .ToListAsync(ct))
            .Where(l => l.LigTylId is TL.Ouvrage or TL.Element)
            .ToLookup(l => l.LigEntId, l => l.Ligne);
        // Motif : celui de la dévalidation de l'indice précédent (dernière ligne de son historique).
        var actions = new[] { "DEVALIDATION", "FORCAGE" };
        var motifs = (await db.Historiques.AsNoTracking().Where(h => ids.Contains(h.HisEntId) && actions.Contains(h.HisAction))
                .OrderBy(h => h.HisId).Select(h => new { h.HisEntId, h.HisMotif }).ToListAsync(ct))
            .GroupBy(h => h.HisEntId).ToDictionary(g => g.Key, g => g.Last().HisMotif);
        return [.. pieces.Select((p, i) =>
        {
            var avant = i == 0 ? null : pieces[i - 1];
            var ecarts = avant is null ? [] : ComparaisonIndices.Comparer(lignes[avant.EntId].ToList(), lignes[p.EntId].ToList());
            return new IndiceDocument(p.EntId, p.EntIndice, p.StdLibelle, p.EntDate, p.EntIsReference, p.EntId == id, p.EntTotalHt,
                avant is not null && avant.StdCode == StatutsDocument.Remplace ? motifs.GetValueOrDefault(avant.EntId) : null,
                [.. ecarts.Take(ComparaisonIndices.Maximum)], Math.Max(0, ecarts.Count - ComparaisonIndices.Maximum));
        })];
    }

    /// <summary>
    /// Versions enregistrées d'un document (instantanés de l'état avant chaque action), de la plus récente à la plus
    /// ancienne : motif, total HT et nombre de lignes de l'instantané (écran de restauration d'une version).
    /// </summary>
    public async Task<List<VersionHistorique>> Versions(long id, CancellationToken ct) =>
        await db.Database.SqlQuery<VersionHistorique>($"""
            SELECT his_id AS his_id, his_version AS his_version, his_action AS his_action, his_date AS his_date,
                   his_utilisateur AS his_utilisateur, his_motif AS his_motif,
                   CASE WHEN jsonb_typeof(his_instantane -> 'document' -> 'ent_total_ht') = 'number'
                        THEN (his_instantane -> 'document' ->> 'ent_total_ht')::numeric END AS total_ht,
                   CASE WHEN jsonb_typeof(his_instantane -> 'lignes') = 'array' THEN jsonb_array_length(his_instantane -> 'lignes') ELSE 0 END AS nombre_lignes
            FROM document_historique WHERE his_ent_id = {id} ORDER BY his_id DESC
            """).ToListAsync(ct);

    /// <summary>
    /// Ce qu'une entrée de l'historique a changé : son instantané (état avant l'action) comparé à la version suivante, celle
    /// de la prochaine entrée à instantané complet, sinon la pièce actuelle. L'entrée doit être celle de la pièce demandée
    /// (le masquage des montants se décide sur la pièce de l'adresse).
    /// </summary>
    public async Task<DetailVersion> Changements(long id, long hisId, Utilisateur u, CancellationToken ct)
    {
        var doc = await db.Documents.AsNoTracking().FirstOrDefaultAsync(d => d.EntId == id, ct) ?? throw ExceptionMetier.Introuvable($"Document {id}");
        await documents.VerifierDroit(u, doc.EntTydId, ActionsDroits.Consulter, ct);
        var entree = await db.Historiques.AsNoTracking().FirstOrDefaultAsync(h => h.HisId == hisId && h.HisEntId == id, ct)
            ?? throw ExceptionMetier.Introuvable($"Version {hisId}");
        var avant = entree.HisInstantane.RootElement;
        if (!ComparaisonVersions.EstComplet(avant)) return DetailVersion.Indisponible();
        JsonDocument? apres = null;
        await foreach (var h in db.Historiques.AsNoTracking().Where(h => h.HisEntId == id && h.HisId > hisId).OrderBy(h => h.HisId)
                           .AsAsyncEnumerable().WithCancellation(ct))
        {
            if (!ComparaisonVersions.EstComplet(h.HisInstantane.RootElement)) continue;
            apres = h.HisInstantane;
            break;
        }
        apres ??= PersistanceDocument<TDoc, TLigne, TComplet>.Instantane(await persistance.Charger(id, ct));
        var detail = ComparaisonVersions.Comparer(avant, apres.RootElement, specialisation.ChampsHistorique);
        await NommerAsync(detail.Avant, ct);
        await NommerAsync(detail.Apres, ct);
        return detail;
    }

    /// <summary>Identifiants des champs d'entête remplacés par leur libellé (statut, TVA ; les autres par la spécialisation).</summary>
    private async Task NommerAsync(Dictionary<string, JsonNode?> valeurs, CancellationToken ct)
    {
        foreach (var champ in valeurs.Keys.Where(c => c.EndsWith("_id", StringComparison.Ordinal)).ToList())
        {
            if (valeurs[champ] is not JsonValue v || !long.TryParse(v.ToString(), out var x)) continue;
            var nom = champ switch
            {
                "ent_std_id" => await db.StatutsDocument.AsNoTracking().Where(s => s.StdId == x).Select(s => s.StdLibelle).FirstOrDefaultAsync(ct),
                "ent_tva_id" => await db.TauxTva.AsNoTracking().Where(t => t.TtvId == x).Select(t => t.TtvLibelle).FirstOrDefaultAsync(ct),
                _ => await specialisation.NomChampHistoriqueAsync(db, champ, x, ct),
            };
            if (nom is not null) valeurs[champ] = JsonValue.Create(nom);
        }
    }

    /// <summary>Origine d'un document créé par un import (une seule par document, remplacée si elle existe).</summary>
    public async Task EnregistrerOrigine(long id, OrigineDocumentDto o, Utilisateur u, CancellationToken ct)
    {
        var doc = await db.Documents.AsNoTracking().FirstOrDefaultAsync(d => d.EntId == id, ct) ?? throw ExceptionMetier.Introuvable($"Document {id}");
        await documents.VerifierDroit(u, doc.EntTydId, ActionsDroits.Creer, ct);
        if (string.IsNullOrWhiteSpace(o.Format)) throw ExceptionMetier.Invalide("FORMAT", "Format d'import obligatoire");
        var e = await db.Origines.FirstOrDefaultAsync(x => x.DorEntId == id, ct);
        if (e is null) db.Origines.Add(e = new DocumentOrigine { DorEntId = id });
        e.DorType = "IMPORT";
        e.DorFormat = o.Format;
        e.DorFichierId = o.FichierId;
        e.DorNomFichier = o.NomFichier;
        e.DorReference = o.Reference;
        e.DorRapport = o.Rapport;
        e.DorDate = DateTimeOffset.UtcNow;
        e.DorUtilisateur = u.Code;
        await db.SaveChangesAsync(ct);
    }
}
