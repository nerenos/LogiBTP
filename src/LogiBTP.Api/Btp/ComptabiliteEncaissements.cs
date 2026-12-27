using LogiBTP.Comptabilite;
using LogiBTP.Comptabilite.Web;
using LogiBTP.Domaine;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Écritures nées des encaissements (B1227A, M3 et M7 ; règle <see cref="ReglesEncaissement"/>, type comptable ENCAISSEMENT,
/// `db/1.26`) : une par règlement et par pièce de vente pointée, à la date du règlement.
/// <list type="bullet">
/// <item>Reçu d'acompte (avance de trésorerie) : client, avances et acomptes reçus en HT, TVA collectée.</item>
/// <item>Autre pièce : part réglée de sa TVA en attente d'encaissement ; rien si la TVA est sur les débits.</item>
/// </list>
/// Seuls les règlements pointés comptent, depuis la date « encaissements_depuis » des paramètres ; une caution n'est pas un
/// encaissement. Déjà exportée : présente dans un lot non annulé ; règlement supprimé ou dépointé depuis : écriture vide,
/// signalée parmi les pièces modifiées. L'imputation d'un avoir compense la TVA des deux pièces.
/// </summary>
public sealed partial class SpecialisationComptabiliteBtp
{
    /// <summary>Type comptable des acomptes encaissés et de la TVA à l'encaissement.</summary>
    public const string TypeEncaissement = "ENCAISSEMENT";

    private sealed record PartSql(long Reglement, long Ent, DateOnly Date, string? Reference, string Mode, decimal Montant, decimal Avant, decimal Total,
        bool Recu, bool TvaManquante, string? Compte, string? Collectif, string? Tiers);

    private sealed record DisparuSql(long Reglement, long Ent, string? Numero, DateTimeOffset Le, string? Tiers);

    private static async Task<List<PieceExportee>> EncaissementsAsync(ComptabiliteDbContext db, FiltrePieces f, CancellationToken ct)
    {
        if (!await db.Database.SqlQuery<bool>($"SELECT to_regclass('pointage') IS NOT NULL AS \"Value\"").FirstAsync(ct)) return [];
        var depuis = await db.Database.SqlQuery<DateOnly?>($"SELECT (pcp_valeur #>> '{{}}')::date AS \"Value\" FROM parametre_comptabilite WHERE pcp_cle = 'encaissements_depuis'")
            .FirstOrDefaultAsync(ct);
        var type = await db.TypesComptables.AsNoTracking().FirstOrDefaultAsync(t => t.TcoCode == TypeEncaissement, ct);
        if (depuis is null || type is null) return [];
        var exportes = f.Etat == "T";
        // Cumuls par pièce sur tous ses règlements, dans l'ordre des dates, avant de filtrer la période.
        var parts = await db.Database.SqlQuery<PartSql>($"""
            WITH part AS (
                SELECT r.reg_id, e.ech_ent_id AS ent, r.reg_date, r.reg_reference, r.reg_mode, sum(p.poi_montant) * f_signe_reglement(e.ech_ent_id) AS montant
                FROM pointage p JOIN reglement r ON r.reg_id = p.poi_reg_id JOIN document_echeance e ON e.ech_id = p.poi_echeance_id
                GROUP BY r.reg_id, e.ech_ent_id
            ), cumul AS (
                SELECT x.*, sum(x.montant) OVER (PARTITION BY x.ent ORDER BY x.reg_date, x.reg_id) - x.montant AS avant FROM part x
            )
            SELECT c.reg_id AS reglement, c.ent, c.reg_date AS date, c.reg_reference AS reference, c.reg_mode AS mode, c.montant, c.avant,
                   (SELECT sum(ech_montant) FROM document_echeance WHERE ech_ent_id = c.ent) AS total, t.tyd_code = {TypesDocument.VRecuAcompte} AS recu,
                   t.tyd_code = {TypesDocument.VRecuAcompte} AND d.ent_total_ttc = d.ent_total_ht AND EXISTS (
                       SELECT 1 FROM marche_document m JOIN document_ligne l ON l.lig_ent_id = m.mdo_ent_id JOIN taux_tva v ON v.ttv_id = l.lig_tva_id
                       LEFT JOIN categorie_tva k ON k.ctv_code = v.ttv_ctv_code
                       WHERE m.mdo_mar_id = d.ent_marche_id AND l.lig_tyl_id IN (2, 3) AND v.ttv_taux > 0 AND coalesce(k.ctv_comportement, 'N') = 'N') AS tva_manquante,
                   p.per_cli_compte AS compte, coalesce(p.per_cli_collectif, o.col_cpt_code) AS collectif, p.per_raison_sociale AS tiers
            FROM cumul c
            JOIN document d ON d.ent_id = c.ent
            JOIN type_document t ON t.tyd_id = d.ent_tyd_id
            LEFT JOIN personne p ON p.per_id = d.ent_tiers_id
            LEFT JOIN niveau_personne n ON n.niv_code = p.per_niv_code
            LEFT JOIN collectif_tiers o ON o.col_code = CASE WHEN coalesce(n.niv_morale, TRUE) THEN 'CLIENT_PRO' ELSE 'CLIENT_PRIVE' END
            WHERE t.tyd_famille = 'V' AND d.ent_is_reference AND c.montant <> 0 AND c.reg_date >= {depuis}
              AND ({f.Du}::date IS NULL OR c.reg_date >= {f.Du}) AND ({f.Au}::date IS NULL OR c.reg_date <= {f.Au})
              AND {exportes} = EXISTS (SELECT 1 FROM comptabilite_export_piece x JOIN comptabilite_export l ON l.cex_id = x.cep_cex_id AND l.cex_annule_le IS NULL
                                       WHERE x.cep_genre = {GenreExport.Encaissement} AND x.cep_piece_id = c.ent AND x.cep_detail = c.reg_id)
            ORDER BY c.reg_date, c.reg_id, c.ent
            """).ToListAsync(ct);
        var ids = parts.Select(p => p.Ent).Distinct().ToArray();
        var recus = parts.Where(p => p.Recu).Select(p => p.Ent).Distinct().ToArray();
        var types = await db.TypesComptables.AsNoTracking().Select(t => t.TcoCode).ToListAsync(ct);
        var pieces = ids.Length == recus.Length ? []
            : (await DocumentsAsync(db, new FiltrePieces(null, null, types, f.Etat, [.. ids]), ["A", "T"], ct)).ToDictionary(p => p.Piece.Id);
        var taux = recus.Length == 0 ? [] : await db.Database.SqlQuery<TvaSql>($"""
            SELECT x.tva_ent_id AS ent, x.tva_code AS code, x.tva_taux AS taux, x.tva_categorie::text AS comportement, x.tva_base_ht AS base,
                   x.tva_montant_net AS montant, NULL AS exigibilite, v.ttv_cpt_collectee AS collectee, NULL AS encaissement, NULL AS deductible, NULL AS autoliquidee
            FROM document_tva x LEFT JOIN taux_tva v ON v.ttv_id = x.tva_ttv_id OR (x.tva_ttv_id IS NULL AND v.ttv_code = x.tva_code)
            WHERE x.tva_ent_id = ANY({recus}) ORDER BY x.tva_ent_id, x.tva_taux DESC, x.tva_code
            """).ToListAsync(ct);
        var numeros = recus.Length == 0 ? [] : await db.Database.SqlQuery<NumeroSql>($"SELECT ent_id AS id, ent_numero AS numero FROM document WHERE ent_id = ANY({recus})")
            .ToDictionaryAsync(x => x.Id, x => x.Numero, ct);
        var compteAcompte = type.TcoCptAcompte
            ?? await db.TypesComptables.AsNoTracking().Where(t => t.TcoCode == type.TcoParent).Select(t => t.TcoCptAcompte).FirstOrDefaultAsync(ct);

        var res = new List<PieceExportee>();
        foreach (var p in parts)
        {
            var part = new PartReglee(p.Avant, p.Montant, p.Total);
            List<LigneOd> od;
            string? numero;
            // Comptes de TVA de la pièce réglée : la TVA de la période compte aussi ces écritures.
            IReadOnlyList<TvaPiece> tva;
            string? analytique = null;
            if (p.Recu)
            {
                numero = numeros.GetValueOrDefault(p.Ent);
                var ts = taux.Where(t => t.Ent == p.Ent).ToList();
                tva = [.. ts.Select(t => new TvaPiece(t.Code, t.Taux, t.Base, t.Montant, t.Comportement, "E", t.Collectee, null, null, null))];
                od = ReglesEncaissement.AcompteEncaisse($"{p.Tiers} – acompte {numero}", new ComptesAcompte(p.Collectif, p.Compte, compteAcompte),
                    [.. ts.Select(t => new TauxAcompte(t.Code, t.Base, t.Montant, t.Collectee))], part, p.TvaManquante);
            }
            else
            {
                if (pieces.GetValueOrDefault(p.Ent) is not { } x) continue;
                (numero, tva, analytique) = (x.Piece.Numero, x.Piece.Tva, x.Piece.Analytique);
                od = ReglesEncaissement.TvaEncaissee(x.Piece, part);
            }
            if (od.Count == 0 && !exportes) continue;
            res.Add(new PieceExportee(Od(type, p.Ent, p.Date, numero ?? $"#{p.Ent}", p.Reference, p.Tiers ?? "", od, tva, analytique), TypeEncaissement, type.TcoLibelle,
                p.Tiers, p.Montant, f.Etat, GenreExport.Encaissement, p.Reglement));
        }
        if (exportes)
        {
            var disparus = await db.Database.SqlQuery<DisparuSql>($"""
                SELECT x.cep_detail AS reglement, x.cep_piece_id AS ent, max(x.cep_numero) AS numero, max(l.cex_le) AS le, max(p.per_raison_sociale) AS tiers
                FROM comptabilite_export_piece x JOIN comptabilite_export l ON l.cex_id = x.cep_cex_id AND l.cex_annule_le IS NULL
                LEFT JOIN document d ON d.ent_id = x.cep_piece_id LEFT JOIN personne p ON p.per_id = d.ent_tiers_id
                WHERE x.cep_genre = {GenreExport.Encaissement} AND NOT EXISTS (
                    SELECT 1 FROM pointage o JOIN document_echeance e ON e.ech_id = o.poi_echeance_id WHERE o.poi_reg_id = x.cep_detail AND e.ech_ent_id = x.cep_piece_id)
                GROUP BY x.cep_piece_id, x.cep_detail ORDER BY 1, 2
                """).ToListAsync(ct);
            res.AddRange(disparus.Select(d => new PieceExportee(Od(type, d.Ent, DateOnly.FromDateTime(d.Le.LocalDateTime), d.Numero ?? $"#{d.Ent}", null, d.Tiers ?? "", [], [], null),
                TypeEncaissement, "Règlement supprimé ou dépointé depuis l'export", d.Tiers, 0, f.Etat, GenreExport.Encaissement, d.Reglement)));
        }
        return res;
    }

    private sealed record NumeroSql(long Id, string? Numero);

    private static PieceComptable Od(TypeComptableEntite type, long piece, DateOnly date, string numero, string? reference, string libelle, List<LigneOd> od,
        IReadOnlyList<TvaPiece> tva, string? analytique) =>
        new(piece, type.TcoJournal ?? TypeEncaissement, date, numero, reference, libelle, "VENTE", 1, null, null, [], [], [], tva, [], 0, null, null, null, null, analytique, od);
}
