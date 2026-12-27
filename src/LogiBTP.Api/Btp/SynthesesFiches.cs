using LogiBTP.Rentabilite;
using LogiBTP.Rentabilite.Web;
using System.Globalization;
using LogiBTP.Domaine;
using LogiBTP.Domaine.Ressources;
using LogiBTP.Fiches;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Synthèse des fiches du cœur (analyse d'ergonomie du 31/10/2026, F1 et F2) : indicateurs du bandeau et compteurs des
/// onglets, lus en une fois par <c>GET /api/fiches/{type}/{id}/synthese</c>. Salarié : contrat, heures du mois et de la
/// semaine (pointages retenus), congés en attente, habilitations, matériel affecté, compte ; matériel : affecté à,
/// compteurs, prochain entretien, contrôles, coût du mois ; marché et chantier : montant, facturé, reste.
/// </summary>
public static class SynthesesFiches
{
    // Le serveur tourne sans globalisation : format français construit à la main (espace fine insécable, virgule).
    private static readonly NumberFormatInfo Fr = new() { NumberGroupSeparator = "\u202f", NumberDecimalSeparator = ",", PercentGroupSeparator = "\u202f",
        PercentDecimalSeparator = ",", PercentPositivePattern = 0, PercentNegativePattern = 0 };

    private sealed record HabilitationSql(string Code, DateOnly? ObtenueLe, DateOnly? ValideJusquAu, int? DureeMois);
    private sealed record SalarieSql(string? Statut, int MinutesMois, int MinutesSemaine, int CongesAttente, int Materiels, int Missions,
        bool? CompteActif, int Pieces, int Pointages30);
    private sealed record MaterielSql(string Mode, string? Affecte, int Heures, int? Kilometres, string Compteurs, decimal? CoutMois,
        int Affectations, int Evenements, int Etats, int Pieces, int Pointages30);
    private sealed record MarcheSql(decimal? Montant, decimal? Facture, decimal? Reste, int Avenants, int Pieces, decimal Acomptes, decimal AcomptesReste, decimal? Realise);
    private sealed record ChantierSql(decimal? Montant, decimal? Facture, int Marches, int Pieces, decimal? Realise, int Recus, int ARecevoir, DateOnly? RecuLe, int Reserves, decimal? Consomme);

    /// <summary>
    /// Réalisé (B1226B-M57) : cumul de la dernière situation de production valable de chaque marché de vente, à part du
    /// facturé ; sans situation de production, rien n'est affiché.
    /// </summary>
    private const string SqlRealise = $"""
        SELECT DISTINCT ON (d.ent_marche_id) d.ent_marche_id AS mar_id, d.ent_total_ht AS ht
        FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id
        WHERE t.tyd_code = '{TypesDocument.VProduction}' AND f_document_valable(d.ent_id, FALSE)
        ORDER BY d.ent_marche_id, d.ent_rang_avancement DESC NULLS LAST, d.ent_id DESC
        """;

    private static string Heures(int minutes) => minutes % 60 == 0 ? $"{minutes / 60} h" : $"{minutes / 60} h {minutes % 60:00}";
    private static string Euros(decimal? v) => v is null ? "—" : v.Value.ToString("#,##0 €", Fr);
    /// <summary>Montant au centime : facturé et reste d'un marché, comparés à l'onglet Gestion et aux situations (T1223d, C-N2).</summary>
    private static string Centimes(decimal? v) => v is null ? "—" : v.Value.ToString("#,##0.00 €", Fr);
    private static string Nombre(decimal v) => v.ToString("#,##0", Fr);

    /// <summary>Pièces jointes (GED) non supprimées d'une fiche.</summary>
    private const string SqlPieces = "(SELECT count(*) FROM document_ged g WHERE g.dge_type_element = @t AND g.dge_id_element = @i::text AND NOT g.dge_supprime)::int";

    public static async Task<SyntheseFiche?> CalculerAsync(LogiBtpContext db, string type, string id, CancellationToken ct, bool voirMarges = false)
    {
        if (!int.TryParse(id, NumberStyles.None, CultureInfo.InvariantCulture, out var n)) return null;
        return type switch
        {
            TypesFiche.Salarie => await SalarieAsync(db, n, ct),
            TypesFiche.Materiel => await MaterielAsync(db, n, ct),
            TypesFiche.Marche => await MarcheAsync(db, n, ct),
            TypesFiche.Chantier => await ChantierAsync(db, n, voirMarges, ct),
            _ => null,
        };
    }

    /// <summary>Habilitations (dernière par type) d'un salarié ou d'un matériel : à jour, à renouveler, expirées.</summary>
    private static async Task<(int Total, int Alertes, int Expirees)> HabilitationsAsync(LogiBtpContext db, string element, int id, CancellationToken ct)
    {
        var l = await db.Database.SqlQueryRaw<HabilitationSql>("""
            SELECT DISTINCT ON (h.hab_tha_code) h.hab_tha_code AS code, h.hab_obtenue_le AS obtenue_le, h.hab_valide_jusqu_au AS valide_jusqu_au, t.tha_duree_mois AS duree_mois
            FROM habilitation h JOIN type_habilitation t ON t.tha_code = h.hab_tha_code
            WHERE h.hab_type_element = @e AND h.hab_id_element = @i
            ORDER BY h.hab_tha_code, h.hab_obtenue_le DESC NULLS LAST, h.hab_id DESC
            """, new NpgsqlParameter("e", element), new NpgsqlParameter("i", id)).ToListAsync(ct);
        var aujourdhui = DateOnly.FromDateTime(DateTime.Today);
        var etats = l.Select(h => ReglesRessources.Etat(new HabilitationEvaluee(h.Code, h.ObtenueLe, h.ValideJusquAu), h.DureeMois, aujourdhui).Etat).ToList();
        return (l.Count, etats.Count(e => e is "EXPIREE" or "A_RENOUVELER"), etats.Count(e => e == "EXPIREE"));
    }

    private static async Task<SyntheseFiche?> SalarieAsync(LogiBtpContext db, int id, CancellationToken ct)
    {
        var s = (await db.Database.SqlQueryRaw<SalarieSql>($"""
            SELECT s.sal_statut AS statut,
                   coalesce((SELECT sum(p.minutes) FROM v_pointages_retenus p WHERE p.sal_id = s.sal_id AND p.date_pointage >= date_trunc('month', current_date)
                             AND p.date_pointage <= current_date), 0)::int AS minutes_mois,
                   coalesce((SELECT sum(p.minutes) FROM v_pointages_retenus p WHERE p.sal_id = s.sal_id AND p.date_pointage >= date_trunc('week', current_date)
                             AND p.date_pointage <= current_date), 0)::int AS minutes_semaine,
                   (SELECT count(*) FROM poi_conge c WHERE c.pco_sal_id = s.sal_id AND c.pco_etat = 'DEMANDE')::int AS conges_attente,
                   (SELECT count(*) FROM materiel_affectation a WHERE a.maf_type IN ('SALARIE', 'INTERIM') AND a.maf_ressource = s.sal_id::text
                      AND a.maf_du <= current_date AND (a.maf_au IS NULL OR a.maf_au >= current_date))::int AS materiels,
                   (SELECT count(*) FROM mission_interim m WHERE m.mis_sal_id = s.sal_id)::int AS missions,
                   (SELECT c.cpt_actif FROM compte c WHERE c.cpt_type_element = 'individu' AND c.cpt_id_element = s.sal_ind_id::text LIMIT 1) AS compte_actif,
                   (SELECT count(*) FROM v_liste_pointages p WHERE p.salarie_id = s.sal_id
                      AND p.date_pointage BETWEEN current_date - 29 AND current_date)::int AS pointages30,
                   {SqlPieces} AS pieces
            FROM salarie s WHERE s.sal_id = @i
            """, new NpgsqlParameter("i", id), new NpgsqlParameter("t", TypesFiche.Salarie)).ToListAsync(ct)).FirstOrDefault();
        if (s is null) return null;
        var (habilitations, alertes, expirees) = await HabilitationsAsync(db, "salarie", id, ct);
        var indicateurs = new List<IndicateurFiche>
        {
            new("heures_mois", "Heures du mois", Heures(s.MinutesMois)),
            new("heures_semaine", "Heures de la semaine", Heures(s.MinutesSemaine)),
        };
        // Derniers pointages (30 jours, aujourd'hui compris) : même période que la liste ouverte par le lien de la fiche.
        indicateurs.Add(new(IndicateursFiche.Pointages30J, "Pointages (30 jours)", s.Pointages30.ToString(Fr)));
        if (s.CongesAttente > 0) indicateurs.Add(new("conges", "Congés en attente", s.CongesAttente.ToString(Fr), "attention", "/pointage/conges"));
        indicateurs.Add(new("habilitations", "Habilitations", alertes == 0 ? (habilitations == 0 ? "aucune" : "à jour") : $"{alertes} à revoir",
            expirees > 0 ? "erreur" : alertes > 0 ? "attention" : habilitations > 0 ? "ok" : null));
        if (s.Materiels > 0) indicateurs.Add(new("materiel", "Matériel affecté", s.Materiels.ToString(Fr)));
        indicateurs.Add(new("compte", "Compte de connexion", s.CompteActif switch { true => "actif", false => "désactivé", null => "aucun" },
            s.CompteActif == false ? "attention" : null));
        return new SyntheseFiche(indicateurs, new Dictionary<string, CompteOnglet>
        {
            ["habilitations"] = new(habilitations, alertes > 0),
            ["missions"] = new(s.Missions),
            ["materiel-affecte"] = new(s.Materiels),
            ["pieces"] = new(s.Pieces),
        });
    }

    private static async Task<SyntheseFiche?> MaterielAsync(LogiBtpContext db, int id, CancellationToken ct)
    {
        var m = (await db.Database.SqlQueryRaw<MaterielSql>($"""
            SELECT m.mat_mode AS mode, m.mat_heures AS heures, m.mat_kilometres AS kilometres, m.mat_compteurs AS compteurs,
                   (SELECT r.libelle FROM materiel_affectation a JOIN v_ressource r ON r.id = a.maf_ressource
                      AND (r.type = a.maf_type OR r.type IN ('SALARIE', 'INTERIM') AND a.maf_type IN ('SALARIE', 'INTERIM'))
                    WHERE a.maf_mat_id = m.mat_id AND a.maf_du <= current_date AND (a.maf_au IS NULL OR a.maf_au >= current_date) LIMIT 1) AS affecte,
                   (SELECT sum(c.montant) FROM v_cout_chantier c WHERE c.chantier_id = m.mat_cha_id AND c.mois = date_trunc('month', current_date)::date) AS cout_mois,
                   (SELECT count(*) FROM materiel_affectation a WHERE a.maf_mat_id = m.mat_id)::int AS affectations,
                   (SELECT count(*) FROM materiel_evenement e WHERE e.mev_mat_id = m.mat_id)::int AS evenements,
                   (SELECT count(*) FROM materiel_etat e WHERE e.met_mat_id = m.mat_id)::int AS etats,
                   (SELECT count(*) FROM pointage_materiel p WHERE p.pma_mat_id = m.mat_id
                      AND p.pma_date BETWEEN current_date - 29 AND current_date)::int AS pointages30,
                   {SqlPieces} AS pieces
            FROM materiel m WHERE m.mat_id = @i
            """, new NpgsqlParameter("i", id), new NpgsqlParameter("t", TypesFiche.Materiel)).ToListAsync(ct)).FirstOrDefault();
        if (m is null) return null;
        var (controles, alertes, expirees) = await HabilitationsAsync(db, "materiel", id, ct);
        var echeances = await PlansEntretien.CalculerAsync(db, id, DateOnly.FromDateTime(DateTime.Today), ct);
        var indicateurs = new List<IndicateurFiche> { new("affecte", "Affecté à", m.Affecte ?? "—") };
        var unites = ReglesCompteurs.UnitesCompteurs(m.Compteurs);
        var compteurs = new[] { unites.Contains("H") ? $"{Nombre(m.Heures)} h" : null, unites.Contains("KM") && m.Kilometres is { } km ? $"{Nombre(km)} km" : null }
            .Where(x => x is not null).ToList();
        if (compteurs.Count > 0) indicateurs.Add(new("compteurs", "Compteurs", string.Join(" · ", compteurs)));
        if (echeances.Count > 0)
        {
            var retard = echeances.Count(e => e.Echeance.Etat == "EN_RETARD");
            var prochaine = echeances.Where(e => e.Echeance.Date is not null).OrderBy(e => e.Echeance.Date).FirstOrDefault();
            indicateurs.Add(new("entretien", "Entretien", retard > 0 ? $"{retard} en retard"
                : prochaine is null ? "à jour" : $"{prochaine.Libelle ?? prochaine.Code} le {prochaine.Echeance.Date:dd/MM/yyyy}",
                retard > 0 ? "erreur" : echeances.Any(e => e.Echeance.Etat == "A_PREVOIR") ? "attention" : "ok"));
        }
        if (controles > 0)
            indicateurs.Add(new("controles", "Contrôles", alertes == 0 ? "à jour" : $"{alertes} à revoir", expirees > 0 ? "erreur" : alertes > 0 ? "attention" : "ok"));
        indicateurs.Add(new(IndicateursFiche.Pointages30J, "Pointages (30 jours)", m.Pointages30.ToString(Fr)));
        if (m.CoutMois is { } cout) indicateurs.Add(new("cout_mois", "Coût du mois", Euros(cout)));
        return new SyntheseFiche(indicateurs, new Dictionary<string, CompteOnglet>
        {
            ["habilitations"] = new(controles, alertes > 0),
            ["affectations"] = new(m.Affectations),
            ["compteurs"] = new(m.Evenements, echeances.Any(e => e.Echeance.Etat == "EN_RETARD")),
            ["historique"] = new(m.Etats),
            ["pieces"] = new(m.Pieces),
        });
    }

    private static async Task<SyntheseFiche?> MarcheAsync(LogiBtpContext db, int id, CancellationToken ct)
    {
        var m = (await db.Database.SqlQueryRaw<MarcheSql>($"""
            SELECT v.montant_ht AS montant, v.facture_ht AS facture, v.reste_a_facturer AS reste, coalesce(v.nb_avenants, 0)::int AS avenants, {SqlPieces} AS pieces,
                   coalesce(a.montant, 0) AS acomptes, coalesce(a.montant - a.deduit, 0) AS acomptes_reste,
                   (SELECT r.ht FROM ({SqlRealise}) r WHERE r.mar_id = v.id) AS realise
            FROM v_liste_marches v
            LEFT JOIN LATERAL (SELECT sum(x.mac_montant) AS montant, sum(coalesce((SELECT sum(k.acd_montant) FROM acompte_deduction k JOIN document f ON f.ent_id = k.acd_ent_id
                    JOIN statut_document s ON s.std_id = f.ent_std_id WHERE k.acd_mac_id = x.mac_id AND s.std_code <> 'ANNULE'), 0)) AS deduit
                FROM marche_acompte x WHERE x.mac_mar_id = v.id AND f_document_valable(x.mac_piece_ent_id, FALSE)) a ON TRUE
            WHERE v.id = @i
            """, new NpgsqlParameter("i", id), new NpgsqlParameter("t", TypesFiche.Marche)).ToListAsync(ct)).FirstOrDefault();
        if (m is null) return null;
        var avancement = m.Montant is > 0 && m.Facture is { } f ? $" ({Math.Round(f / m.Montant.Value * 100, MidpointRounding.AwayFromZero).ToString("0", Fr)} %)" : "";
        // Acomptes émis (B1226B-M50) : à part du facturé, avec ce qui reste à déduire des factures.
        IndicateurFiche[] acomptes = m.Acomptes == 0 ? [] : [new("acomptes", "Acomptes", Centimes(m.Acomptes) + (m.AcomptesReste > 0 ? $" (à déduire : {Centimes(m.AcomptesReste)})" : " (déduits)"))];
        return new SyntheseFiche(
        [
            new("montant", "Montant HT", Centimes(m.Montant)),
            .. m.Realise is { } fait ? new IndicateurFiche[] { new("realise", "Réalisé HT", Centimes(fait)) } : [],
            new("facture", "Facturé HT", Centimes(m.Facture) + avancement),
            new("reste", "Reste à facturer", Centimes(m.Reste), m.Reste is < 0 ? "erreur" : null),
            .. acomptes,
            new("avenants", "Avenants", m.Avenants.ToString(Fr)),
        ], new Dictionary<string, CompteOnglet> { ["pieces"] = new(m.Pieces) });
    }

    private sealed record MargesSql(decimal ACeJour, decimal Engage);

    private static async Task<SyntheseFiche?> ChantierAsync(LogiBtpContext db, int id, bool voirMarges, CancellationToken ct)
    {
        var c = (await db.Database.SqlQueryRaw<ChantierSql>($"""
            SELECT v.montant_marches AS montant, v.facture_ht AS facture, coalesce(v.nb_marches, 0)::int AS marches, {SqlPieces} AS pieces,
                   (SELECT sum(r.ht) FROM ({SqlRealise}) r JOIN marche m ON m.mar_id = r.mar_id WHERE m.mar_cha_id = v.id) AS realise,
                   (SELECT count(*)::int FROM marche m WHERE m.mar_cha_id = v.id AND m.mar_sens <> 'ST' AND m.mar_date_reception IS NOT NULL) AS recus,
                   (SELECT count(*)::int FROM marche m WHERE m.mar_cha_id = v.id AND m.mar_sens <> 'ST') AS a_recevoir,
                   (SELECT max(m.mar_date_reception) FROM marche m WHERE m.mar_cha_id = v.id AND m.mar_sens <> 'ST') AS recu_le,
                   (SELECT count(*)::int FROM reception_reserve r LEFT JOIN document d ON d.ent_id = r.rre_ent_id LEFT JOIN marche m ON m.mar_id = r.rre_mar_id
                    WHERE r.rre_etat = 'OUVERTE' AND (m.mar_cha_id = v.id OR d.ent_chantier_id = v.id)) AS reserves,
                   (SELECT sum(k.montant) FROM v_cout_chantier k WHERE k.chantier_id = v.id AND k.nature = 'STOCK') AS consomme
            FROM v_liste_chantiers v WHERE v.id = @i
            """, new NpgsqlParameter("i", id), new NpgsqlParameter("t", TypesFiche.Chantier)).ToListAsync(ct)).FirstOrDefault();
        if (c is null) return null;
        // Marges de la Rentabilité (B1227A, Q2), au prix de revient comme sa Liste ; rien tant que le chantier n'a aucun fait.
        var marges = !voirMarges ? null : (await db.Database.SqlQueryRaw<MargesSql>($"""
            SELECT coalesce(sum(afa_montant_pv) FILTER (WHERE afa_indicateur = '{Indicateur.Facture}'), 0)
                     - coalesce(sum(afa_montant_pr) FILTER (WHERE afa_indicateur = '{Indicateur.Debourse}'), 0) AS a_ce_jour,
                   coalesce(sum(afa_montant_pr) FILTER (WHERE afa_indicateur = '{Indicateur.Engage}'), 0) AS engage
            FROM rentabilite_fait WHERE afa_cha_id = @i AND afa_calcul_fin IS NULL
              AND afa_indicateur IN ('{Indicateur.Facture}', '{Indicateur.Debourse}', '{Indicateur.Engage}')
            HAVING count(*) > 0
            """, new NpgsqlParameter("i", id)).ToListAsync(ct)).FirstOrDefault();
        // Marchés sans commande (B1227A-M11) : leur montant est à facturer, leur budget de Rentabilité est à 0.
        var sans = await db.Database.SqlQueryRaw<MarchesSansCommande>(SpecialisationRentabiliteBtp.SqlMarchesSansCommande, new NpgsqlParameter("c", id)).FirstAsync(ct);
        return new SyntheseFiche(
        [
            new("marches", "Marchés", c.Marches.ToString(Fr)),
            new("montant", "Montant des marchés HT", Euros(c.Montant)),
            .. c.Realise is { } fait ? new IndicateurFiche[] { new("realise", "Réalisé HT", Euros(fait)) } : [],
            new("facture", "Facturé HT", Euros(c.Facture)),
            new("reste", "Reste à facturer", Euros(c.Montant is null ? null : c.Montant - (c.Facture ?? 0))),
            .. sans.Nombre > 0 ? new IndicateurFiche[] { new("sans_commande", "Dont marchés sans commande", $"{Euros(sans.Montant)} ({sans.Nombre})", "attention") } : [],
            // Sorties de stock vers le chantier, retours déduits, au coût des mouvements (B1225B-M23) : coût, mêmes droits que la marge.
            .. voirMarges && c.Consomme is { } sorti && sorti != 0 ? new IndicateurFiche[] { new("consomme", "Consommé du stock", Euros(sorti)) } : [],
            .. marges is { } m ? new IndicateurFiche[]
            {
                new("marge", "Marge à ce jour", Euros(m.ACeJour), m.ACeJour < 0 ? "attention" : null, $"/rentabilite/chantier/{id}"),
                new("marge_engagee", "Marge après engagé", Euros(m.ACeJour - m.Engage), m.ACeJour - m.Engage < 0 ? "attention" : null, $"/rentabilite/chantier/{id}"),
            } : [],
            // Réception des marchés (B1226B-M55) : date de la dernière, nombre s'il en manque, réserves encore ouvertes.
            .. c.RecuLe is { } recu ? new IndicateurFiche[] { new("reception", "Réception", recu.ToString("dd/MM/yyyy", Fr) + (c.Recus < c.ARecevoir ? $" ({c.Recus} marché(s) sur {c.ARecevoir})" : "")) } : [],
            .. c.Reserves > 0 ? new IndicateurFiche[] { new("reserves", "Réserves à lever", c.Reserves.ToString(Fr), "attention") } : [],
        ], new Dictionary<string, CompteOnglet> { ["pieces"] = new(c.Pieces) });
    }
}
