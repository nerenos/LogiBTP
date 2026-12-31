using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Calcul;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using LogiBTP.Socle.Donnees;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Poste de pied d'un marché (db/173) : portée G (pied global des factures, après TVA) ou C (modèle de pied des
/// commandes) ; type PAIEMENT_DIRECT (valeur saisie sur chaque facture, sous-traitant), PRORATA, REMISE, AUTRE.
/// </summary>
public sealed record PosteMarche(int? Id, string Portee, string Type, string Libelle, string Niveau, string Mode, decimal Valeur, short Sens,
    long? PerId, short Ordre, bool Actif);

/// <summary>
/// Postes de pied du marché (CONCEPTION-MARCHES-REGLEMENTS.md, Q5 à Q9, 11.3, 11.4) : lecture, enregistrement et
/// application aux pièces. Pied global des factures du marché : retenue de garantie (mar_retenue_pct, % du cumul TTC,
/// échéance RETENUE de l'échéancier) puis postes de portée G ; commandes : postes de portée C (modèle de pied). Lignes
/// système repérées par lig_proprietes.poste_marche ('R' ou l'identifiant du poste), synchronisées à la création depuis le
/// marché, à la création d'un brouillon (transformation, copie), à son enregistrement et à la validation ; un paiement direct garde la valeur saisie sur la facture.
/// </summary>
public static class PostesMarche
{
    public const string Marqueur = "poste_marche";
    public const string CleRetenue = "R";
    private static readonly HashSet<string> Types = [.. TypesPosteMarche.Tous];

    private const string SqlPostes = """
        SELECT coalesce(json_agg(json_build_object('id', mpo_id, 'portee', mpo_portee, 'type', mpo_type, 'libelle', mpo_libelle,
          'niveau', mpo_niveau, 'mode', mpo_mode, 'valeur', mpo_valeur, 'sens', mpo_sens, 'per_id', mpo_per_id, 'ordre', mpo_ordre,
          'actif', mpo_actif) ORDER BY mpo_ordre, mpo_id), '[]') AS "Value"
        FROM marche_poste WHERE mpo_mar_id = @id
        """;

    public static async Task<List<PosteMarche>> Lire(DbContext db, int marche, CancellationToken ct)
    {
        var json = await db.Database.SqlQueryRaw<string>(SqlPostes, new NpgsqlParameter("id", marche)).FirstAsync(ct);
        return JsonSerializer.Deserialize<List<PosteMarche>>(json, JsonCalcul.Options) ?? [];
    }

    /// <summary>Postes du marché remplacés (mêmes identifiants mis à jour : les lignes des pièces restent reliées).</summary>
    public static async Task<List<PosteMarche>> Enregistrer(DbContext db, int marche, List<PosteMarche> postes, CancellationToken ct)
    {
        var erreurs = new List<string>();
        foreach (var p in postes)
        {
            if (string.IsNullOrWhiteSpace(p.Libelle)) erreurs.Add("Libellé du poste obligatoire");
            if (!Types.Contains(p.Type)) erreurs.Add($"Type de poste {p.Type} inconnu");
            if (p.Portee is not ("G" or "C")) erreurs.Add("Portée G (factures) ou C (commandes)");
            if (p.Portee == "G" && p.Niveau != "TTC") erreurs.Add($"{p.Libelle} : le pied global des factures ne reçoit que des postes après TVA (TTC)");
            if (p.Niveau is not ("HT" or "TTC") || p.Mode is not ("P" or "M") || p.Sens is not (1 or -1)) erreurs.Add($"{p.Libelle} : niveau, mode ou sens invalide");
            if (p.Valeur < 0 || (p.Mode == "P" && p.Valeur > 100)) erreurs.Add($"{p.Libelle} : valeur positive (100 % au plus)");
        }
        if (erreurs.Count > 0) throw ExceptionMetier.Invalide("POSTES_MARCHE", string.Join(" ; ", erreurs.Distinct()));

        await using var tx = await db.Unite().CommencerAsync(ct);
        var gardes = postes.Where(p => p.Id is not null).Select(p => p.Id!.Value).ToArray();
        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM marche_poste WHERE mpo_mar_id = {marche} AND NOT (mpo_id = ANY({gardes}))", ct);
        short ordre = 0;
        foreach (var p in postes)
        {
            ordre++;
            if (p.Id is int id)
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    UPDATE marche_poste SET mpo_portee = {p.Portee}, mpo_type = {p.Type}, mpo_libelle = {p.Libelle}, mpo_niveau = {p.Niveau},
                      mpo_mode = {p.Mode}, mpo_valeur = {p.Valeur}, mpo_sens = {p.Sens}, mpo_per_id = {p.PerId}, mpo_ordre = {ordre}, mpo_actif = {p.Actif}
                    WHERE mpo_id = {id} AND mpo_mar_id = {marche}
                    """, ct);
            }
            else
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO marche_poste (mpo_mar_id, mpo_portee, mpo_type, mpo_libelle, mpo_niveau, mpo_mode, mpo_valeur, mpo_sens, mpo_per_id, mpo_ordre, mpo_actif)
                    VALUES ({marche}, {p.Portee}, {p.Type}, {p.Libelle}, {p.Niveau}, {p.Mode}, {p.Valeur}, {p.Sens}, {p.PerId}, {ordre}, {p.Actif})
                    """, ct);
            }
        }
        await tx.CommitAsync(ct);
        return await Lire(db, marche, ct);
    }

    /// <summary>
    /// Portée des postes pour un type de pièce : G pour les factures de la règle POSTES_MARCHE, C pour une commande client
    /// (hors commande intermédiaire) ; null sinon.
    /// </summary>
    public static async Task<string?> Portee(DbContext db, TypeDocument type, DocumentBtp doc, CancellationToken ct)
    {
        if (doc.EntMarcheId is null || doc.EntNatureAvoir is not null) return null;
        if (type.TydCode == TypesDocument.VCommande) return doc.EntIntermediaire ? null : "C";
        // Factures qui reçoivent les postes du marché : règle POSTES_MARCHE (factures d'avancement et simples ; I2).
        var regle = await db.Database.SqlQuery<string>($"SELECT coalesce(f_regle_document('POSTES_MARCHE', {type.TydId})::text, 'false') AS \"Value\"").FirstAsync(ct);
        return regle == "true" ? "G" : null;
    }

    /// <summary>Postes de la portée appliqués au document du marché (lignes système ajoutées, mises à jour ou retirées).</summary>
    public static async Task<bool> Appliquer(DbContext db, DocumentCompletBtp d, string portee, CancellationToken ct)
    {
        var marche = d.Document.EntMarcheId!.Value;
        var postes = (await Lire(db, marche, ct)).Where(p => p.Actif && p.Portee == portee).ToList();
        decimal? retenue = portee == "G"
            ? (await db.Database.SqlQuery<decimal?>($"SELECT mar_retenue_pct AS \"Value\" FROM marche WHERE mar_id = {marche}").ToListAsync(ct)).FirstOrDefault()
            : null;
        // Paiements directs acceptés sur cette facture (module Sous-traitance, § 5.5) : ils fixent le poste du sous-traitant.
        var directs = portee == "G" && d.Document.EntId > 0
            ? (await db.Database.SqlQuery<PaiementDirectFacture>($"""
                SELECT s.ent_tiers_id AS tiers, sum(p.spd_montant_accepte) AS montant
                FROM stt_paiement_direct p JOIN document s ON s.ent_id = p.spd_facture_id
                WHERE p.spd_facture_client_id = {d.Document.EntId} AND p.spd_etat IN ('ACCEPTEE', 'PARTIELLE', 'TRANSMISE', 'PAYEE') AND s.ent_tiers_id IS NOT NULL
                GROUP BY s.ent_tiers_id
                """).ToListAsync(ct)).ToDictionary(x => x.Tiers, x => x.Montant)
            : null;
        return Appliquer(d, postes, retenue, directs);
    }

    private sealed record PaiementDirectFacture(long Tiers, decimal Montant);

    /// <summary>Synchronisation des lignes système (règle pure, testable) ; vrai si le document a changé.</summary>
    /// <param name="paiementsDirects">Montants acceptés par sous-traitant : remplacent la valeur saisie du poste PAIEMENT_DIRECT.</param>
    public static bool Appliquer(DocumentCompletBtp d, IReadOnlyList<PosteMarche> postes, decimal? retenuePct, IReadOnlyDictionary<long, decimal>? paiementsDirects = null)
    {
        var voulus = new List<(string Cle, PosteMarche Poste, bool Retenue)>();
        if (retenuePct is > 0)
        {
            voulus.Add((CleRetenue, new PosteMarche(null, "G", "AUTRE", LibelleRetenue(retenuePct.Value), "TTC", "P", retenuePct.Value, -1, null, 0, true), true));
        }
        voulus.AddRange(postes.Select(p => (p.Id!.Value.ToString(System.Globalization.CultureInfo.InvariantCulture), p, false)));

        var change = false;
        // Retenue déjà posée sans marqueur (pied de la commande repris à la transformation) : elle devient la ligne « R » du
        // marché au lieu d'une seconde retenue (B1226A-B4 : 187,05 + 177,70 sur la même facture, la ligne supprimée revenait).
        if (retenuePct is > 0 && d.Lignes.All(l => Cle(l) != CleRetenue))
        {
            var copiees = d.Lignes.Where(l => l.LigParentId is null && TL.EstPied(l) && l.LigPiedRetenue && Cle(l) is null).OrderBy(l => l.LigOrdre).ToList();
            if (copiees.Count > 0)
            {
                Marquer(copiees[0], CleRetenue);
                foreach (var l in copiees.Skip(1)) d.Lignes.Remove(l);
                change = true;
            }
        }
        // Lignes des postes seulement (« R » ou identifiant) : les déductions d'acompte (« A… ») sont gérées par Acomptes.
        var systeme = d.Lignes.Where(l => l.LigParentId is null && Cle(l) is string c && (c == CleRetenue || c.All(char.IsDigit))).ToList();
        foreach (var l in systeme.Where(l => voulus.All(v => v.Cle != Cle(l))))
        {
            d.Lignes.Remove(l);
            change = true;
        }
        var prochainId = Math.Min(0, d.Lignes.Count == 0 ? 0 : d.Lignes.Min(l => l.LigId)) - 1;
        // Poste après TVA : sans ligne de ventilation, le moteur le calculerait avant la TVA (retenue sur le HT).
        if (voulus.Any(v => v.Poste.Niveau == "TTC") && PoserTva(d, prochainId))
        {
            prochainId--;
            change = true;
        }
        foreach (var (cle, p, estRetenue) in voulus)
        {
            var l = systeme.FirstOrDefault(x => Cle(x) == cle && d.Lignes.Contains(x));
            if (l is null)
            {
                l = new DocumentLigneBtp { LigId = prochainId--, LigEntId = d.Document.EntId, LigParentId = null, LigTypePrix = "V" };
                l.LigProprietes = JsonSerializer.SerializeToDocument(new Dictionary<string, string> { [Marqueur] = cle });
                Placer(d, l, p.Niveau == "HT");
                change = true;
            }
            var tyl = p.Niveau == "HT" ? TL.PiedHt : TL.PiedTtc;
            var valeur = p.Type == "PAIEMENT_DIRECT" && p.PerId is long st && paiementsDirects?.TryGetValue(st, out var accepte) == true ? accepte
                : p.Type == "PAIEMENT_DIRECT" && l.LigPiedValeur is decimal saisie && l.LigId > 0 ? saisie : p.Valeur;
            // Retenue déjà posée en montant avant la déduction HT d'un acompte : tenue par RetenueAvantAcompte.
            if (estRetenue && l.LigPiedMode == "M" && d.Lignes.Any(AcompteHt)) continue;
            var avant = (l.LigTylId, l.LigLibelleHtml, l.LigPiedMode, l.LigPiedBase, l.LigPiedSens, l.LigPiedValeur, l.LigPiedRetenue);
            l.LigTylId = tyl;
            l.LigLibelleHtml = p.Libelle;
            l.LigPiedMode = p.Mode;
            // % du cumul : TTC net (après remises et TVA) pour la retenue, premier poste du pied global ; TOTAL_TTC serait le TTC
            // du corps avant remises.
            l.LigPiedBase = p.Mode == "P" ? "CUMUL" : null;
            l.LigPiedSens = p.Sens;
            l.LigPiedValeur = valeur;
            l.LigPiedRetenue = estRetenue;
            change |= avant != (l.LigTylId, l.LigLibelleHtml, l.LigPiedMode, l.LigPiedBase, l.LigPiedSens, l.LigPiedValeur, l.LigPiedRetenue);
        }
        return change;
    }

    /// <summary>
    /// Base de la retenue de garantie d'une facture qui déduit un acompte en HT (B1226B, Q1) : le TTC des travaux avant cette
    /// déduction, et non le TTC net d'acompte (l'acompte échappait à la retenue : 559,15 au lieu de 698,94). La base du moteur
    /// étant le cumul du pied, la retenue est alors posée en montant ; sans déduction HT, elle revient au pourcentage.
    /// À appeler une fois les déductions posées ; vrai si la ligne a changé.
    /// </summary>
    public static async Task<bool> RetenueAvantAcompteAsync(DbContext db, DocumentCompletBtp d, Func<DocumentCompletBtp, ResultatCalcul> calculer, CancellationToken ct)
    {
        if (d.Document.EntMarcheId is not int marche || d.Lignes.All(l => Cle(l) != CleRetenue)) return false;
        var pct = (await db.Database.SqlQuery<decimal?>($"SELECT mar_retenue_pct AS \"Value\" FROM marche WHERE mar_id = {marche}").ToListAsync(ct)).FirstOrDefault();
        return pct is > 0 && RetenueAvantAcompte(d, pct.Value, calculer);
    }

    /// <summary>Règle pure de <see cref="RetenueAvantAcompteAsync"/>.</summary>
    public static bool RetenueAvantAcompte(DocumentCompletBtp d, decimal pct, Func<DocumentCompletBtp, ResultatCalcul> calculer)
    {
        if (d.Lignes.FirstOrDefault(l => Cle(l) == CleRetenue) is not { } retenue) return false;
        var avant = (retenue.LigPiedMode, retenue.LigPiedBase, retenue.LigPiedValeur);
        if (d.Lignes.Any(AcompteHt))
        {
            var travaux = calculer(new DocumentCompletBtp { Document = d.Document, Lignes = [.. d.Lignes.Where(l => !AcompteHt(l))] });
            (retenue.LigPiedMode, retenue.LigPiedBase) = ("M", null);
            retenue.LigPiedValeur = ArrondiCalcul.Arrondir(travaux.Document.EntTotalTtc * pct / 100, d.Document.EntPrecisionMontant);
        }
        else
        {
            (retenue.LigPiedMode, retenue.LigPiedBase, retenue.LigPiedValeur) = ("P", "CUMUL", pct);
        }
        return avant != (retenue.LigPiedMode, retenue.LigPiedBase, retenue.LigPiedValeur);
    }

    /// <summary>Déduction d'acompte en HT (« A… » de <see cref="Acomptes"/>, poste HT).</summary>
    public static bool AcompteHt(DocumentLigneBtp l) => l.LigTylId == TL.PiedHt && (Cle(l) ?? "").StartsWith('A');

    /// <summary>Libellé du poste de retenue, avec sa base : « Retenue de garantie 5 % du TTC ».</summary>
    public static string LibelleRetenue(decimal pct) =>
        $"Retenue de garantie {pct.ToString("0.##", System.Globalization.CultureInfo.GetCultureInfo("fr-FR"))} % du TTC";

    /// <summary>Marqueur de poste du marché posé sur une ligne, ses autres propriétés gardées.</summary>
    private static void Marquer(DocumentLigneBtp l, string cle)
    {
        var p = l.LigProprietes is { } x && x.RootElement.ValueKind == JsonValueKind.Object
            ? JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(x.RootElement.GetRawText()) ?? []
            : [];
        p[Marqueur] = JsonSerializer.SerializeToElement(cle);
        l.LigProprietes = JsonSerializer.SerializeToDocument(p);
    }

    private static string? Cle(DocumentLigneBtp l) =>
        l.LigProprietes is { } p && p.RootElement.ValueKind == JsonValueKind.Object && p.RootElement.TryGetProperty(Marqueur, out var v) && v.ValueKind == JsonValueKind.String
            ? v.GetString() : null;

    /// <summary>
    /// Ligne de ventilation TVA ajoutée à la racine si elle manque, avant le premier poste TTC (les postes HT restent avant
    /// elle) ; rien quand des sections portent leur pied : leur TVA précède déjà les postes de la racine. Vrai si ajoutée.
    /// </summary>
    private static bool PoserTva(DocumentCompletBtp d, long id)
    {
        var racine = d.Lignes.Where(x => x.LigParentId is null).OrderBy(x => x.LigOrdre).ToList();
        if (racine.Any(x => x.LigTylId == TL.Tva)
            || racine.Any(s => s.LigTylId == TL.Section && d.Lignes.Any(x => x.LigParentId == s.LigId && TL.EstPied(x)))) return false;
        var tva = new DocumentLigneBtp { LigId = id, LigEntId = d.Document.EntId, LigTylId = TL.Tva, LigLibelleHtml = "TVA", LigTypePrix = "V" };
        var rang = racine.FindIndex(x => x.LigTylId == TL.PiedTtc);
        if (rang < 0)
        {
            tva.LigOrdre = racine.Count == 0 ? 1 : racine[^1].LigOrdre + 1;
        }
        else
        {
            var htApres = racine.Skip(rang).Where(x => x.LigTylId == TL.PiedHt).ToList();
            var ordre = racine[rang].LigOrdre;
            foreach (var x in htApres) x.LigOrdre = ordre++;
            tva.LigOrdre = ordre++;
            foreach (var x in racine.Skip(rang).Except(htApres)) x.LigOrdre = ordre++;
        }
        d.Lignes.Add(tva);
        return true;
    }

    /// <summary>
    /// Pied posé dans une section (déduction d'acompte, révision) d'un document dont la TVA est à la racine : la TVA passe à
    /// la fin de chaque section qui porte un pied, la racine ne gardant que ses postes après TVA (règle PIED_GLOBAL du
    /// moteur). Rien sans pied de section ; vrai si le document a changé.
    /// </summary>
    public static bool DescendreTva(DocumentCompletBtp d)
    {
        var sections = d.Lignes.Where(s => s.LigParentId is null && s.LigTylId == TL.Section && d.Lignes.Any(x => x.LigParentId == s.LigId && TL.EstPied(x)))
            .OrderBy(s => s.LigOrdre).ToList();
        if (sections.Count == 0) return false;
        var change = d.Lignes.RemoveAll(x => x.LigParentId is null && x.LigTylId == TL.Tva) > 0;
        if (!change) return false;
        var id = Math.Min(0, d.Lignes.Min(l => l.LigId)) - 1;
        foreach (var s in sections)
        {
            var enfants = d.Lignes.Where(x => x.LigParentId == s.LigId).ToList();
            if (enfants.Any(x => x.LigTylId == TL.Tva)) continue;
            // Avant un éventuel poste après TVA de la section.
            var ordre = enfants.Where(x => x.LigTylId == TL.PiedTtc).Select(x => (int?)x.LigOrdre).Min() ?? enfants.Max(x => x.LigOrdre) + 1;
            foreach (var x in enfants.Where(x => x.LigOrdre >= ordre)) x.LigOrdre++;
            d.Lignes.Add(new DocumentLigneBtp { LigId = id--, LigEntId = d.Document.EntId, LigParentId = s.LigId, LigOrdre = ordre, LigTylId = TL.Tva, LigLibelleHtml = "TVA", LigTypePrix = "V" });
        }
        return true;
    }

    /// <summary>Nouvelle ligne à la racine : HT avant la première ligne de TVA de la racine, TTC à la fin.</summary>
    private static void Placer(DocumentCompletBtp d, DocumentLigneBtp l, bool avantTva)
    {
        var racine = d.Lignes.Where(x => x.LigParentId is null).OrderBy(x => x.LigOrdre).ToList();
        var tva = avantTva ? racine.FirstOrDefault(x => x.LigTylId == TL.Tva) : null;
        if (tva is null)
        {
            l.LigOrdre = racine.Count == 0 ? 1 : racine.Max(x => x.LigOrdre) + 1;
        }
        else
        {
            l.LigOrdre = tva.LigOrdre;
            foreach (var x in racine.Where(x => x.LigOrdre >= tva.LigOrdre)) x.LigOrdre++;
        }
        d.Lignes.Add(l);
    }
}
