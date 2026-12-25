using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Avenant d'un marché de vente (campagne T1223d, S10-10) : commande client en brouillon, rattachée au marché, qui reprend
/// de la commande de base son client, ses intervenants, ses adresses et ses conditions de règlement. Validée, elle
/// s'inscrit au marché (f_marche_commande) : récapitulatif, situations et factures d'avancement suivantes.
/// </summary>
public static class AvenantsMarche
{
    private sealed record Base(string Sens, long? Commande, int Rang);

    public static async Task<DocumentCompletBtp> CreerAsync(LogiBtpContext db, DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp> documents,
        int marche, Utilisateur u, CancellationToken ct)
    {
        // Rang : avenants inscrits et brouillons déjà créés, pour que deux brouillons ne portent pas le même numéro.
        var m = await db.Database.SqlQuery<Base>($"""
            SELECT m.mar_sens AS sens,
                   (SELECT x.mdo_ent_id FROM marche_document x WHERE x.mdo_mar_id = m.mar_id AND x.mdo_role = 'BASE') AS commande,
                   1 + (SELECT count(*)::int FROM marche_document x WHERE x.mdo_mar_id = m.mar_id AND x.mdo_role = 'AVENANT')
                     + (SELECT count(*)::int FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id JOIN statut_document s ON s.std_id = d.ent_std_id
                        WHERE d.ent_marche_id = m.mar_id AND t.tyd_code = {TypesDocument.VCommande} AND d.ent_is_reference AND s.std_code <> {StatutsDocument.Annule}
                          AND NOT EXISTS (SELECT 1 FROM marche_document x WHERE x.mdo_ent_id = d.ent_id)) AS rang
            FROM marche m WHERE m.mar_id = {marche}
            """).FirstOrDefaultAsync(ct) ?? throw ExceptionMetier.Introuvable($"Marché {marche}");
        if (m.Sens == SensMarche.SousTraitance || m.Commande is not { } origine)
        {
            throw ExceptionMetier.Invalide("MARCHE_SANS_COMMANDE", "Le marché n'a pas de commande validée");
        }
        await using var tx = await db.Unite().CommencerAsync(ct);
        var source = (await documents.Charger(origine, ct)).Document;
        var cree = await documents.Creer(new CreationDocument
        {
            EntTydId = await TypesDocumentBtp.IdAsync(db, TypesDocument.VCommande, ct), EntTiersId = source.EntTiersId, EntObjet = $"Avenant n° {m.Rang}",
        }, u, ct);
        var d = await documents.Charger(cree.Document.EntId, ct);
        d.Document.EntMarcheId = marche;
        d.Document.EntChantierId = source.EntChantierId;
        d.Document.EntAffaireId = source.EntAffaireId;
        d.Document.EntProjetId = source.EntProjetId;
        d.Document.EntIntervenants = source.EntIntervenants;
        d.Document.EntContactClient = source.EntContactClient;
        d.Document.EntContactPayeur = source.EntContactPayeur;
        d.Document.EntAdresseFacturation = source.EntAdresseFacturation;
        d.Document.EntAdresseLivraison = source.EntAdresseLivraison;
        d.Document.EntCpaCode = source.EntCpaCode;
        d.Document.EntModeReglement = source.EntModeReglement;
        d.Document.EntTvaId = source.EntTvaId;
        d.Document.EntModeCalculOuvrage = source.EntModeCalculOuvrage;
        var r = await documents.Enregistrer(d.Document.EntId, d, u, ct);
        await tx.CommitAsync(ct);
        return r.Document ?? d;
    }
}
