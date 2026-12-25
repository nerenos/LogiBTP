using LogiBTP.FactureElectronique;
using LogiBTP.FactureElectronique.Web;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Facture validée non partie : pastille de l'émission, erreur du dernier essai (production ou plateforme), écarts du
/// contrôle (complétude du module et émission), « Émettre » possible.
/// </summary>
public sealed record FactureAEmettreFe(long Id, string? Numero, DateOnly Date, string? Tiers, decimal? Ttc, string? Pastille, string? Erreur, bool Emettable,
    IReadOnlyList<EcartCompletude> Completude, IReadOnlyList<EcartCompletude> Emission);

/// <summary>
/// Onglet « À émettre » de la page Facturation électronique (T1223d, S16-6) : factures inscrites à l'émission et pas encore
/// parties (à émettre, différées, en échec) ou refusées par la plateforme, les plus anciennes d'abord, avec leurs
/// anomalies. Une facture validée avant l'activation du module n'est pas inscrite : elle s'émet depuis la pièce.
/// GET /api/facture-electronique/emission/a-emettre (Consulter du nœud).
/// </summary>
public static class FacturesAEmettreFe
{
    /// <summary>Pièces contrôlées au plus par lecture (chaque contrôle construit la facture).</summary>
    public const int Maximum = 100;

    private sealed record Ligne(long Id, string? Numero, DateOnly Date, string? Tiers, decimal? Ttc, string Etat, string? EtatFlux, string? Statut, string? Erreur);

    public static async Task<List<FactureAEmettreFe>> LireAsync(LogiBtpContext db, CancellationToken ct, ILogger? journal = null)
    {
        var lignes = await db.Database.SqlQueryRaw<Ligne>("""
            SELECT d.ent_id AS id, d.ent_numero::text AS numero, d.ent_date AS date, p.per_raison_sociale::text AS tiers, d.ent_total_ttc AS ttc,
                   e.dfe_etat::text AS etat, f.ffl_etat::text AS etat_flux, e.dfe_statut::text AS statut,
                   CASE WHEN e.dfe_etat = 'EMISE' THEN f.ffl_derniere_erreur ELSE e.dfe_erreur END AS erreur
            FROM document_fe_emission e
            JOIN document d ON d.ent_id = e.dfe_ent_id
            LEFT JOIN personne p ON p.per_id = d.ent_tiers_id
            LEFT JOIN fe_flux f ON f.ffl_id = e.dfe_flux_id
            WHERE d.ent_verrouille AND f_document_valable(d.ent_id, FALSE)
              AND (e.dfe_etat IN ('A_EMETTRE', 'DIFFEREE', 'ECHEC') OR (e.dfe_etat = 'EMISE' AND e.dfe_statut IS NULL AND f.ffl_etat = 'ERREUR'))
            ORDER BY d.ent_date, d.ent_id LIMIT @max
            """, new NpgsqlParameter("max", Maximum)).ToListAsync(ct);
        var pieces = new List<FactureAEmettreFe>(lignes.Count);
        foreach (var l in lignes)
        {
            var c = await EmissionFactureBtp.ControleAsync(db, l.Id, ct, journal);
            pieces.Add(new FactureAEmettreFe(l.Id, l.Numero, l.Date, l.Tiers, l.Ttc, EnvoiFactureBtp.Pastille(l.Etat, l.EtatFlux, l.Statut), l.Erreur,
                EnvoiFactureBtp.Emettable(c.Applicable, true, l.Etat, l.EtatFlux), c.Completude, c.Emission));
        }
        return pieces;
    }

    public static RouteGroupBuilder MapFacturesAEmettreFe(this RouteGroupBuilder api)
    {
        api.MapGet("/facture-electronique/emission/a-emettre", (HttpContext http, CancellationToken ct) =>
            LireAsync(http.RequestServices.GetRequiredService<LogiBtpContext>(), ct, http.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("FactureElectronique")));
        return api;
    }
}
