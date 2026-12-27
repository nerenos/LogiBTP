namespace LogiBTP.Comptabilite;

/// <summary>
/// Part d'une pièce réglée par un règlement, dans le sens de la pièce : réglé avant lui, montant du règlement, total à régler.
/// Les montants d'écriture sont des différences de cumuls arrondis : la pièce soldée, leur somme est exacte au centime.
/// </summary>
public sealed record PartReglee(decimal Avant, decimal Montant, decimal Total)
{
    public decimal De(decimal montant) => Total == 0 ? 0
        : ReglesEcritures.Arrondir(montant * (Avant + Montant) / Total) - ReglesEcritures.Arrondir(montant * Avant / Total);
}

/// <summary>TVA d'un taux d'un reçu d'acompte : base HT, TVA et compte de TVA collectée.</summary>
public sealed record TauxAcompte(string Taux, decimal Base, decimal Tva, string? CompteCollectee);

/// <summary>Comptes de l'acompte encaissé : collectif et compte auxiliaire du client, avances et acomptes reçus.</summary>
public sealed record ComptesAcompte(string? Collectif, string? Auxiliaire, string? Acompte);

/// <summary>
/// Écritures nées d'un encaissement (B1227A-M3 et M7) ; jeu modules/comptabilite/tests/cas/06_encaissements.json (règle du
/// serveur seul). La banque est tenue par le logiciel comptable (512 au débit, client au crédit) : seules les opérations
/// diverses qu'il ne connaît pas sont écrites.
/// <list type="bullet">
/// <item>Acompte tenu en trésorerie : client au débit (TTC), avances et acomptes reçus au crédit (HT), TVA collectée au
/// crédit, exigible dès l'encaissement ; la facture qui déduit l'acompte solde ce compte.</item>
/// <item>TVA à l'encaissement : la part réglée de la TVA en attente de la pièce passe au compte de TVA exigible.</item>
/// </list>
/// Ancien reçu établi sans TVA pour un marché qui en porte : l'écriture est refusée (ACOMPTE_SANS_TVA), le reçu est à refaire.
/// Affacturage : l'encaissement est le paiement du client au factor, pas l'avance du factor.
/// </summary>
public static class ReglesEncaissement
{
    /// <summary>TVA en attente d'encaissement d'une pièce de vente, par taux (signée comme l'écriture : négative pour un avoir).</summary>
    public static List<(TvaPiece Tva, decimal Montant)> TvaEnAttente(PieceComptable p) =>
        p.Sens != "VENTE" ? [] : p.Tva.Select((t, i) => (Tva: t, Montant: (ReglesEcritures.Arrondir(t.Montant) - ReglesEcritures.TvaAcomptes(p)[i]) * p.Signe))
            .Where(x => x.Tva.Comportement is "N" or "E" && x.Tva.Exigibilite != "D" && !string.IsNullOrWhiteSpace(x.Tva.CompteEncaissement)
                && x.Tva.CompteEncaissement != x.Tva.CompteCollectee && x.Montant != 0).ToList();

    public static List<LigneOd> TvaEncaissee(PieceComptable p, PartReglee part)
    {
        var lignes = new List<LigneOd>();
        foreach (var (t, montant) in TvaEnAttente(p))
        {
            var m = part.De(montant);
            if (m == 0) continue;
            var libelle = $"{p.Libelle} – {p.Numero} – TVA {t.Taux} encaissée";
            lignes.Add(new(t.CompteEncaissement, libelle, m));
            lignes.Add(new(t.CompteCollectee, libelle, -m, Erreur: "TVA_SANS_COMPTE"));
        }
        return lignes;
    }

    public static List<LigneOd> AcompteEncaisse(string libelle, ComptesAcompte comptes, IReadOnlyList<TauxAcompte> taux, PartReglee part, bool tvaManquante = false)
    {
        var ht = part.De(taux.Sum(t => t.Base));
        var tva = taux.Select(t => (Taux: t, Montant: part.De(t.Tva))).Where(x => x.Montant != 0).ToList();
        // Client au débit pour ce qui est encaissé : le reste de l'arrondi va aux avances et acomptes.
        var ttc = ReglesEcritures.Arrondir(part.Montant);
        if (tvaManquante || Math.Abs(ttc - ht - tva.Sum(x => x.Montant)) <= ReglesEcritures.ToleranceEcart) ht = ttc - tva.Sum(x => x.Montant);
        var tiersOk = !string.IsNullOrWhiteSpace(comptes.Collectif) && !string.IsNullOrWhiteSpace(comptes.Auxiliaire);
        return
        [
            new(tiersOk ? comptes.Collectif : null, libelle, ttc, tiersOk ? comptes.Auxiliaire : null, "TIERS_SANS_COMPTE"),
            tvaManquante ? new(null, libelle, -ht, Erreur: "ACOMPTE_SANS_TVA") : new(comptes.Acompte, libelle, -ht, Erreur: "POSTE_SANS_COMPTE"),
            .. tva.Select(x => new LigneOd(x.Taux.CompteCollectee, $"{libelle} – TVA {x.Taux.Taux}", -x.Montant, Erreur: "TVA_SANS_COMPTE")),
        ];
    }
}
