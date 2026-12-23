using LogiBTP.Documents;

namespace LogiBTP.Domaine;

/// <summary>Marché rattaché au document : sens (<see cref="SensMarche"/>) et tiers.</summary>
public sealed record MarcheEntete(string Code, string Libelle, string Sens, long? TiersId);

/// <summary>Chantier du document et son client.</summary>
public sealed record ChantierEntete(string Code, string Libelle, long? TiersId);

/// <summary>Écart de client : code de l'avertissement, type de la fiche comparée (<see cref="TypesFiche"/>), son code et son libellé.</summary>
public sealed record EcartClient(string Code, string Origine, string Fiche, string Libelle)
{
    /// <summary>Message de la validation (même texte que document_btp.page.notifications.client_marche et client_chantier).</summary>
    public string Message => Origine == TypesFiche.Marche
        ? $"Client du document différent de celui du marché {Fiche} – {Libelle}"
        : $"Client du document différent de celui du chantier {Fiche} – {Libelle}";
}

/// <summary>
/// Contrôles de l'entête d'un document, non bloquants. Répliqués dans client/src/calcul/controles-btp.js
/// (controleClientEntete), jeu tests/controles/01_client_chantier.json.
/// </summary>
public static class ControlesEntete
{
    /// <summary>
    /// Client d'une pièce de vente différent de celui du marché de vente rattaché, sinon du chantier (marché de
    /// sous-traitance ou sans tiers). Null : rien à signaler (autre famille, tiers vide, aucun client de référence).
    /// </summary>
    public static EcartClient? ClientDifferent(string? famille, long? tiers, MarcheEntete? marche, ChantierEntete? chantier)
    {
        if (famille != FamillesDocument.Vente || tiers is null or 0) return null;
        if (marche is { Sens: SensMarche.Vente, TiersId: long client and not 0 })
        {
            return client == tiers ? null : new EcartClient(AvertissementsGestion.ClientChantier, TypesFiche.Marche, marche.Code, marche.Libelle);
        }
        return chantier?.TiersId is not (long c and not 0) || c == tiers ? null
            : new EcartClient(AvertissementsGestion.ClientChantier, TypesFiche.Chantier, chantier.Code, chantier.Libelle);
    }
}
