using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>Poser (<see cref="Conteste"/>, motif obligatoire, montant contesté facultatif) ou lever le litige d'une facture reçue.</summary>
public sealed record DemandeLitige(bool Conteste, string? Motif, decimal? Montant);

public sealed record LitigeDocument(DateTimeOffset? EntLitigeLe, string? EntLitigePar, string? EntLitigeMotif, decimal? EntLitigeMontant);

/// <summary>
/// Facture fournisseur ou de sous-traitance contestée (T1231a, M8) : l'état bloque son paiement (module Règlements, par
/// l'échéance) sans rien modifier d'autre ni rien envoyer à la plateforme de facturation électronique.
/// </summary>
public static class LitigeFactureBtp
{
    public const int LongueurMotif = 500;

    /// <summary>Refus de la demande (code, message) ; null : permise. La levée reste possible quel que soit le statut.</summary>
    public static (string Code, string Message)? Refus(string typeCode, string? statutCode, DemandeLitige d)
    {
        if (!TypesDocument.Litige.Contains(typeCode)) return ("LITIGE_TYPE", "Seule une facture fournisseur ou de sous-traitance se conteste");
        if (!d.Conteste) return null;
        if (statutCode is StatutsDocument.Annule or StatutsDocument.Remplace) return ("LITIGE_STATUT", "Pièce annulée ou remplacée : elle ne se conteste pas");
        if (string.IsNullOrWhiteSpace(d.Motif)) return ("LITIGE_MOTIF", "Motif du litige obligatoire");
        if (d.Motif.Trim().Length > LongueurMotif) return ("LITIGE_MOTIF", $"Motif du litige : {LongueurMotif} caractères au plus");
        if (d.Montant is <= 0) return ("LITIGE_MONTANT", "Montant contesté : un nombre positif, ou vide");
        return null;
    }

    public static void Mapper(RouteGroupBuilder g) => g.MapPut("/documents/{id:long}/litige", async (long id, DemandeLitige demande, HttpContext http, LogiBtpContext db,
        DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents, CancellationToken ct) =>
    {
        var u = Utilisateur.Depuis(http);
        await using var tx = await db.Unite().CommencerAsync(ct);
        var doc = await db.Documents.FirstOrDefaultAsync(d => d.EntId == id, ct) ?? throw ExceptionMetier.Introuvable($"Document {id}");
        await documents.ExigerDroit(u, doc.EntTydId, ActionsDroits.Modifier, ct);
        var type = await db.TypesDocument.AsNoTracking().Where(t => t.TydId == doc.EntTydId).Select(t => t.TydCode).FirstAsync(ct);
        var statut = await db.StatutsDocument.AsNoTracking().Where(s => s.StdId == doc.EntStdId).Select(s => s.StdCode).FirstOrDefaultAsync(ct);
        if (Refus(type, statut, demande) is { } refus) throw ExceptionMetier.Invalide(refus.Code, refus.Message);
        if (!demande.Conteste && doc.EntLitigeLe is null) return Results.Ok(new LitigeDocument(null, null, null, null));

        // Instantané de la pièce avant l'action, comme toute modification (détail de l'historique).
        var trace = demande.Conteste ? $"Litige : {demande.Motif!.Trim()}" : $"Litige levé : {doc.EntLitigeMotif}";
        await documents.Tracer(id, "MODIFICATION", u, trace[..Math.Min(300, trace.Length)], ct);
        // Date et auteur du premier signalement gardés quand le motif ou le montant sont corrigés.
        doc.EntLitigeLe = demande.Conteste ? doc.EntLitigeLe ?? DateTimeOffset.UtcNow : null;
        doc.EntLitigePar = demande.Conteste ? doc.EntLitigePar ?? u.Code : null;
        doc.EntLitigeMotif = demande.Conteste ? demande.Motif!.Trim() : null;
        doc.EntLitigeMontant = demande.Conteste && demande.Montant is decimal m ? ArrondiCalcul.Arrondir(m, doc.EntPrecisionMontant) : null;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Ok(new LitigeDocument(doc.EntLitigeLe, doc.EntLitigePar, doc.EntLitigeMotif, doc.EntLitigeMontant));
    });
}
