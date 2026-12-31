using LogiBTP.Calcul;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Metres;
using LogiBTP.Notifications.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>Demande de validation ouverte d'une pièce : note, date, service ou personne à qui elle revient.</summary>
public sealed record DemandeValidationOuverte(long Note, DateTimeOffset Le, string? Attend);

/// <summary>Document BTP complet : document générique + métrés et variables (module Métré).</summary>
public sealed class DocumentCompletBtp : DocumentComplet<DocumentBtp, DocumentLigneBtp>
{
    public List<Metre> Metres { get; set; } = [];
    public List<VariableDefinition> Variables { get; set; } = [];
    /// <summary>Frais annexes : clés de ventilation saisies et détail calculé (db/167).</summary>
    public List<VentilationFrais> Ventilations { get; set; } = [];
    public List<VentilationFraisLigne> VentilationsLignes { get; set; } = [];
    /// <summary>Pièce issue d'une autre (lien de document autre qu'une copie) : lue au chargement, ignorée à l'écriture.</summary>
    public bool Transformee { get; set; }
    /// <summary>État affiché par les listes (v_liste_documents.etat : livrée en partie, retenue due, expiré…), lu au chargement (B1227B-M1).</summary>
    public string? Etat { get; set; }
    /// <summary>Demande de validation encore ouverte (note du CRM) : la pièce attend un valideur (B1228A) ; lue au chargement.</summary>
    public DemandeValidationOuverte? ValidationDemandee { get; set; }
}

/// <summary>
/// Spécialisation BTP des services du module Document : moteur MoteurDevisBtp, mode de calcul des ouvrages,
/// persistance des métrés (scripts) et des variables (correspondances « metres », « variables »),
/// lignes d'écart d'arrondi calculées.
/// </summary>
public sealed class SpecialisationBtp : SpecialisationDocument<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>
{
    /// <summary>Accès aux services de la requête (modules facultatifs consultés à la validation) ; posé par Program.cs.</summary>
    public static IHttpContextAccessor? Http { get; set; }

    public const string ComplementMetres = "metres";
    public const string ComplementVariables = "variables";
    public const string ComplementVentilations = "ventilations";

    public override ComparateurCalcul Comparateur { get; } = new ComparateurBtp();

    /// <summary>Règles du cœur ajoutées au catalogue du module (CONCEPTION-REGLES-DOCUMENTS.md, § 6.2 et § 8).</summary>
    public override IEnumerable<DefinitionRegle> Regles => base.Regles.Concat(
    [
        new("NATURE_OBLIGATOIRE", "Nature obligatoire", "Nature des lignes de prix exigée à la validation (analyses).", "BOOLEEN", true, null, "BLOQUANT"),
        new("POSTES_MARCHE", "Postes du marché", "Retenue de garantie et postes du marché posés au pied des factures du marché.", "BOOLEEN", false),
        new("FRAIS_ANNEXES", "Frais annexes et prorata", "Frais annexes et coefficient de prorata utilisables (ventes).", "BOOLEEN", false),
        new("REMISE_MAX", "Remise maximale (%)", "Remise de ligne ou de pied au-delà de ce % : avertissement (-1 : pas de seuil).", "NOMBRE", -1, null, "AVERTISSEMENT"),
        new("MARGE_MIN", "Marge minimale (%)", "Marge nette sous ce % à la validation d'un devis ou d'une facture directe : avertissement (-1 : pas de seuil).", "NOMBRE", -1, null, "AVERTISSEMENT"),
        new("ENCOURS_CLIENT", "Encours client maximal", "Encours du client au-delà de ce montant : avertissement (-1 : pas de seuil ; la fiche du tiers l'emporte).", "NOMBRE", -1, null, "AVERTISSEMENT"),
        new("PRIX_ACHAT_ECART", "Écart de prix d'achat (%)", "Prix facturé différent de la commande au-delà de ce % : avertissement (-1 : pas de contrôle).", "NOMBRE", -1, null, "AVERTISSEMENT"),
        new("REFERENCE_MARCHE_PUBLIC", "Référence d'une commande de marché public", "Référence externe exigée sur une commande d'un marché public.", "BOOLEEN", false, null, "BLOQUANT"),
        new("ECART_FACTURE_RECUE", "Écart toléré d'une facture reçue (€)", "Facture de sous-traitance reçue : écart maximal entre le HT saisi et le total ventilé sur les lignes (-1 : pas de contrôle).", "NOMBRE", 1, null, "BLOQUANT"),
    ]);

    // ------------------------------------------------------------------ calcul

    public override EntreeDocument<DocumentBtp, DocumentLigneBtp> CreerEntree(DocumentCompletBtp saisie, List<TauxTva> tauxTva, OptionsCalcul options) => new EntreeCalcul
    {
        Document = saisie.Document, Lignes = saisie.Lignes, TauxTva = tauxTva, Options = options,
        Metres = saisie.Metres, Variables = saisie.Variables, Ventilations = saisie.Ventilations,
    };

    public override ResultatDocument<DocumentBtp, DocumentLigneBtp> Calculer(EntreeDocument<DocumentBtp, DocumentLigneBtp> entree) =>
        MoteurDevisBtp.Calculer(entree as EntreeCalcul ?? new EntreeCalcul
        {
            Document = entree.Document, Lignes = entree.Lignes, TauxTva = entree.TauxTva, Entites = entree.Entites, Options = entree.Options,
        });

    public override DocumentCompletBtp VersComplet(ResultatDocument<DocumentBtp, DocumentLigneBtp> r)
    {
        var c = base.VersComplet(r);
        if (r is ResultatCalcul b)
        {
            c.Metres = b.Metres;
            c.Variables = b.Variables;
            c.Ventilations = b.Ventilations;
            c.VentilationsLignes = b.VentilationsLignes;
        }
        return c;
    }

    /// <summary>
    /// Validation : la ventilation calculée des frais annexes est figée en clés de ligne (montant par unité), pour que
    /// les prix des lignes inchangées restent les mêmes dans un nouvel indice ; les clés orphelines disparaissent.
    /// </summary>
    /// <summary>Total HT attendu après la conversion des ouvrages sans composante (contrôlé après le calcul de la validation).</summary>
    private static readonly AsyncLocal<decimal?> totalAttendu = new();

    /// <summary>Statuts d'une commande client hors de l'encours : facturée, soldée ou hors vigueur.</summary>
    private static readonly string[] StatutsCommandeClose = [StatutsDocumentBtp.Facture, .. SqlBtp.StatutsHorsVigueurOuSolde];

    public override void PreparerValidation(ResultatDocument<DocumentBtp, DocumentLigneBtp> r)
    {
        if (totalAttendu.Value is decimal attendu)
        {
            totalAttendu.Value = null;
            if (attendu != r.Document.EntTotalHt)
            {
                throw ExceptionMetier.Invalide("OUVRAGE_PRESTATION_ECART",
                    $"Ouvrages sans composante passés en prestation : le total HT changerait ({attendu:0.00} → {r.Document.EntTotalHt:0.00}) ; ajoutez des composantes ou transformez-les en éléments");
            }
        }
        if (r is ResultatCalcul b) b.Ventilations = FigerVentilation(b.VentilationsLignes, b.Lignes, b.Document.EntId);
    }

    /// <summary>
    /// Clés de ligne en montant par unité de quantité reproduisant un détail de ventilation (identifiants temporaires
    /// négatifs). Réplique de figerVentilation (client/src/app/frais-annexes.js).
    /// </summary>
    public static List<VentilationFrais> FigerVentilation(IEnumerable<VentilationFraisLigne> detail, IEnumerable<DocumentLigneBtp> lignes, long entId)
    {
        var parId = lignes.ToDictionary(l => l.LigId);
        var res = new List<VentilationFrais>();
        long n = 0;
        foreach (var g in detail.GroupBy(v => (v.VflSourceLigId, v.VflLigId)))
        {
            if (!parId.TryGetValue(g.Key.VflLigId, out var l) || (l.LigQteVendue ?? 0) == 0) continue;
            res.Add(new VentilationFrais
            {
                VfrId = --n, VfrEntId = entId, VfrSourceLigId = g.Key.VflSourceLigId, VfrCible = "LIGNE", VfrLigId = g.Key.VflLigId,
                VfrMode = "M", VfrValeur = ArrondiCalcul.Arr6(g.Sum(v => v.VflMontant) / l.LigQteVendue!.Value),
            });
        }
        return res;
    }

    /// <summary>Pièces d'achat et de vente que le magasinier valide : bons de réception, retours (campagne B1226B, Q4).</summary>
    internal static readonly string[] PiecesMagasinier = [TypesDocument.AReception, TypesDocument.ARetour, TypesDocument.VRetour];

    /// <summary>Actions du magasinier sur les pièces de stock.</summary>
    private static readonly string[] MagasinierStock = [ActionsDroits.Consulter, ActionsDroits.Creer, ActionsDroits.Modifier, ActionsDroits.Valider];

    /// <summary>
    /// Magasinier, membre d'un service LOGISTIQUE (campagne T1223c, lot 6, Q1 a et Q2 a) : quel que soit son profil,
    /// consulte, crée, modifie et valide les pièces de stock et valide les bons de réception (sans dépassement de la
    /// commande, <see cref="RefuserReceptionDepasseeAsync"/>) et les retours.
    /// </summary>
    public override async Task<IReadOnlyCollection<string>> ActionsAccordeesAsync(Utilisateur u, TypeDocument type, CancellationToken ct)
    {
        string[] actions = type.TydFamille == FamillesDocument.Stock ? MagasinierStock
            : PiecesMagasinier.Contains(type.TydCode) ? [ActionsDroits.Valider] : [];
        if (actions.Length == 0 || Http?.HttpContext?.RequestServices.GetService<LogiBtpContext>() is not { } db) return [];
        return await SpecialisationStockBtp.MagasinierAsync(db.Database, u.Code, ct) ? actions : [];
    }

    /// <summary>Sans le droit « montants de vente » : pièces de vente en lecture seule (<see cref="MontantsVente"/>).</summary>
    public override async Task<IReadOnlyCollection<string>> ActionsRefuseesAsync(Utilisateur u, TypeDocument type, CancellationToken ct) =>
        !MontantsVente.TypeMasque(type.TydFamille, type.TydCode) || await MontantsVente.VisiblesAsync(Http?.HttpContext?.RequestServices, u, ct) ? []
            : [.. DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>.ActionsDocument.Where(a => MontantsVente.Refusee(type.TydFamille, type.TydCode, a))];

    /// <summary>
    /// Bon de réception validé au seul titre de magasinier (Q2 a) et dépassant la commande, même calcul que
    /// l'avertissement <see cref="AvertissementsGestion.ReceptionDepassee"/> : 403, la validation se demande. Un profil
    /// qui valide les réceptions n'est pas concerné.
    /// </summary>
    private static async Task RefuserReceptionDepasseeAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        CancellationToken ct)
    {
        if (type.TydCode != TypesDocument.AReception || Http?.HttpContext is not { } http) return;
        var u = Utilisateur.Depuis(http);
        var parProfil = http.RequestServices.GetService<IDroits>() is { } droits
            ? await droits.AutoriseAsync(u, FamillesDocument.NoeudDroits(type.TydFamille, type.TydCode), ActionsDroits.Valider, ct)
            : await db.DroitsDocument.AnyAsync(d => d.DrtProfil == u.Profil && d.DrtTydId == type.TydId && d.DrtAction == ActionsDroits.Valider, ct);
        if (parProfil) return;
        var depassements = new List<MessageCalcul>();
        await AvertirReceptionDepasseeAsync(db, document, type, depassements, ct);
        if (depassements.Count > 0)
            throw new ExceptionMetier(StatusCodes.Status403Forbidden, ErreursReception.DepasseeMagasinier,
                "Réception au-delà de la commande : demandez la validation", depassements);
    }

    /// <summary>
    /// Nature obligatoire sur les lignes de prix (éléments, ouvrages et composantes), hors écart d'arrondi : exigée à la
    /// validation. Réplique de controlesValidation (client/src/calcul/controles-btp.js).
    /// </summary>
    public override void ControlerValidation(EntreeDocument<DocumentBtp, DocumentLigneBtp> entree, List<MessageCalcul> erreurs)
    {
        foreach (var l in entree.Lignes.Where(l => TL.EstChiffree(l) && !l.LigIsEcartArrondi && l.LigNatId is null))
            erreurs.Add(new MessageCalcul(l.LigId, "NATURE_OBLIGATOIRE", "Nature obligatoire sur une ligne de prix"));
    }

    /// <summary>
    /// Commande client : un marché est obligatoire pour la valider (créé ou choisi par l'utilisateur), sauf la commande
    /// intermédiaire d'un devis facturé directement (CONCEPTION-ACHATS-MARCHES.md, Q16 et 13.1) ; unités des lignes.
    /// </summary>
    public override async Task ControlerValidationAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        List<MessageCalcul> erreurs, CancellationToken ct)
    {
        // Unités des lignes transformées et des articles gérés en stock (garde-fou, lot 0 du module Rentabilité).
        await UnitesLignesBtp.ControlerAsync(db, document, type, erreurs, ct);
        await RefuserReceptionDepasseeAsync(db, document, type, ct);
        if (type.TydFamille == "E")
        {
            await ControlerOrdreAsync(db, document, erreurs, ct);
            return;
        }
        if (type.TydCode == TypesDocument.VCommande && !document.Document.EntIntermediaire && document.Document.EntMarcheId is null)
        {
            erreurs.Add(new MessageCalcul(null, "MARCHE_OBLIGATOIRE", "Marché à créer ou à choisir avant de valider la commande"));
        }
        // Commande de sous-traitance : marché de sous-traitance obligatoire (ST2) ; sens et sous-traitant contrôlés ensuite.
        if (type.TydCode == TypesDocument.TCommande && document.Document.EntMarcheId is null)
        {
            erreurs.Add(new MessageCalcul(null, "MARCHE_ST_OBLIGATOIRE", "Marché de sous-traitance à créer ou à choisir avant de valider la commande"));
        }
        // Commande fournisseur : adresse de livraison obligatoire (chantier rattaché : reprise à la validation).
        if (type.TydCode == TypesDocument.ACommande && document.Document.EntAdresseLivraison is null && document.Document.EntChantierId is null)
        {
            erreurs.Add(new MessageCalcul(null, "ADRESSE_LIVRAISON", "Commande fournisseur : adresse de livraison à choisir (chantier, dépôt, retrait au comptoir ou saisie libre)"));
        }
        // Stock : date du mouvement, lieux des entrées, sorties et transferts (module Stock, S9, S10).
        MouvementsStockBtp.Controler(document.Document, type, erreurs);
        await MouvementsStockBtp.ControlerLotsAsync(db, document.Lignes, type, erreurs, ct);
        await MouvementsStockBtp.ControlerGestionAsync(db, document.Lignes, type, erreurs, ct);
        await MouvementsStockBtp.ControlerSortiesAsync(db, document.Document, document.Lignes, type, Http?.HttpContext, erreurs, ct);
        await ControlerAvancementNumerote(db, document, type, erreurs, ct);
        await ControlerProductionMois(db, document, type, erreurs, ct);
        await ControlerNumeroSituation(db, document, type, erreurs, ct);
        // Facturation électronique (lot 24, Q5) : complétude bloquante pour un tiers B2B / B2G, sauf droit FORCER.
        var requete = Http?.HttpContext;
        await EnvoiFactureBtp.ControlerAsync((LogiBtpContext)db, document.Document.EntId, type, requete is null ? null : Utilisateur.Depuis(requete),
            requete?.RequestServices.GetService<IDroits>(), erreurs, ct);
    }

    /// <summary>
    /// Situation de production (R7) : une par marché et par mois ; une autre situation de production valable du même
    /// marché datée du même mois (hors indices du même document) refuse la validation.
    /// </summary>
    private static async Task ControlerProductionMois(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        List<MessageCalcul> erreurs, CancellationToken ct)
    {
        var d = document.Document;
        if (type.TydAvancement != TypesAvancement.Production || d.EntMarcheId is not int marche) return;
        var debut = new DateOnly(d.EntDate.Year, d.EntDate.Month, 1);
        var autre = await db.Database.SqlQuery<string?>($"""
            SELECT x.ent_numero AS "Value" FROM document x
            WHERE x.ent_marche_id = {marche} AND x.ent_tyd_id = {type.TydId} AND x.ent_id <> {d.EntId}
              AND x.ent_groupe_id IS DISTINCT FROM (SELECT g.ent_groupe_id FROM document g WHERE g.ent_id = {d.EntId}) AND f_document_valable(x.ent_id, FALSE)
              AND x.ent_date >= {debut} AND x.ent_date < {debut.AddMonths(1)}
            LIMIT 1
            """).ToListAsync(ct);
        if (autre.Count > 0)
        {
            erreurs.Add(new MessageCalcul(null, "PRODUCTION_MOIS",
                $"Une situation de production du marché est déjà validée pour {debut:MM/yyyy} ({autre[0]}) : révisez-la plutôt que d'en valider une autre"));
        }
    }

    /// <summary>Quantités des liens de transformation converties dans l'unité de la ligne d'origine (UnitesLignesBtp).</summary>
    public override async Task ApresRecalculLiensAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, long entId, CancellationToken ct)
    {
        await UnitesLignesBtp.ConvertirLiensAsync(db, entId, ct);
        await ReceptionsFactureesBtp.RepartirAsync(db, entId, ct);
    }

    public override Task ApresLiensNegatifsAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, long entId, CancellationToken ct) =>
        ReceptionsFactureesBtp.RepartirAsync(db, entId, ct);

    /// <summary>
    /// Situation (S, D) validée avec un numéro saisi (reprise d'un autre logiciel) : refusée si une autre pièce valable du
    /// même type sur le marché le porte déjà (campagne T1223a, lot 6 ; le numéro d'un brouillon est donné à la validation).
    /// </summary>
    public static async Task ControlerNumeroSituation(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        List<MessageCalcul> erreurs, CancellationToken ct)
    {
        var d = document.Document;
        if (d.EntRangAvancement is not int rang || d.EntMarcheId is not int marche || !TypesAvancement.EstSituation(type.TydAvancement)) return;
        var groupe = d.EntGroupeId ?? -d.EntId;
        var avancement = type.TydAvancement!;
        var pris = await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM document x JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id
                           WHERE x.ent_marche_id = {marche} AND x.ent_id <> {d.EntId} AND coalesce(x.ent_groupe_id, -x.ent_id) <> {groupe}
                             AND tx.tyd_avancement = {avancement} AND x.ent_rang_avancement = {rang}
                             AND f_document_valable(x.ent_id, FALSE)) AS "Value"
            """).FirstAsync(ct);
        if (pris) erreurs.Add(new MessageCalcul(null, ErreursAvancement.NumeroSituationPris,
            $"Le numéro de situation {rang} est déjà pris sur ce marché : videz-le pour prendre le suivant à la validation"));
    }

    /// <summary>
    /// Facture d'avancement d'un marché : refusée tant qu'une facture d'avancement créée avant elle dans le même marché
    /// n'a pas son numéro comptable, quel que soit son statut (chronologie sans trou) ; les factures à 0 sont ignorées.
    /// Pas de forçage : l'utilisateur numérote d'abord l'autre facture (changement de numéro).
    /// </summary>
    private static async Task ControlerAvancementNumerote(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        List<MessageCalcul> erreurs, CancellationToken ct)
    {
        var d = document.Document;
        // Facture de sous-traitance reçue (ST8, ST10) : le total ventilé sur les lignes doit retrouver le HT de la facture.
        if (type.TydCode == TypesDocument.TFactureAvt && d.EntStSaisie == "RECUE")
        {
            var tolerance = decimal.TryParse(await Regle(db, "ECART_FACTURE_RECUE", type.TydId, ct), System.Globalization.NumberStyles.Number,
                System.Globalization.CultureInfo.InvariantCulture, out var t) ? t : 1m;
            if (d.EntStRecuHt is null) erreurs.Add(new MessageCalcul(null, "ST_FACTURE_RECUE", "Facture reçue : montant HT de la facture du sous-traitant à saisir"));
            else if (tolerance >= 0 && Math.Abs(document.Document.EntTotalHt - d.EntStRecuHt.Value) > tolerance)
            {
                erreurs.Add(new MessageCalcul(null, "ST_ECART_FACTURE",
                    $"Facture reçue : {Euros(d.EntStRecuHt.Value)} HT saisis, {Euros(document.Document.EntTotalHt)} ventilés sur les lignes (« Ventiler au prorata »)"));
            }
            // TVA et TTC reçus (B1226B-N9) : une TVA facturée en autoliquidation passait sans alerte.
            else if (tolerance >= 0)
            {
                var autoliquidee = document.Document.EntTotalTva == 0 && d.EntStRecuTva is > 0;
                if (d.EntStRecuTva is decimal tva && Math.Abs(tva - document.Document.EntTotalTva) > tolerance)
                    erreurs.Add(new MessageCalcul(null, "ST_ECART_TVA", $"Facture reçue : {Euros(tva)} de TVA saisis, {Euros(document.Document.EntTotalTva)} attendus"
                        + (autoliquidee ? " (autoliquidation : le sous-traitant facture sans TVA, demandez-lui une facture corrigée)" : "")));
                else if (d.EntStRecuTtc is decimal ttc && Math.Abs(ttc - document.Document.EntTotalTtc) > tolerance)
                    erreurs.Add(new MessageCalcul(null, "ST_ECART_TTC", $"Facture reçue : {Euros(ttc)} TTC saisis, {Euros(document.Document.EntTotalTtc)} attendus"));
            }
        }
        // Pièces exigées du sous-traitant (module Sous-traitance, ST13) : commande et facture de sous-traitance.
        await SpecialisationSousTraitanceBtp.ControlerPiecesAsync(Http?.HttpContext?.RequestServices, type.TydCode, d.EntMarcheId, erreurs, ct);
        if (type.TydCode == TypesDocument.TCommande && d.EntMarcheId is int mst)
        {
            var m = await db.Database.SqlQuery<string>($"SELECT mar_sens || ':' || coalesce(mar_tiers_id::text, '') AS \"Value\" FROM marche WHERE mar_id = {mst}").FirstOrDefaultAsync(ct);
            if (m is null || !m.StartsWith("ST:", StringComparison.Ordinal) || (d.EntTiersId is long t && m != $"ST:{t}"))
            {
                erreurs.Add(new MessageCalcul(null, "MARCHE_ST_SENS", "Le marché de la commande doit être un marché de sous-traitance de ce sous-traitant"));
            }
        }
        if (type.TydAvancement == "F" && d.EntMarcheId is int marche)
        {
            var groupe = d.EntGroupeId ?? -d.EntId;
            var sansNumero = await (from x in db.Documents.AsNoTracking()
                                    join t in db.TypesDocument.AsNoTracking() on x.EntTydId equals t.TydId
                                    where x.EntMarcheId == marche && t.TydAvancement == "F" && x.EntId < d.EntId && x.EntNumero == null
                                        && x.EntTotalHt != 0 && (x.EntGroupeId == null || x.EntGroupeId != groupe)
                                    orderby x.EntId
                                    select new { x.EntId, x.EntDate, x.EntObjet }).ToListAsync(ct);
            foreach (var x in sansNumero)
            {
                erreurs.Add(new MessageCalcul(null, "AVANCEMENT_NON_NUMEROTE",
                    $"La facture d'avancement du {x.EntDate:dd/MM/yyyy}{(string.IsNullOrEmpty(x.EntObjet) ? "" : $" « {x.EntObjet} »")} (document {x.EntId}), créée avant celle-ci dans le marché, n'a pas de numéro : numérotez-la d'abord"));
            }
            // Factures d'avancement validées dans l'ordre (T1225a, Q1) : une plus ancienne du marché encore en brouillon part
            // du même précédent ; validée après celle-ci, elle facturerait un avancement négatif.
            var brouillons = await db.Database.SqlQuery<string>($"""
                SELECT coalesce(x.ent_numero, x.ent_id::text) AS "Value" FROM document x
                JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id JOIN statut_document s ON s.std_id = x.ent_std_id
                WHERE x.ent_marche_id = {marche} AND tx.tyd_avancement = 'F' AND x.ent_id < {d.EntId} AND x.ent_is_reference
                  AND NOT x.ent_verrouille AND x.ent_total_ht <> 0 AND x.ent_numero IS NOT NULL
                  AND coalesce(x.ent_groupe_id, -x.ent_id) <> {groupe} AND s.std_code <> {StatutsDocument.Annule}
                ORDER BY x.ent_id
                """).ToListAsync(ct);
            if (brouillons.Count > 0)
            {
                erreurs.Add(new MessageCalcul(null, "AVANCEMENT_ORDRE",
                    $"Facture d'avancement plus ancienne du marché encore en brouillon ({string.Join(", ", brouillons)}) : validez-la (ou supprimez-la) d'abord, puis enregistrez celle-ci pour relire son précédent"));
            }
        }
        await ControlerMarchePublic(db, document, type, erreurs, ct);
    }

    /// <summary>Commande d'un marché public : référence externe (engagement) exigée si la règle REFERENCE_MARCHE_PUBLIC l'active (R12).</summary>
    private static async Task ControlerMarchePublic(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        List<MessageCalcul> erreurs, CancellationToken ct)
    {
        var d = document.Document;
        if (type.TydCode == TypesDocument.VCommande && d.EntMarcheId is int marche && string.IsNullOrWhiteSpace(d.EntReferenceExterne)
            && await Regle(db, "REFERENCE_MARCHE_PUBLIC", type.TydId, ct) == "true"
            && await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM marche WHERE mar_id = {marche} AND mar_nature = 'U'").FirstAsync(ct) > 0)
        {
            erreurs.Add(new MessageCalcul(null, "REFERENCE_MARCHE_PUBLIC", "Commande d'un marché public : référence externe (n° d'engagement) à saisir"));
        }
        await ControlerFraisAnnexes(db, document, type, erreurs, ct);
    }

    /// <summary>Valeur d'une règle des documents (texte JSON, null si non paramétrée : défaut du catalogue).</summary>
    private static async Task<string?> Regle(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, string code, int tydId, CancellationToken ct) =>
        (await db.Database.SqlQuery<string?>($"SELECT f_regle_document({code}, {tydId})::text AS \"Value\"").ToListAsync(ct)).FirstOrDefault();

    /// <summary>Montant à la française (l'API tourne sans globalisation) : 12 345,67 €.</summary>
    private static string Euros(decimal m) =>
        m.ToString("#,##0.00", System.Globalization.CultureInfo.InvariantCulture).Replace(',', ' ').Replace('.', ',') + " €";

    private static string Nombre(decimal n) => n.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture).Replace('.', ',');

    /// <summary>
    /// Réception au-delà de la commande (campagne T1223a, lot 11, Q18) : réception fournisseur, ou facture fournisseur
    /// reprise directement d'une commande, dont une ligne porte le reçu (pièces validées + cette ligne) au-delà de la
    /// quantité commandée, plus que le seuil de solde de la famille. Non bloquant.
    /// </summary>
    private static async Task AvertirReceptionDepasseeAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        List<MessageCalcul> avertissements, CancellationToken ct)
    {
        if (type.TydCode is not (TypesDocument.AReception or TypesDocument.AFacture)) return;
        if (Http?.HttpContext?.RequestServices.GetService<TransformationService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>>() is not { } transformations) return;
        var restes = await transformations.Restes(document.Document.EntId, ct);
        if (restes.Lignes.Count == 0) return;
        var sources = restes.Lignes.Select(r => r.SourceLigId).Distinct().ToArray();
        var commandes = (await db.Database.SqlQuery<long>($"""
            SELECT l.lig_id AS "Value" FROM document_ligne l JOIN document d ON d.ent_id = l.lig_ent_id JOIN type_document t ON t.tyd_id = d.ent_tyd_id
            WHERE l.lig_id = ANY({sources}) AND t.tyd_code = ANY({TypesDocument.Arc})
            """).ToListAsync(ct)).ToHashSet();
        avertissements.AddRange(ReceptionDepassee(restes, document.Lignes, commandes));
    }

    /// <summary>Écart de montant HT, en part du devis validé, sous lequel un autre devis en brouillon est réputé sa copie.</summary>
    public const decimal EcartCopie = 0.05m;

    /// <summary>
    /// Copie restée en brouillon (campagne T1223a, lot 14, Q20) : à la validation d'un devis, un autre devis en brouillon
    /// (non verrouillé, ni annulé ni remplacé) du même tiers et du même projet, d'un autre groupe d'indices, au montant HT
    /// à ± 5 % : sans doute une copie à supprimer ou à valider à la place. Non bloquant.
    /// </summary>
    private static async Task AvertirCopieEnBrouillonAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp d, TypeDocument type,
        List<MessageCalcul> avertissements, CancellationToken ct)
    {
        var copies = await CopiesEnBrouillonAsync(db, d, type, ct);
        if (copies.Count > 0)
            avertissements.Add(new MessageCalcul(null, AvertissementsGestion.CopieEnBrouillon,
                $"Autre devis en brouillon pour ce client et ce projet, de montant voisin : {string.Join(", ", copies)} (vérifiez lequel est à valider)"));
    }

    /// <summary>
    /// Avoir fournisseur saisi sans origine alors qu'un retour validé du même fournisseur n'est pas encore passé en avoir
    /// (T1225a, Q2) : le retour resterait « à facturer » et l'avoir ne se rapprocherait de rien.
    /// </summary>
    private static async Task AvertirAvoirSansOrigineAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp d, TypeDocument type,
        List<MessageCalcul> avertissements, CancellationToken ct)
    {
        var retours = await RetoursSansAvoirAsync(db, d, type, ct);
        if (retours.Count > 0)
            avertissements.Add(new MessageCalcul(null, AvertissementsGestion.AvoirSansOrigine,
                $"Avoir sans origine alors que des retours de ce fournisseur ne sont pas encore passés en avoir : {string.Join(", ", retours)} (transformez plutôt le retour en avoir)"));
        // Facture du fournisseur : retour en cours rappelé, l'avoir est attendu (B1226A-M26).
        if (type.TydCode == TypesDocument.AFacture && d.EntNatureAvoir is null && d.EntTiersId is not null
            && await RetoursEnAttenteAsync(db, d.EntTiersId.Value, ct) is { Count: > 0 } enCours)
            avertissements.Add(new MessageCalcul(null, AvertissementsGestion.RetourEnCours,
                $"Retour en cours chez ce fournisseur, avoir attendu : {string.Join(", ", enCours)}"));
    }

    /// <summary>
    /// Pièce comptable (factures, avoirs) d'un tiers sans compte auxiliaire de sa relation (client, fournisseur, sous-traitant
    /// qui hérite du fournisseur) : avertissement, l'export la refuserait sans le dire à la validation (B1226A-M42).
    /// </summary>
    private static async Task AvertirTiersSansCompteAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp d, TypeDocument type,
        List<MessageCalcul> avertissements, CancellationToken ct)
    {
        if (d.EntTiersId is not long tiers || !FamillesDocument.EstCommerciale(type.TydFamille)) return;
        var sansCompte = await db.Database.SqlQuery<bool>($"""
            SELECT coalesce(f_regle_document('PIECE_COMPTABLE', {type.TydId}) = 'true'::jsonb, FALSE)
               AND EXISTS (SELECT 1 FROM personne p WHERE p.per_id = {tiers}
                           AND nullif(trim(CASE {type.TydFamille} WHEN 'V' THEN p.per_cli_compte WHEN 'T' THEN coalesce(p.per_st_compte, p.per_fou_compte)
                                                 ELSE p.per_fou_compte END), '') IS NULL) AS "Value"
            """).FirstAsync(ct);
        if (sansCompte)
            avertissements.Add(new MessageCalcul(null, AvertissementsGestion.TiersSansCompte,
                "Tiers sans compte auxiliaire : à renseigner dans sa fiche (ou à générer depuis la Comptabilité) avant l'export"));
    }

    /// <summary>Numéros des retours validés du fournisseur de l'avoir <paramref name="d"/> jamais transformés, si l'avoir n'a pas d'origine.</summary>
    public static async Task<List<string>> RetoursSansAvoirAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp d, TypeDocument type, CancellationToken ct)
    {
        if (type.TydCode != TypesDocument.AAvoir || d.EntTiersId is null) return [];
        if (await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM document_lien WHERE lie_cible_ent_id = {d.EntId} AND lie_type = 'TRANSFORMATION'").FirstAsync(ct) > 0)
            return [];
        return await RetoursEnAttenteAsync(db, d.EntTiersId.Value, ct);
    }

    /// <summary>Numéros des retours validés du fournisseur jamais transformés (en avoir) par une pièce non annulée.</summary>
    public static async Task<List<string>> RetoursEnAttenteAsync(DbContext db, long tiers, CancellationToken ct)
    {
        return await db.Database.SqlQuery<string>($"""
            SELECT coalesce(x.ent_numero, '#' || x.ent_id) AS "Value"
            FROM document x JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id JOIN statut_document s ON s.std_id = x.ent_std_id
            WHERE tx.tyd_code = {TypesDocument.ARetour} AND x.ent_tiers_id = {tiers} AND x.ent_verrouille AND x.ent_is_reference
              AND s.std_code NOT IN ('ANNULE', 'REMPLACE')
              AND NOT EXISTS (SELECT 1 FROM document_lien l JOIN document c ON c.ent_id = l.lie_cible_ent_id
                              JOIN statut_document sc ON sc.std_id = c.ent_std_id
                              WHERE l.lie_source_ent_id = x.ent_id AND l.lie_type = 'TRANSFORMATION' AND sc.std_code <> 'ANNULE')
            ORDER BY x.ent_id
            """).ToListAsync(ct);
    }

    /// <summary>Transformation d'une source qui a déjà une suite en brouillon : la reprendre plutôt qu'en créer une seconde (B1226B).</summary>
    private static async Task AvertirSuiteEnBrouillonAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, long entId, List<MessageCalcul> avertissements, CancellationToken ct)
    {
        var suites = await db.Database.SqlQuery<string>($"""
            SELECT DISTINCT t.tyd_libelle || ' ' || coalesce(d.ent_numero, '#' || d.ent_id) AS "Value"
            FROM document_lien l JOIN document d ON d.ent_id = l.lie_cible_ent_id JOIN type_document t ON t.tyd_id = d.ent_tyd_id JOIN statut_document s ON s.std_id = d.ent_std_id
            WHERE l.lie_source_ent_id = {entId} AND l.lie_type = 'TRANSFORMATION' AND NOT d.ent_verrouille AND s.std_code NOT IN ('ANNULE', 'REMPLACE')
            ORDER BY 1
            """).ToListAsync(ct);
        if (suites.Count > 0)
            avertissements.Add(new MessageCalcul(null, AvertissementsGestion.SuiteEnBrouillon,
                $"Déjà créé depuis cette pièce et encore en brouillon : {string.Join(", ", suites)} (reprenez-le plutôt que d'en créer un second)"));
    }

    /// <summary>Numéros des autres devis en brouillon réputés copies de <paramref name="d"/> (voir AvertirCopieEnBrouillonAsync).</summary>
    public static async Task<List<string>> CopiesEnBrouillonAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp d, TypeDocument type, CancellationToken ct)
    {
        if (type.TydCode != TypesDocument.VDevis || d.EntTiersId is null) return [];
        var total = d.EntTotalHt;
        return await db.Database.SqlQuery<string>($"""
            SELECT coalesce(x.ent_numero, '#' || x.ent_id) AS "Value"
            FROM document x JOIN statut_document s ON s.std_id = x.ent_std_id
            WHERE x.ent_tyd_id = {type.TydId} AND x.ent_id <> {d.EntId} AND coalesce(x.ent_groupe_id, x.ent_id) <> {d.EntGroupeId ?? d.EntId}
              AND NOT x.ent_verrouille AND s.std_code NOT IN ('ANNULE', 'REMPLACE')
              AND x.ent_tiers_id = {d.EntTiersId} AND x.ent_projet_id IS NOT DISTINCT FROM {d.EntProjetId}::int
              AND abs(coalesce(x.ent_total_ht, 0) - {total}) <= abs({total}) * {EcartCopie}
            ORDER BY x.ent_id
            """).ToListAsync(ct);
    }

    /// <summary>Lignes reçues au-delà de leur ligne de commande (<paramref name="commandes"/>), au-delà du seuil de solde.</summary>
    public static IEnumerable<MessageCalcul> ReceptionDepassee(RestesDocument restes, IEnumerable<DocumentLigneBtp> lignes, IReadOnlySet<long> commandes)
    {
        var parId = lignes.ToDictionary(l => l.LigId);
        foreach (var r in restes.Lignes.Where(r => commandes.Contains(r.SourceLigId)))
        {
            if (!parId.TryGetValue(r.LigId, out var l)) continue;
            var recu = r.Autres - r.AutresBrouillons + (l.LigQteVendue ?? 0);
            var e = Soldes.Etat(r.QteParent, recu, r.Solde, restes.SeuilPct, restes.SeuilQte, false);
            var tolerance = Math.Max(restes.SeuilQte, Math.Abs(r.QteParent) * restes.SeuilPct / 100);
            if (e.Excedent > tolerance)
                yield return new MessageCalcul(l.LigId, AvertissementsGestion.ReceptionDepassee,
                    $"Ligne {l.LigNumerotation} : {Nombre(recu)} reçu(s) pour {Nombre(r.QteParent)} commandé(s), soit {Nombre(e.Excedent)} de plus que la commande");
        }
    }

    private static decimal? Seuil(IReadOnlyDictionary<string, System.Text.Json.Nodes.JsonNode?> regles, string code) =>
        regles.TryGetValue(code, out var v) && v is System.Text.Json.Nodes.JsonValue j && j.TryGetValue<decimal>(out var n) && n >= 0 ? n : null;

    /// <summary>
    /// Lignes vendues : lignes de prix hors composantes d'ouvrage, options et frais annexes. Le type de prix d'une tranche
    /// vaut pour tout son contenu : une ligne d'une tranche en option n'est pas vendue (T1223d, D11).
    /// </summary>
    public static List<DocumentLigneBtp> LignesVendues(IReadOnlyCollection<DocumentLigneBtp> lignes)
    {
        var parId = lignes.ToDictionary(l => l.LigId);
        bool Vendue(DocumentLigneBtp l)
        {
            if (l.LigTypePrix != "V") return false;
            for (var p = l.LigParentId; p is long id && parId.TryGetValue(id, out var parent); p = parent.LigParentId)
                if (parent.LigTylId == TL.Ouvrage || (parent.LigTypePrix ?? "V") != "V") return false;
            return true;
        }
        return [.. lignes.Where(l => TL.EstChiffree(l) && Vendue(l))];
    }

    /// <summary>
    /// Avertissements de gestion à la validation (CONCEPTION-REGLES-DOCUMENTS.md, lot 6) : remise au-delà du seuil (R13),
    /// marge nette sous le minimum (R14, devis et factures directes), encours client dépassé (R15), prix d'achat facturé
    /// différent de la commande (R16) ; client différent de celui du marché ou du chantier (ControlesEntete).
    /// </summary>
    public override async Task AvertissementsAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        IReadOnlyDictionary<string, System.Text.Json.Nodes.JsonNode?> regles, string action, List<MessageCalcul> avertissements, CancellationToken ct)
    {
        if (action == "TRANSFORMER") await AvertirSuiteEnBrouillonAsync(db, document.Document.EntId, avertissements, ct);
        if (action != "VALIDER") return;
        // Facturation électronique (lots 20 et 24) : tiers hors annuaire ou jamais vérifié, écarts passés par forçage.
        var requete = Http?.HttpContext;
        await EnvoiFactureBtp.AvertirAsync((LogiBtpContext)db, document.Document, type, requete is null ? null : Utilisateur.Depuis(requete),
            requete?.RequestServices.GetService<IDroits>(), avertissements, ct);
        // Lots et numéros de série (S24.2) : entrée d'un article suivi dont une partie reste sans lot.
        await MouvementsStockBtp.AvertirLotsAsync(db, document.Lignes, type, avertissements, ct);
        await MouvementsStockBtp.AvertirSortiesAsync(db, document.Document, document.Lignes, type, avertissements, ct);
        var d = document.Document;
        await AvertirTvaAutoliqueeAsync(db, document, type, avertissements, ct);
        await AvertirClientAsync(db, d, type, avertissements, ct);
        await SpecialisationSousTraitanceBtp.AvertirConformiteAsync(db, requete?.RequestServices, type, d, avertissements, ct);
        await AvertirReceptionDepasseeAsync(db, document, type, avertissements, ct);
        await ReceptionsFactureesBtp.AvertirAsync(db, d.EntId, d.EntTiersId, type, avertissements, ct);
        await AvertirCopieEnBrouillonAsync(db, d, type, avertissements, ct);
        await AvertirAvoirSansOrigineAsync(db, d, type, avertissements, ct);
        await AvertirTiersSansCompteAsync(db, d, type, avertissements, ct);
        var vendues = LignesVendues(document.Lignes);

        if (Seuil(regles, "REMISE_MAX") is decimal remiseMax)
        {
            foreach (var l in vendues.Where(l => (1 - l.LigCoefRemise) * 100 > remiseMax))
            {
                avertissements.Add(new MessageCalcul(l.LigId, "REMISE_MAX", $"Ligne {l.LigNumerotation} : remise de {Nombre((1 - l.LigCoefRemise) * 100)} % au-delà de {Nombre(remiseMax)} %"));
            }
            foreach (var p in document.Lignes.Where(l => l.LigTylId == TL.PiedHt && !l.LigPiedRetenue))
            {
                var pct = p.LigPiedMode switch
                {
                    "P" when p.LigPiedSens == -1 => p.LigPiedValeur ?? 0,
                    "C" => (1 - (p.LigPiedValeur ?? 1)) * 100,
                    _ => p.LigBaseCalcul is decimal b && b != 0 && p.LigMontantHt < 0 ? -(p.LigMontantHt ?? 0) / b * 100 : 0,
                };
                if (pct > remiseMax) avertissements.Add(new MessageCalcul(p.LigId, "REMISE_MAX", $"Remise de pied de {Nombre(pct)} % au-delà de {Nombre(remiseMax)} %"));
            }
        }

        // Marge nette (onglet Analyse, règle répliquée MargeNette) ; factures : directes seulement.
        if (Seuil(regles, "MARGE_MIN") is decimal margeMin
            && await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM document_lien WHERE lie_cible_ent_id = {d.EntId} AND lie_type = 'TRANSFORMATION'").FirstAsync(ct) == 0)
        {
            if (MargeNette.Calculer(document.Lignes).Taux * 100 is decimal taux && taux < margeMin)
            {
                avertissements.Add(new MessageCalcul(null, "MARGE_MIN", $"Marge nette de {Nombre(taux)} % sous le minimum de {Nombre(margeMin)} %"));
            }
        }

        // Encours du client : échéances non réglées des pièces validées + commandes en cours + ce document (la fiche du tiers l'emporte).
        if (type.TydFamille == FamillesDocument.Vente && d.EntTiersId is long tiers && (type.TydCode == TypesDocument.VCommande || type.TydNumerotationContinue))
        {
            var plafond = (await db.Database.SqlQuery<decimal?>($"SELECT per_cli_encours_max AS \"Value\" FROM personne WHERE per_id = {tiers}").ToListAsync(ct)).FirstOrDefault()
                ?? Seuil(regles, "ENCOURS_CLIENT");
            if (plafond is decimal max && max >= 0)
            {
                var encours = await db.Database.SqlQuery<decimal>($"""
                    SELECT coalesce((SELECT sum(e.ech_montant * f_signe_reglement(x.ent_id) - coalesce((SELECT sum(p.poi_montant) FROM pointage p WHERE p.poi_echeance_id = e.ech_id), 0))
                                     FROM document_echeance e JOIN document x ON x.ent_id = e.ech_ent_id JOIN type_document t ON t.tyd_id = x.ent_tyd_id
                                     JOIN statut_document s ON s.std_id = x.ent_std_id
                                     WHERE x.ent_tiers_id = {tiers} AND t.tyd_famille = 'V' AND x.ent_verrouille AND s.std_code <> ALL({SqlBtp.StatutsHorsVigueur})), 0)
                         + coalesce((SELECT sum(x.ent_total_ttc) FROM document x JOIN type_document t ON t.tyd_id = x.ent_tyd_id
                                     JOIN statut_document s ON s.std_id = x.ent_std_id
                                     WHERE x.ent_tiers_id = {tiers} AND t.tyd_code = 'V_COMMANDE' AND x.ent_verrouille AND x.ent_id <> {d.EntId}
                                       AND s.std_code <> ALL({StatutsCommandeClose})), 0) AS "Value"
                    """).FirstAsync(ct);
                var total = encours + d.EntNetAPayer;
                if (total > max)
                {
                    avertissements.Add(new MessageCalcul(null, "ENCOURS_CLIENT", $"Encours du client de {Euros(total)} (ce document compris) au-delà du plafond de {Euros(max)}"));
                }
            }
        }

        // Facture fournisseur : prix unitaire différent de celui de la commande (ligne d'origine) au-delà du seuil.
        if (Seuil(regles, "PRIX_ACHAT_ECART") is decimal ecartMax && FamillesDocument.EstAchat(type.TydFamille))
        {
            var origines = vendues.Where(l => l.LigOrigineId is not null).Select(l => l.LigOrigineId!.Value).ToList();
            if (origines.Count > 0)
            {
                var prix = await db.Lignes.AsNoTracking().Where(l => origines.Contains(l.LigId))
                    .ToDictionaryAsync(l => l.LigId, l => l.LigPvRemise ?? l.LigPv ?? 0, ct);
                foreach (var l in vendues.Where(l => l.LigOrigineId is long o && prix.ContainsKey(o)))
                {
                    var avant = prix[l.LigOrigineId!.Value];
                    var maintenant = l.LigPvRemise ?? l.LigPv ?? 0;
                    if (avant != 0 && Math.Abs(maintenant - avant) / Math.Abs(avant) * 100 > ecartMax)
                    {
                        avertissements.Add(new MessageCalcul(l.LigId, "PRIX_ACHAT_ECART", $"Ligne {l.LigNumerotation} : prix {Euros(maintenant)} au lieu de {Euros(avant)} à la commande"));
                    }
                }
            }
        }
    }

    /// <summary>Client d'une pièce de vente différent de celui de son marché de vente, sinon de son chantier (réplique : controleClientEntete).</summary>
    private static async Task AvertirClientAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp d, TypeDocument type,
        List<MessageCalcul> avertissements, CancellationToken ct)
    {
        if (type.TydFamille != FamillesDocument.Vente || d.EntTiersId is null) return;
        var marche = d.EntMarcheId is int m ? (await db.Database.SqlQuery<MarcheEntete>(
            $"SELECT mar_code AS code, mar_libelle AS libelle, mar_sens AS sens, mar_tiers_id AS tiers_id FROM marche WHERE mar_id = {m}").ToListAsync(ct)).FirstOrDefault() : null;
        var chantier = d.EntChantierId is int c ? (await db.Database.SqlQuery<ChantierEntete>(
            $"SELECT cha_code AS code, cha_libelle AS libelle, cha_tiers_id AS tiers_id FROM chantier WHERE cha_id = {c}").ToListAsync(ct)).FirstOrDefault() : null;
        if (ControlesEntete.ClientDifferent(type.TydFamille, d.EntTiersId, marche, chantier) is { } ecart)
        {
            avertissements.Add(new MessageCalcul(null, ecart.Code, ecart.Message));
        }
    }

    /// <summary>
    /// Pièce d'achat d'un fournisseur intracommunautaire (Comptabilité active) : une ligne de prix dont la TVA n'est pas
    /// autoliquidée est signalée (avertissement non bloquant, numéros des lignes en cause).
    /// </summary>
    private static async Task AvertirTvaAutoliqueeAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        List<MessageCalcul> avertissements, CancellationToken ct)
    {
        if (document.Document.EntTiersId is not long tiers || type.TydFamille is not (FamillesDocument.Achat or FamillesDocument.SousTraitance)) return;
        var soumis = type.TydFamille == FamillesDocument.Achat
            ? (await db.Database.SqlQuery<bool>($"SELECT coalesce(per_fou_tva_intracom, FALSE) AS \"Value\" FROM personne WHERE per_id = {tiers}").ToListAsync(ct)).FirstOrDefault()
            : (await db.Database.SqlQuery<bool>($"SELECT coalesce(per_st_autoliquidation, FALSE) AS \"Value\" FROM personne WHERE per_id = {tiers}").ToListAsync(ct)).FirstOrDefault();
        if (!soumis) return;
        var categories = (await db.Database.SqlQuery<TauxCategorie>($"SELECT ttv_id AS id, ttv_categorie AS categorie FROM taux_tva").ToListAsync(ct)).ToDictionary(c => c.Id, c => c.Categorie);
        TvaAchatBtp.Avertir(type.TydFamille, soumis, true, document.Lignes, categories, avertissements);
        TvaAchatBtp.AvertirSousTraitant(type.TydFamille, soumis, document.Lignes, categories, avertissements);
    }

    private sealed record TauxCategorie(int Id, string Categorie);

    /// <summary>Frais annexes et coefficient de prorata réservés aux ventes (règle FRAIS_ANNEXES, P11 ; controlesValidation).</summary>
    private static async Task ControlerFraisAnnexes(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        List<MessageCalcul> erreurs, CancellationToken ct)
    {
        var regle = await db.Database.SqlQuery<string>($"SELECT coalesce(f_regle_document('FRAIS_ANNEXES', {type.TydId})::text, 'false') AS \"Value\"").FirstAsync(ct);
        if (regle == "true") return;
        foreach (var l in document.Lignes.Where(l => l.LigTypePrix == "F" || l.LigCoefProrata != 1))
        {
            erreurs.Add(new MessageCalcul(l.LigId, "FRAIS_ANNEXES_INTERDITS", "Frais annexes et prorata réservés aux ventes"));
        }
    }

    /// <summary>
    /// Montant de validation dépassé (module Droits, D12) : demande de validation = tâche du CRM (module actif) du service
    /// du document, sinon du type, sinon du premier service administratif, adressée par la chaîne de
    /// <see cref="DemandesValidationBtp"/> ; rattachée au document. Une tâche impossible à créer est journalisée sans changer le refus.
    /// </summary>
    public override async Task MontantDepasseAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, TypeDocument type,
        Utilisateur u, DepassementValidation depassement, CancellationToken ct)
    {
        var services = Http?.HttpContext?.RequestServices;
        if (services is null || !await services.GetRequiredService<ModulesSociete>().EstActifAsync(ModulesFacultatifs.Crm, ct)) return;
        var d = document.Document;
        try
        {
            var srv = d.EntSrvId ?? await db.Database.SqlQuery<int?>($"""
                SELECT COALESCE((SELECT tyd_srv_id FROM type_document WHERE tyd_id = {type.TydId}),
                    (SELECT srv_id FROM service WHERE srv_nature = 'ADMINISTRATIF' AND srv_actif ORDER BY srv_parent_id NULLS FIRST, srv_id LIMIT 1)) AS "Value"
                """).FirstOrDefaultAsync(ct);
            static string Euros(decimal v) => v.ToString("N2", System.Globalization.CultureInfo.GetCultureInfo("fr-FR"));
            var objet = $"Validation demandée : {type.TydLibelle} {d.EntNumero ?? d.EntId.ToString()} ({Euros(depassement.Montant)} € HT)";
            var message = depassement.Motif == "PIECE"
                ? $"<p>{System.Net.WebUtility.HtmlEncode(u.Code)} ne peut valider que {Euros(depassement.Limite.Piece)} € HT par pièce.</p>"
                : $"<p>Cumul validé par {System.Net.WebUtility.HtmlEncode(u.Code)} pour ce tiers sur {depassement.Limite.Jours} jours : {Euros(depassement.Cumul + depassement.Montant)} € HT pour une limite de {Euros(depassement.Limite.Cumul)} €.</p>";
            await DemandesValidationBtp.CreerAsync(db, services, type, d.EntGroupeId ?? d.EntId, srv, objet, message, u, ct);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            services.GetRequiredService<ILoggerFactory>().CreateLogger("Droits").LogWarning(e, "Demande de validation non créée pour le document {Document}", d.EntId);
        }
    }

    /// <summary>
    /// Clôture des demandes de validation (campagne T1223a, lot 7, Q14) : les notes du CRM de type
    /// <see cref="TypesNote.Validation"/> encore ouvertes et liées au groupe d'indices de la pièce passent à
    /// <see cref="LogiBTP.Crm.EtatNote.Termine"/> ; le déclencheur de la note écrit l'état dans son historique, au nom du
    /// valideur, et leurs notifications à traiter sont marquées traitées (campagne T1223c, lot 14). Dans la transaction de
    /// la validation ; module CRM inactif : rien.
    /// </summary>
    public static async Task<int> CloreDemandesValidationAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, long entId, string par, CancellationToken ct,
        ServiceNotification? notifications = null) =>
        await NotificationsTraiteesAsync(await db.Database.SqlQuery<long>($"""
            UPDATE crm_note n SET not_etat = {LogiBTP.Crm.EtatNote.Termine}, not_maj_par = {par}, not_maj_le = now()
            FROM crm_type_note t
            WHERE f_module_actif('crm') AND t.tno_id = n.not_tno_id AND t.tno_code = {TypesNote.Validation}
              AND n.not_etat <> ALL({LogiBTP.Crm.ReglesNote.EtatsClos})
              AND EXISTS (SELECT 1 FROM crm_note_lien l JOIN document d ON l.nli_id_element = COALESCE(d.ent_groupe_id, d.ent_id)::text
                          WHERE l.nli_not_id = n.not_id AND l.nli_type_element = 'document' AND d.ent_id = {entId})
            RETURNING n.not_id AS "Value"
            """).ToListAsync(ct), notifications, ct);

    /// <summary>
    /// Demandes de validation d'une pièce supprimée (campagne T1223c, lot 11, Q11) : closes comme à la validation, avec une
    /// ligne d'historique « pièce supprimée par … ». Les liens visent le groupe d'indices : la demande reste ouverte tant
    /// qu'un autre indice du groupe, encore en vigueur, attend sa validation. Dans la transaction de la suppression.
    /// </summary>
    public static async Task<int> CloreDemandesPieceSupprimeeAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, long groupe, string piece, string par, CancellationToken ct,
        ServiceNotification? notifications = null) =>
        await NotificationsTraiteesAsync(await db.Database.SqlQuery<long>($"""
            WITH closes AS (
                UPDATE crm_note n SET not_etat = {LogiBTP.Crm.EtatNote.Termine}, not_maj_par = {par}, not_maj_le = now()
                FROM crm_type_note t
                WHERE f_module_actif('crm') AND t.tno_id = n.not_tno_id AND t.tno_code = {TypesNote.Validation}
                  AND n.not_etat <> ALL({LogiBTP.Crm.ReglesNote.EtatsClos})
                  AND EXISTS (SELECT 1 FROM crm_note_lien l WHERE l.nli_not_id = n.not_id AND l.nli_type_element = 'document' AND l.nli_id_element = {groupe.ToString()})
                  AND NOT EXISTS (SELECT 1 FROM document d JOIN statut_document s ON s.std_id = d.ent_std_id
                                  WHERE COALESCE(d.ent_groupe_id, d.ent_id) = {groupe} AND NOT d.ent_verrouille AND s.std_code NOT IN ('ANNULE', 'REMPLACE'))
                RETURNING n.not_id)
            INSERT INTO crm_note_historique (nhi_not_id, nhi_quoi, nhi_avant, nhi_par)
            SELECT not_id, {HistoriqueNote.Suppression}, {piece}, {par} FROM closes
            RETURNING nhi_not_id AS "Value"
            """).ToListAsync(ct), notifications, ct);

    /// <summary>Notifications des notes closes marquées traitées pour tous leurs destinataires ; renvoie le nombre de notes.</summary>
    private static async Task<int> NotificationsTraiteesAsync(List<long> notes, ServiceNotification? notifications, CancellationToken ct)
    {
        if (notifications is not null)
            foreach (var note in notes) await notifications.MarquerElementTraiteAsync("crm", "crm_note", note.ToString(), ct);
        return notes.Count;
    }

    private static ServiceNotification? Notifications => Http?.HttpContext?.RequestServices.GetService<ServiceNotification>();


    /// <summary>Ordre créé par une transformation et à valider par un autre : demande de validation (campagne T1223d, plan 1, lot 3).</summary>
    public override async Task ApresTransformationAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, long entId, TypeDocument type, Utilisateur u, CancellationToken ct)
    {
        // Service porteur : celui du type d'ordre (db/208), sinon celui de l'ordre d'origine (S11-1).
        if (type.TydFamille == FamillesDocument.Execution)
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE document c SET ent_srv_id = s.ent_srv_id FROM document_lien l JOIN document s ON s.ent_id = l.lie_source_ent_id
                WHERE c.ent_id = {entId} AND c.ent_srv_id IS NULL AND l.lie_cible_ent_id = c.ent_id AND l.lie_type = 'TRANSFORMATION' AND s.ent_srv_id IS NOT NULL
                """, ct);
        if (Http?.HttpContext?.RequestServices is { } services) await DemandesValidationBtp.ApresTransformationAsync(db, services, entId, type, u, ct);
        await ProjetObtenuAsync(db, entId, ct);
    }

    /// <summary>
    /// Devis accepté par le client (validation du tiers, ou source envoyée transformée, acceptée d'office) : son projet
    /// encore en chiffrage ou remis passe à « Obtenu », date de décision du jour si elle est vide (B1225B, M7, Q5).
    /// <paramref name="entId"/> : le devis lui-même, ou la pièce créée depuis lui.
    /// </summary>
    public static Task<int> ProjetObtenuAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, long entId, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE projet p SET prj_statut = 'OBTENU', prj_date_decision = coalesce(p.prj_date_decision, current_date)
            WHERE p.prj_statut IN ('EN_COURS', 'REMIS') AND p.prj_id IN (
              SELECT d.ent_projet_id FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id AND t.tyd_code = {TypesDocument.VDevis}
              WHERE d.ent_valide_tiers_le IS NOT NULL AND d.ent_projet_id IS NOT NULL
                AND (d.ent_id = {entId} OR d.ent_id IN (SELECT l.lie_source_ent_id FROM document_lien l WHERE l.lie_cible_ent_id = {entId})))
            """, ct);

    public override async Task ApresSuppressionAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp document, Utilisateur u, CancellationToken ct)
    {
        var type = await db.TypesDocument.AsNoTracking().FirstOrDefaultAsync(t => t.TydId == document.EntTydId, ct);
        await CloreDemandesPieceSupprimeeAsync(db, document.EntGroupeId ?? document.EntId, $"{type?.TydLibelle} {document.EntNumero ?? document.EntId.ToString()}".Trim(), u.Code, ct, Notifications);
    }

    /// <summary>Longueur des colonnes d'origine de l'historique (db/309).</summary>
    private const int LongueurOrigine = 100;

    /// <summary>Détail de l'historique : rattachements, rédacteur, livraison et accusé de réception en plus des champs du module.</summary>
    public override IReadOnlyList<string> ChampsHistorique { get; } =
    [
        .. ComparaisonVersions.ChampsEntete, "ent_projet_id", "ent_affaire_id", "ent_chantier_id", "ent_marche_id", "ent_redacteur_id",
        "ent_date_besoin", "ent_date_livraison", "ent_arc_numero", "ent_arc_date", "ent_arc_livraison",
        "ent_litige_le", "ent_litige_motif", "ent_litige_montant",
    ];

    /// <summary>Le litige suit la pièce d'un indice à l'autre (le paiement reste bloqué), jamais vers une autre pièce.</summary>
    public override void PreparerDuplication(DocumentBtp source, DocumentBtp copie)
    {
        if (copie.EntGroupeId is not null && copie.EntGroupeId == source.EntGroupeId && copie.EntTydId == source.EntTydId) return;
        copie.EntLitigeLe = null;
        copie.EntLitigePar = null;
        copie.EntLitigeMotif = null;
        copie.EntLitigeMontant = null;
    }

    public override async Task<string?> NomChampHistoriqueAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, string champ, long id, CancellationToken ct)
    {
        var sql = champ switch
        {
            "ent_tiers_id" => "SELECT per_raison_sociale AS \"Value\" FROM personne WHERE per_id = {0}",
            "ent_projet_id" => "SELECT concat_ws(' ', prj_code, prj_libelle) AS \"Value\" FROM projet WHERE prj_id = {0}",
            "ent_affaire_id" => "SELECT concat_ws(' ', aff_code, aff_libelle) AS \"Value\" FROM affaire WHERE aff_id = {0}",
            "ent_chantier_id" => "SELECT concat_ws(' ', cha_code, cha_libelle) AS \"Value\" FROM chantier WHERE cha_id = {0}",
            "ent_marche_id" => "SELECT concat_ws(' ', mar_code, mar_libelle) AS \"Value\" FROM marche WHERE mar_id = {0}",
            "ent_redacteur_id" => "SELECT concat_ws(' ', ind_prenom, ind_nom) AS \"Value\" FROM individu WHERE ind_id = {0}",
            _ => null,
        };
        return sql is null ? null : (await db.Database.SqlQueryRaw<string>(sql, id).ToListAsync(ct)).FirstOrDefault();
    }

    /// <summary>
    /// Origine des écritures (module MCP, lot 7, db/309) : action d'un agent IA (<see cref="Utilisateur.Agent"/>) marquée
    /// AGENT dans l'historique de la pièce, avec la délégation et le client de l'agent ; action humaine : colonnes vides.
    /// </summary>
    public override async Task ApresHistoriqueAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentHistorique historique, Utilisateur u, CancellationToken ct)
    {
        if (historique.HisAction == "VALIDATION_TIERS") await ProjetObtenuAsync(db, historique.HisEntId, ct);
        if (u.Agent is not { } agent) return;
        var origine = OrigineEcriture.Agent;
        var delegation = Tronquer(agent.Delegation);
        var client = Tronquer(agent.Client);
        await db.Database.ExecuteSqlAsync($"""
            UPDATE document_historique SET his_origine = {origine}, his_delegation = {delegation}, his_client = {client} WHERE his_id = {historique.HisId}
            """, ct);
    }

    /// <summary>
    /// Suppression sous jeton délégué (agent IA, lot 11 des compléments MCP) : seulement une pièce créée par un agent sans
    /// écriture humaine depuis (règle de la pastille, <see cref="OriginesHistoriqueBtp.CreeeParAgent"/>) ; sinon 409
    /// <see cref="ErreursMcpBtp.SuppressionAgent"/>, sans suppression. La garde est ici, dans le service de la route : un appel
    /// direct de <c>DELETE /api/documents/{id}</c> sous l'identité d'un agent y est soumis comme l'outil. Humain : inchangé.
    /// </summary>
    public override async Task AvantSuppressionAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp document, Utilisateur u, CancellationToken ct)
    {
        if (u.Agent is null) return;
        if (!OriginesHistoriqueBtp.CreeeParAgent(await OriginesHistoriqueBtp.LireLignesAsync(db.Database, document.EntId, ct)))
            throw ExceptionMetier.Conflit(ErreursMcpBtp.SuppressionAgent, "Pièce non créée par un agent ou reprise par un humain : suppression réservée à un humain (proposition possible)");
    }

    /// <summary>Pièce jamais enregistrée : retirée en la quittant seulement sans fichier de la GED ni note du CRM.</summary>
    public override async Task<bool> EstViergeAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp document, CancellationToken ct)
    {
        string[] ids = [document.EntId.ToString(), (document.EntGroupeId ?? document.EntId).ToString()];
        return !(await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM document_ged WHERE dge_type_element = 'document' AND dge_id_element = ANY({ids}))
                OR EXISTS (SELECT 1 FROM crm_note_lien WHERE nli_type_element = 'document' AND nli_id_element = ANY({ids})) AS "Value"
            """).ToListAsync(ct)).Single();
    }

    private static string? Tronquer(string? v) => v is { Length: > LongueurOrigine } ? v[..LongueurOrigine] : v;

    /// <summary>
    /// Validation : commande client inscrite à son marché (base ou avenant, montant recalculé, db/170) ; document
    /// d'avancement d'un marché : numéro de situation (Q29 : le suivant, sauf numéro saisi) et, pour une facture ou un
    /// avoir d'avancement, documents précédents déduits figés (13.7, document_deduction) ; facture reçue par la plateforme :
    /// Approuvée (205, <see cref="StatutsReceptionBtp"/>).
    /// </summary>
    /// <summary>Échéancier changé : « Payé » ne survit pas à une échéance qui redevient due, et inversement (B1227A).</summary>
    public override async Task ApresEcheancierAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, long entId, CancellationToken ct) =>
        await SpecialisationReglementBtp.EtatPaiementAsync(db, await db.Echeances.Where(e => e.EchEntId == entId).Select(e => e.EchId).ToArrayAsync(ct), ct);

    public override async Task ApresValidationAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, long entId, TypeDocument type, CancellationToken ct)
    {
        // Demandes de validation (CRM, campagne T1223a, lot 7) : terminées avec la validation de la pièce.
        await CloreDemandesValidationAsync(db, entId, Http?.HttpContext is { } hu ? Utilisateur.Depuis(hu).Code : "validation", ct, Notifications);
        // Ordre (module Exécution) : « à faire » dès sa transmission ; ordre d'exécution : budget planifié figé (E16).
        if (type.TydFamille == "E")
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE document SET ent_exe_etat = 'A_FAIRE' WHERE ent_id = {entId} AND ent_exe_etat IS NULL", ct);
            if (type.TydCode == TypesDocument.EOe) await ExecutionBtp.FigerBudgetAsync(db, entId, "validation", ct);
            return;
        }
        // Facture ou avoir reçu (module Facturation électronique, lots 13 et 14) : Approuvée (205) à la validation.
        if (type.TydCode is TypesDocument.AFacture or TypesDocument.TFactureAvt or TypesDocument.AAvoir && Http?.HttpContext?.RequestServices is { } requete)
        {
            await new StatutsReceptionBtp(requete, requete.GetRequiredService<ILoggerFactory>().CreateLogger<StatutsReceptionBtp>())
                .ApprouverAsync(entId, Utilisateur.Depuis(Http.HttpContext).Code, ct);
        }
        // Facture de sous-traitance (lot 15) : demande de paiement direct (224) déjà reçue → demande de paiement enregistrée.
        if (type.TydCode == TypesDocument.TFactureAvt)
            await PaiementDirectRecuBtp.ApresValidationAsync(db, entId, Http?.HttpContext is { } h ? Utilisateur.Depuis(h).Code : PaiementDirectRecuBtp.Auteur, ct);
        // Reçu d'acompte : pointé avec l'encaissement qu'il constate, s'il est seul de ce montant (B1227B-M9).
        if (type.TydCode == TypesDocument.VRecuAcompte) await SpecialisationReglementBtp.PointerRecuAsync(db, entId, ct);
        // Stock : mouvements des livraisons, réceptions, factures sans livraison et transferts (module Stock, § 4).
        await MouvementsStockBtp.EcrireAsync(db, entId, type, ct);
        // Lots sortis vers un chantier : leurs certificats matière y seront copiés (file traitée hors de la transaction, S24.6).
        if (MouvementsStockBtp.Concerne(type)) await LotsStockBtp.PlanifierCopiesAsync(db, entId, null, ct);
        // Numéros de série livrés sur un chantier client : équipements installés du module SAV (lot 4 du plan Stock).
        await EquipementsSavBtp.EcrireAsync(db, entId, type, ct);
        // Édition de la pièce validée produite par le serveur et rangée en GED (module Édition, Q15) ; pièce de vente à
        // numérotation continue (facture, avoir…) : au coffre-fort. Ligne de la file insérée dans la transaction.
        if (FamillesDocument.EstCommerciale(type.TydFamille))
        {
            var coffre = type.TydFamille == "V" && type.TydNumerotationContinue;
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"INSERT INTO edition_tache (ett_source, ett_id_element, ett_motif, ett_coffre, ett_demande_par) VALUES ('document', {entId.ToString()}, 'VALIDATION', {coffre}, 'validation')", ct);
        }
        // Facturation électronique (lot 24, Q23) : pièce d'un type émis inscrite à émettre (ou différée), traitée après la validation.
        await EnvoiFactureBtp.PlanifierAsync(db, entId, type, Http?.HttpContext is { } hc ? Utilisateur.Depuis(hc).Code : null, ct);
        if (type.TydCode is TypesDocument.VCommande or TypesDocument.TCommande) await db.Database.ExecuteSqlInterpolatedAsync($"SELECT f_marche_commande({entId})", ct);
        // Déductions d'acompte de la pièce (facture ou avoir d'avancement), relues sur ses lignes.
        if (type.TydAvancement == "F" || type.TydCode == TypesDocument.VAvoir) await Acomptes.Ecrire((LogiBtpContext)db, entId, ct);
        var doc = await db.Documents.AsNoTracking().FirstAsync(d => d.EntId == entId, ct);
        // Révision des prix du marché (lot G1) : détail par période figé (pièces d'avancement, facture de régularisation).
        if (doc.EntMarcheId is not null && (doc.EntAvtPresentation == "P" || type.TydCode == TypesDocument.VFacture)) await RevisionPrix.EcrireAsync(db, entId, ct);
        // Un avoir d'annulation reprend la pièce annulée (son numéro de situation) : ni numéro ni déduction.
        if (doc.EntAvtPresentation is null || doc.EntMarcheId is null || doc.EntNatureAvoir == "ANNULATION") return;
        await NumeroterAvancement(db, entId, ct);
        if (doc.EntAvtPresentation != "P") return;
        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM document_deduction WHERE ded_ent_id = {entId}", ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO document_deduction (ded_ent_id, ded_deduit_ent_id, ded_rang, ded_montant_ht, ded_montant_ttc)
            SELECT d.ent_id, x.ent_id, x.ent_rang_avancement, x.ent_total_ht, x.ent_total_ttc
            FROM document d
            JOIN document x ON x.ent_marche_id = d.ent_marche_id AND x.ent_id <> d.ent_id AND f_document_valable(x.ent_id, FALSE)
            JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id
            WHERE d.ent_id = {entId} AND (x.ent_avt_presentation = 'P' OR tx.tyd_avancement = 'R')
              AND (x.ent_rang_avancement IS NULL OR d.ent_rang_avancement IS NULL OR x.ent_rang_avancement < d.ent_rang_avancement)
            """, ct);
    }

    /// <summary>
    /// Numéro de situation (Q29) d'un document d'avancement du marché qui n'en a pas : le suivant des documents validés
    /// de même nature (situations de travaux de référence, situations de production, ou factures d'avancement et reprises) ;
    /// à la création depuis le marché et
    /// à la validation (un numéro saisi est gardé). Facture d'avancement : deux brouillons portent le même numéro, le second
    /// validé prend le suivant (T1223d, S9-5) ; pour une situation, un numéro déjà pris est refusé.
    /// </summary>
    public static async Task NumeroterAvancement(DbContext db, long entId, CancellationToken ct)
    {
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE document d SET ent_rang_avancement = 1 + coalesce((
                SELECT max(x.ent_rang_avancement) FROM document x
                JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id
                JOIN type_document td ON td.tyd_id = d.ent_tyd_id
                WHERE x.ent_marche_id = d.ent_marche_id AND x.ent_id <> d.ent_id AND f_document_valable(x.ent_id, FALSE)
                  AND CASE WHEN td.tyd_avancement IN ('S', 'D') THEN tx.tyd_avancement = td.tyd_avancement
                           ELSE x.ent_avt_presentation = 'P' OR tx.tyd_avancement = 'R' END), 0)
            WHERE d.ent_id = {entId} AND d.ent_avt_presentation IS NOT NULL AND d.ent_marche_id IS NOT NULL
              AND (d.ent_rang_avancement IS NULL OR EXISTS (
                SELECT 1 FROM type_document td, document x JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id
                WHERE td.tyd_id = d.ent_tyd_id AND td.tyd_avancement = 'F' AND tx.tyd_avancement = 'F' AND x.ent_marche_id = d.ent_marche_id
                  AND x.ent_rang_avancement = d.ent_rang_avancement AND x.ent_id <> d.ent_id
                  AND coalesce(x.ent_groupe_id, -x.ent_id) <> coalesce(d.ent_groupe_id, -d.ent_id) AND f_document_valable(x.ent_id, FALSE)))
            """, ct);
    }

    /// <summary>
    /// Brouillon de facture d'un marché : retenue de garantie et postes du pied global visibles avant la validation
    /// (campagne T1223c, lot 7), déductions d'acompte d'une facture d'avancement (T1223d, S10-1) : le net du brouillon est
    /// celui de la validation. Le modèle de pied des commandes n'est posé qu'à la validation.
    /// </summary>
    public override async Task<bool> CompleterBrouillonAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp brouillon,
        ResultatDocument<DocumentBtp, DocumentLigneBtp> calcul, TypeDocument type, CancellationToken ct)
    {
        var change = await PostesMarche.Portee(db, type, brouillon.Document, ct) is "G" && await PostesMarche.Appliquer(db, brouillon, "G", ct);
        if (AcomptesADeduire(type, brouillon.Document))
        {
            change |= await Acomptes.Appliquer((LogiBtpContext)db, brouillon, new DocumentCompletBtp { Document = calcul.Document, Lignes = calcul.Lignes }, ct);
            change |= await RetenueAvantAcompteAsync(db, brouillon, ct);
        }
        return change;
    }

    /// <summary>Retenue de garantie assise sur les travaux avant la déduction HT des acomptes (B1226B, Q1).</summary>
    private async Task<bool> RetenueAvantAcompteAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp d, CancellationToken ct)
    {
        var taux = await db.TauxTva.AsNoTracking().ToListAsync(ct);
        return await PostesMarche.RetenueAvantAcompteAsync(db, d, x => MoteurDevisBtp.Calculer((EntreeCalcul)CreerEntree(x, taux, new OptionsCalcul())), ct);
    }

    /// <summary>Facture d'avancement d'un marché, hors avoir : elle déduit les acomptes émis (Q12, 11.2).</summary>
    private static bool AcomptesADeduire(TypeDocument type, DocumentBtp d) => type.TydAvancement == "F" && d.EntMarcheId is not null && d.EntNatureAvoir is null;

    /// <summary>
    /// Pièce d'un marché : postes de pied du marché synchronisés avant le calcul de la validation (retenue de garantie et
    /// postes TTC des factures, modèle de pied des commandes ; CONCEPTION-MARCHES-REGLEMENTS.md, Q5 à Q9, 11.3).
    /// </summary>
    public override async Task CompleterValidationAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp saisie, TypeDocument type, CancellationToken ct)
    {
        if (await PostesMarche.Portee(db, type, saisie.Document, ct) is string portee) await PostesMarche.Appliquer(db, saisie, portee, ct);
        // Stock : le tiers est notre société (P6).
        if (type.TydFamille is FamillesDocument.Stock or FamillesDocument.Execution && saisie.Document.EntTiersId is null)
        {
            saisie.Document.EntTiersId = (await db.Database.SqlQuery<long?>($"SELECT per_id AS \"Value\" FROM personne WHERE per_societe_base LIMIT 1").ToListAsync(ct)).FirstOrDefault();
        }
        // Stock : date-heure du mouvement à la minute, l'instant de la validation si elle n'est pas saisie (S5, S10).
        if (MouvementsStockBtp.Concerne(type)) saisie.Document.EntDateMouvement = MouvementsStockBtp.Minute(saisie.Document.EntDateMouvement);
        // Ouvrage sans composante : devient un élément de nature Prestation (P20, P24) ; le total validé ne doit pas changer.
        var ouvrages = saisie.Lignes.Where(l => l.LigTylId == TL.Ouvrage && !saisie.Lignes.Any(c => c.LigParentId == l.LigId)).ToList();
        if (ouvrages.Count > 0)
        {
            var prestation = (await db.Database.SqlQuery<int?>($"SELECT nat_id AS \"Value\" FROM nature_element WHERE nat_code = 'PRE'").ToListAsync(ct)).FirstOrDefault();
            foreach (var l in ouvrages)
            {
                l.LigTylId = TL.Element;
                l.LigNatId = prestation ?? l.LigNatId;
            }
            totalAttendu.Value = saisie.Document.EntTotalHt;
        }
        // Coordonnées figées du client et du payeur : prises dans l'annuaire si l'entête n'en a pas encore.
        await ContactsDocument.Completer(db, saisie.Document, type.TydFamille, ct);
        // Adresse des travaux ou de livraison : celle du chantier si elle manque ; ventes : vidée si identique au client.
        await AdressesDocument.Completer(db, saisie.Document, type.TydFamille, ct);
        // Déductions des acomptes émis, confirmées (un autre brouillon a pu être validé depuis l'enregistrement).
        if (AcomptesADeduire(type, saisie.Document)) await Acomptes.Appliquer((LogiBtpContext)db, saisie, saisie, ct);
        // Révision des prix du marché (lot G1) : poste de la période et régularisation des périodes précédentes.
        await RevisionPrix.Appliquer(db, saisie, type, ct);
        // Sous-traitance : marché en autoliquidation, TVA autoliquidée sur les lignes de prix (CGI 283-2 nonies).
        await SpecialisationSousTraitanceBtp.AutoliquiderAsync(db, type, saisie, ct);
        // Retenue de garantie : base avant déduction des acomptes, une fois les postes HT et la TVA fixés (B1226B, Q1).
        if (AcomptesADeduire(type, saisie.Document)) await RetenueAvantAcompteAsync(db, saisie, ct);
        // Facture du solde du marché : écart d'arrondi de TVA absorbé (B1226A-M47, Q6), après tout ce qui change le TTC.
        if (type.TydAvancement == "F" && saisie.Document.EntMarcheId is not null)
        {
            var taux = await db.TauxTva.AsNoTracking().ToListAsync(ct);
            await SoldeMarche.AppliquerAsync(db, saisie, type, d => MoteurDevisBtp.Calculer((EntreeCalcul)CreerEntree(d, taux, new OptionsCalcul())), ct);
        }
    }

    /// <summary>
    /// Dévalidation : la nouvelle version remplace l'ancienne dans le marché (commande), les déductions des factures
    /// d'avancement, les acomptes (demande, pièce, déductions).
    /// </summary>
    public override async Task ReporterVersionAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, long ancien, long nouveau, IReadOnlyDictionary<long, long> lignes, CancellationToken ct)
    {
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE marche_document SET mdo_ent_id = {nouveau} WHERE mdo_ent_id = {ancien}", ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE marche SET mar_ent_id = {nouveau} WHERE mar_ent_id = {ancien}", ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE document_deduction SET ded_ent_id = {nouveau} WHERE ded_ent_id = {ancien}", ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE document_deduction SET ded_deduit_ent_id = {nouveau} WHERE ded_deduit_ent_id = {ancien}", ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE acompte_deduction SET acd_ent_id = {nouveau} WHERE acd_ent_id = {ancien}", ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE marche_acompte SET mac_demande_ent_id = {nouveau} WHERE mac_demande_ent_id = {ancien}", ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE marche_acompte SET mac_piece_ent_id = {nouveau} WHERE mac_piece_ent_id = {ancien}", ct);
        await RevisionPrix.ReporterVersionAsync(db, ancien, nouveau, ct);
        // Demande de nouvel indice (T1223d, Q10) : terminée par la dévalidation.
        await CloreDemandesValidationAsync(db, nouveau, Http?.HttpContext is { } h ? Utilisateur.Depuis(h).Code : "devalidation", ct, Notifications);
    }

    /// <summary>Délai de paiement (mêmes codes que les conditions de paiement) et mode de règlement du tiers (annuaire).</summary>
    /// <summary>
    /// Échéances à la commande et à la réception (B1228A, M8) : réception des travaux du marché ; pièce d'acompte, ou facture
    /// qui en déduit un (ligne système « A… » d'<see cref="Acomptes"/>).
    /// </summary>
    public override async Task<ContexteEcheancier> ContexteEcheancierAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp document, CancellationToken ct)
    {
        var x = await db.Database.SqlQuery<ContexteEcheancierSql>($"""
            SELECT (SELECT mar_date_reception FROM marche WHERE mar_id = {document.EntMarcheId}) AS reception,
                   coalesce((SELECT tyd_code = ANY({Acomptes.TypesPieces}) FROM type_document WHERE tyd_id = {document.EntTydId}), FALSE) AS acompte,
                   EXISTS (SELECT 1 FROM document_ligne WHERE lig_ent_id = {document.EntId} AND lig_proprietes->>'poste_marche' ~ '^A[0-9]+$') AS deduit
            """).FirstAsync(ct);
        return new ContexteEcheancier(x.Reception, x.Acompte ? PartsEcheancier.Commande : x.Deduit ? PartsEcheancier.Solde : null);
    }

    /// <summary>Devis créé pour un client connu : acompte de sa condition de règlement (B1228A, M9), modifiable ensuite.</summary>
    public override async Task PreparerCreationAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp document, TypeDocument type, CancellationToken ct)
    {
        if (type.TydCode != TypesDocument.VDevis || document.EntTiersId is null || document.EntAcompteSaisie is not null) return;
        if (await new EcheancierDocument<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>(db, this).AcompteAsync(document, type, ct) is not decimal pct) return;
        document.EntAcompteSaisie = Acomptes.Pourcentage;
        document.EntAcompteValeur = pct;
    }

    private sealed record ContexteEcheancierSql(DateOnly? Reception, bool Acompte, bool Deduit);

    public override async Task<ReglementTiers?> ReglementTiersAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentBtp document, CancellationToken ct)
    {
        if (document.EntTiersId is not long tiers) return null;
        // Règlement du tiers selon le sens de la pièce (db/229) : fournisseur pour les achats, client sinon ; à défaut le
        // couple commun de la fiche.
        var famille = await db.TypesDocument.Where(t => t.TydId == document.EntTydId).Select(t => t.TydFamille).FirstOrDefaultAsync(ct) ?? "V";
        var achat = FamillesDocument.EstAchat(famille);
        var v = await db.Database.SqlQuery<string>($"""
            SELECT coalesce(CASE WHEN {achat} THEN per_fou_delai_paiement ELSE per_cli_delai_paiement END, per_delai_paiement, '') || '|'
                || coalesce(CASE WHEN {achat} THEN per_fou_mode_reglement ELSE per_cli_mode_reglement END, per_mode_reglement, '') AS "Value"
            FROM personne WHERE per_id = {tiers}
            """).FirstOrDefaultAsync(ct);
        if (v is null) return null;
        var x = v.Split('|');
        return new ReglementTiers(x[0] == "" ? null : x[0], x[1] == "" ? null : x[1]);
    }

    public override void CopierEnteteSaisie(DocumentBtp cible, DocumentBtp saisie)
    {
        cible.EntModeCalculOuvrage = saisie.EntModeCalculOuvrage;
        cible.EntBibId = saisie.EntBibId;
        cible.EntProjetId = saisie.EntProjetId;
        cible.EntAffaireId = saisie.EntAffaireId;
        cible.EntChantierId = saisie.EntChantierId;
        cible.EntMarcheId = saisie.EntMarcheId;
        cible.EntIntervenants = saisie.EntIntervenants ?? cible.EntIntervenants;
        cible.EntRedacteurId = saisie.EntRedacteurId;
        // Coordonnées figées : remplacées seulement quand l'entête en porte (rechargées depuis l'annuaire).
        cible.EntContactClient = saisie.EntContactClient ?? cible.EntContactClient;
        cible.EntContactPayeur = saisie.EntContactPayeur ?? cible.EntContactPayeur;
        cible.EntFaLignes = saisie.EntFaLignes ?? "V";
        cible.EntFaMode = saisie.EntFaMode ?? "C";
        cible.EntStSaisie = saisie.EntStSaisie;
        cible.EntStRecuHt = saisie.EntStRecuHt;
        cible.EntStRecuTva = saisie.EntStRecuTva;
        cible.EntStRecuTtc = saisie.EntStRecuTtc;
        cible.EntDateMouvement = saisie.EntDateMouvement;
        cible.EntStkOrigineId = saisie.EntStkOrigineId;
        cible.EntStkDestinationId = saisie.EntStkDestinationId;
        cible.EntDateBesoin = saisie.EntDateBesoin;
        cible.EntDateLivraison = saisie.EntDateLivraison;
        cible.EntMoisRevision = saisie.EntMoisRevision is DateOnly m ? new DateOnly(m.Year, m.Month, 1) : null;
        cible.EntFeNature = saisie.EntFeNature is NaturesFe.Biens or NaturesFe.Services or NaturesFe.Mixte ? saisie.EntFeNature : null;
        cible.EntFeDiffere = saisie.EntFeDiffere;
    }

    /// <summary>Ventes : payeur et adresse des travaux identiques au client restent vides (lot F).</summary>
    public override void CopierEnteteSaisie(DocumentBtp cible, DocumentBtp saisie, TypeDocument type)
    {
        CopierEnteteSaisie(cible, saisie);
        Acomptes.CopierPrevu(cible, saisie, type.TydCode);
        // Payeur vidé dans la saisie (identique au client, ou retiré) : la copie « ?? » ne l'efface pas.
        if (saisie.EntContactPayeur is null && type.TydFamille == "V") cible.EntContactPayeur = null;
        AdressesDocument.ViderIdentiques(cible, type.TydFamille);
    }

    // ------------------------------------------------------------------ chargement

    public override async Task ChargerComplements(DocumentDbContext<DocumentBtp, DocumentLigneBtp> contexte, DocumentCompletBtp complet,
        IReadOnlyCollection<long> lignes, CancellationToken ct)
    {
        var db = (LogiBtpContext)contexte;
        var entId = complet.Document.EntId;
        // Métrés des lignes et métré du document (sans ligne, mtr_ent_id).
        complet.Metres = await db.Metres.AsNoTracking()
            .Where(m => (m.MtrLigId != null && lignes.Contains(m.MtrLigId.Value)) || (m.MtrLigId == null && m.MtrEntId == entId))
            .OrderBy(m => m.MtrId).ToListAsync(ct);
        complet.Variables = await db.Variables.AsNoTracking().Where(v => v.VarEntId == entId)
            .OrderBy(v => v.VarOrdre).ThenBy(v => v.VarId).ToListAsync(ct);
        complet.Ventilations = await db.VentilationsFrais.AsNoTracking().Where(v => v.VfrEntId == entId).OrderBy(v => v.VfrId).ToListAsync(ct);
        complet.VentilationsLignes = await db.VentilationsFraisLignes.AsNoTracking().Where(v => v.VflEntId == entId).OrderBy(v => v.VflId).ToListAsync(ct);
        complet.Transformee = await db.DocumentsLien.AnyAsync(l => l.LieCibleEntId == entId && l.LieType != "COPIE", ct);
        complet.Etat = await db.Database.SqlQuery<string?>($"SELECT etat AS \"Value\" FROM v_liste_documents WHERE id = {entId}").FirstOrDefaultAsync(ct);
        if (!complet.Document.EntVerrouille)
        {
            complet.ValidationDemandee = await db.Database.SqlQuery<DemandeValidationOuverte>($"""
                SELECT n.not_id AS note, n.not_cree_le AS le, coalesce(nullif(concat_ws(' ', i.ind_prenom, i.ind_nom), ''), s.srv_libelle) AS attend
                FROM crm_note n JOIN crm_type_note t ON t.tno_id = n.not_tno_id
                JOIN crm_note_lien l ON l.nli_not_id = n.not_id AND l.nli_type_element = 'document' AND l.nli_id_element = {(complet.Document.EntGroupeId ?? entId).ToString()}
                LEFT JOIN individu i ON i.ind_id = n.not_responsable_id LEFT JOIN service s ON s.srv_id = n.not_srv_id
                WHERE f_module_actif('crm') AND t.tno_code = {TypesNote.Validation} AND n.not_etat <> ALL({LogiBTP.Crm.ReglesNote.EtatsClos})
                ORDER BY n.not_id DESC LIMIT 1
                """).FirstOrDefaultAsync(ct);
        }
    }

    // ------------------------------------------------------------------ écriture

    /// <summary>lig_mtr_id peut viser un métré pas encore créé : renseigné après l'écriture des métrés.</summary>
    public override void PreparerLigneAEcrire(DocumentLigneBtp copie) => copie.LigMtrId = null;

    public override async Task EcrireComplements(DocumentDbContext<DocumentBtp, DocumentLigneBtp> contexte, long entId, DocumentCompletBtp r,
        Correspondances corr, CancellationToken ct)
    {
        var db = (LogiBtpContext)contexte;
        await EcrireMetres(db, entId, r, corr, ct);
        await EcrireVariables(db, entId, r, corr, ct);
        await EcrireVentilations(db, entId, r, corr, ct);
    }

    /// <summary>
    /// Clés de ventilation (une ligne supprimée garde sa clé, orpheline, jusqu'à la validation) puis détail calculé,
    /// réécrit à chaque enregistrement.
    /// </summary>
    private static async Task EcrireVentilations(LogiBtpContext db, long entId, DocumentCompletBtp r, Correspondances corr, CancellationToken ct)
    {
        var cVentilations = corr.Complement(ComplementVentilations);
        long? Ligne(long? id) => id is long v ? corr.Lignes.GetValueOrDefault(v, v) : null;
        var existantes = await db.VentilationsFrais.Where(v => v.VfrEntId == entId).ToDictionaryAsync(v => v.VfrId, ct);
        var nouvelles = new List<(long Temp, VentilationFrais Entite)>();
        foreach (var v in r.Ventilations)
        {
            var copie = JsonCalcul.Cloner(v);
            copie.VfrEntId = entId;
            copie.VfrSourceLigId = Ligne(v.VfrSourceLigId);
            copie.VfrLigId = Ligne(v.VfrLigId);
            if (existantes.Remove(v.VfrId, out var entite))
            {
                db.Entry(entite).CurrentValues.SetValues(copie);
                cVentilations[v.VfrId] = v.VfrId;
            }
            else
            {
                copie.VfrId = 0;
                db.VentilationsFrais.Add(copie);
                nouvelles.Add((v.VfrId, copie));
            }
        }
        db.VentilationsFrais.RemoveRange(existantes.Values);
        db.VentilationsFraisLignes.RemoveRange(await db.VentilationsFraisLignes.Where(v => v.VflEntId == entId).ToListAsync(ct));
        await db.SaveChangesAsync(ct);
        foreach (var (temp, e) in nouvelles) cVentilations[temp] = e.VfrId;

        foreach (var v in r.VentilationsLignes)
        {
            if (!corr.Lignes.TryGetValue(v.VflSourceLigId, out var source) || !corr.Lignes.TryGetValue(v.VflLigId, out var ligne)) continue;
            db.VentilationsFraisLignes.Add(new VentilationFraisLigne
            {
                VflEntId = entId, VflSourceLigId = source, VflLigId = ligne, VflMontant = v.VflMontant,
                VflVfrId = v.VflVfrId is long k && cVentilations.TryGetValue(k, out var k2) ? k2 : null,
            });
        }
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// Métrés des lignes (mtr_lig_id) et métré du document (sans ligne, mtr_ent_id = le document, un seul : le premier
    /// gardé). Un métré dont la ligne n'est pas écrite est retiré.
    /// </summary>
    private static async Task EcrireMetres(LogiBtpContext db, long entId, DocumentCompletBtp r, Correspondances corr, CancellationToken ct)
    {
        var ids = corr.Lignes;
        var cMetres = corr.Complement(ComplementMetres);
        var lignesDoc = ids.Values.ToList();
        var existants = await db.Metres
            .Where(m => (m.MtrLigId != null && lignesDoc.Contains(m.MtrLigId.Value)) || (m.MtrLigId == null && m.MtrEntId == entId))
            .ToDictionaryAsync(m => m.MtrId, ct);
        var nouveaux = new List<(long Temp, Metre Entite)>();
        var document = false;
        foreach (var m in r.Metres)
        {
            long? ligId = null;
            if (m.MtrLigId is long ml)
            {
                if (!ids.TryGetValue(ml, out var li)) continue;
                ligId = li;
            }
            else if (document) continue;
            else document = true;
            var copie = JsonCalcul.Cloner(m);
            copie.MtrLigId = ligId;
            copie.MtrEntId = ligId is null ? entId : null;
            if (existants.Remove(m.MtrId, out var entite))
            {
                db.Entry(entite).CurrentValues.SetValues(copie);
                cMetres[m.MtrId] = m.MtrId;
            }
            else
            {
                copie.MtrId = 0;
                db.Metres.Add(copie);
                nouveaux.Add((m.MtrId, copie));
            }
        }
        db.Metres.RemoveRange(existants.Values);
        await db.SaveChangesAsync(ct);
        foreach (var (temp, e) in nouveaux) cMetres[temp] = e.MtrId;

        foreach (var l in r.Lignes)
        {
            var e = await db.Lignes.FindAsync([ids[l.LigId]], ct);
            e!.LigMtrId = l.LigMtrId is long mt && cMetres.TryGetValue(mt, out var mt2) ? mt2 : null;
        }

        await db.SaveChangesAsync(ct);
    }

    private static async Task EcrireVariables(LogiBtpContext db, long entId, DocumentCompletBtp r, Correspondances corr, CancellationToken ct)
    {
        var cMetres = corr.Complement(ComplementMetres);
        var cVariables = corr.Complement(ComplementVariables);
        var existantes = await db.Variables.Where(v => v.VarEntId == entId).ToDictionaryAsync(v => v.VarId, ct);
        var nouvelles = new List<(long Temp, VariableDefinition Entite)>();
        foreach (var v in r.Variables)
        {
            if (v.VarLigId is long vl && !corr.Lignes.ContainsKey(vl)) continue;
            if (v.VarMtrId is long vm && !cMetres.ContainsKey(vm)) continue;
            var copie = JsonCalcul.Cloner(v);
            copie.VarEntId = entId;
            copie.VarLigId = v.VarLigId is long l ? corr.Lignes[l] : null;
            copie.VarMtrId = v.VarMtrId is long m ? cMetres[m] : null;
            if (existantes.Remove(v.VarId, out var entite))
            {
                db.Entry(entite).CurrentValues.SetValues(copie);
                cVariables[v.VarId] = v.VarId;
            }
            else
            {
                copie.VarId = 0;
                db.Variables.Add(copie);
                nouvelles.Add((v.VarId, copie));
            }
        }
        db.Variables.RemoveRange(existantes.Values);
        await db.SaveChangesAsync(ct);
        foreach (var (temp, e) in nouvelles) cVariables[temp] = e.VarId;
    }

    // ------------------------------------------------------------------ copies et transformations

    public override void RenumeroterComplements(DocumentCompletBtp d, IReadOnlyDictionary<long, long> lig, ref long n)
    {
        var mtr = new Dictionary<long, long>();
        foreach (var m in d.Metres) mtr[m.MtrId] = --n;
        static long? Map(IReadOnlyDictionary<long, long> t, long? id) => id is long v && t.TryGetValue(v, out var r) ? r : null;
        // Les lignes portent déjà leur nouvel ID ; seul lig_mtr_id reste à convertir.
        foreach (var l in d.Lignes) l.LigMtrId = Map(mtr, l.LigMtrId);
        foreach (var m in d.Metres)
        {
            m.MtrId = mtr[m.MtrId];
            m.MtrLigId = m.MtrLigId is long ml ? lig[ml] : null;
            m.MtrEntId = m.MtrLigId is null ? d.Document.EntId : null;
        }
        foreach (var v in d.Variables)
        {
            v.VarLigId = Map(lig, v.VarLigId);
            v.VarMtrId = Map(mtr, v.VarMtrId);
        }
        // Frais annexes : les clés suivent leurs lignes (une clé orpheline n'est pas copiée).
        var vfr = new Dictionary<long, long>();
        var cles = new List<VentilationFrais>();
        foreach (var v in d.Ventilations)
        {
            if (v.VfrSourceLigId is long s && !lig.ContainsKey(s)) continue;
            if (v.VfrCible == "LIGNE" && (v.VfrLigId is not long l || !lig.ContainsKey(l))) continue;
            vfr[v.VfrId] = --n;
            v.VfrId = vfr[v.VfrId];
            v.VfrSourceLigId = Map(lig, v.VfrSourceLigId);
            v.VfrLigId = Map(lig, v.VfrLigId);
            cles.Add(v);
        }
        d.Ventilations = cles;
        d.VentilationsLignes = d.VentilationsLignes.Where(v => lig.ContainsKey(v.VflSourceLigId) && lig.ContainsKey(v.VflLigId)).ToList();
        foreach (var v in d.VentilationsLignes)
        {
            v.VflSourceLigId = lig[v.VflSourceLigId];
            v.VflLigId = lig[v.VflLigId];
            v.VflVfrId = Map(vfr, v.VflVfrId);
        }
    }

    public override void FiltrerComplements(DocumentCompletBtp c, ISet<long> lignes)
    {
        // Le métré du document (sans ligne) suit toujours.
        c.Metres = c.Metres.Where(m => m.MtrLigId is not long ml || lignes.Contains(ml)).ToList();
        var mids = c.Metres.Select(m => m.MtrId).ToHashSet();
        c.Variables = c.Variables.Where(v => (v.VarLigId is null || lignes.Contains(v.VarLigId.Value))
            && (v.VarMtrId is null || mids.Contains(v.VarMtrId.Value))).ToList();
        foreach (var l in c.Lignes.Where(l => l.LigMtrId is long m && !mids.Contains(m))) l.LigMtrId = null;
        // Transformation : la ventilation est figée en clés de ligne (prix unitaires conservés, quantités transformées).
        c.VentilationsLignes = c.VentilationsLignes.Where(v => lignes.Contains(v.VflSourceLigId) && lignes.Contains(v.VflLigId)).ToList();
        c.Ventilations = FigerVentilation(c.VentilationsLignes, c.Lignes, c.Document.EntId);
    }

    /// <summary>Plusieurs sources : métrés, variables, clés et détail de ventilation mis bout à bout (identifiants distincts).</summary>
    public override void FusionnerComplements(DocumentCompletBtp cible, DocumentCompletBtp ajout)
    {
        cible.Metres.AddRange(ajout.Metres);
        cible.Variables.AddRange(ajout.Variables);
        cible.Ventilations.AddRange(ajout.Ventilations);
        cible.VentilationsLignes.AddRange(ajout.VentilationsLignes);
    }

    /// <summary>
    /// Contenu d'une source d'achat repris avec d'autres (facture de plusieurs livraisons) : chaque ligne garde son
    /// chantier, celui de la ligne sinon celui de la source (l'entête de la facture reste vide s'ils diffèrent, db/248).
    /// </summary>
    public override void PreparerContenuSource(DocumentCompletBtp contenu, DocumentBtp source, TypeDocument typeSource, TypeDocument typeCible)
    {
        if (source.EntChantierId is not int chantier || !FamillesDocument.EstAchat(typeCible.TydFamille)) return;
        foreach (var l in contenu.Lignes.Where(l => TL.EstChiffree(l) && l.LigChaId is null)) l.LigChaId = chantier;
    }

    /// <summary>
    /// Rôle du tiers d'une famille de documents : le client pour les ventes et les ordres d'exécution (ordres d'un marché
    /// de vente), le fournisseur ou le sous-traitant pour les achats et la sous-traitance, notre société pour le stock.
    /// </summary>
    private static string RoleTiers(string famille) => famille switch
    {
        FamillesDocument.Vente or FamillesDocument.Execution => "CLIENT",
        FamillesDocument.Achat or FamillesDocument.SousTraitance => "FOURNISSEUR",
        _ => famille,
    };

    /// <summary>
    /// Transformation vers une famille dont le tiers n'a pas le même rôle (demande d'achat ou ordre de sous-traitance d'un
    /// chantier vers une commande fournisseur, demande d'approvisionnement vers une réservation de stock…) : ni le tiers
    /// (le client de l'ordre n'est pas le fournisseur, et le tiers d'une transformation est ensuite figé), ni son annuaire,
    /// ni ses coordonnées figées, ni le marché de la source ne sont repris ; le chantier, l'affaire et le projet restent.
    /// </summary>
    /// <summary>Factures et avoirs reçus des fournisseurs et sous-traitants (référence externe = leur numéro).</summary>
    private static readonly string[] FacturesRecues = [TypesDocument.AFacture, TypesDocument.AFactureAvt, TypesDocument.AAvoir, TypesDocument.TFactureAvt, TypesDocument.TAvoir];

    public override void PreparerEnteteTransformee(DocumentBtp cible, TypeDocument typeSource, TypeDocument typeCible)
    {
        // Facture ou avoir reçu : la référence externe est le numéro de la pièce du fournisseur, à saisir ; celle de la
        // source (n° du BL, de la commande…) n'est pas reprise (B1225B, M19).
        if (FacturesRecues.Contains(typeCible.TydCode) && typeCible.TydCode != typeSource.TydCode) cible.EntReferenceExterne = null;
        // Ordre transmis à un ordre d'un autre type (fabrication → livraison…) : l'exécution de la source (service porteur,
        // responsable, état, motif, dates prévues) n'est pas reprise ; le service par défaut du type s'applique à la
        // création (db/208), les dates et l'état suivent ensuite les étapes du nouvel ordre.
        if (typeCible.TydFamille == FamillesDocument.Execution && typeCible.TydCode != typeSource.TydCode)
        {
            cible.EntSrvId = null;
            cible.EntResponsableId = null;
            cible.EntExeEtat = null;
            cible.EntExeMotifId = null;
            cible.EntExeCommentaire = null;
            cible.EntDebutPrevu = null;
            cible.EntFinPrevue = null;
        }
        // Acompte prévu : du devis à la commande seulement (B1226B, Q5).
        if (!Acomptes.TypesPrevu.Contains(typeCible.TydCode)) (cible.EntAcompteSaisie, cible.EntAcompteValeur) = (null, null);
        // Achat : le marché de vente n'est qu'une imputation ; facture d'avancement reçue sans lui, elle déduirait les
        // acomptes du client.
        if (typeCible.TydFamille == FamillesDocument.Achat && typeCible.TydAvancement is not null) cible.EntMarcheId = null;
        if (RoleTiers(typeSource.TydFamille) == RoleTiers(typeCible.TydFamille)) return;
        cible.EntTiersId = null;
        // Demande (ordre du chantier) commandée : le marché de la demande suit la commande fournisseur (B1225B-M20, Q8).
        if (!(typeSource.TydFamille == FamillesDocument.Execution && typeCible.TydFamille == FamillesDocument.Achat)) cible.EntMarcheId = null;
        cible.EntContactClient = null;
        cible.EntContactPayeur = null;
        cible.EntIntervenants = null;
    }

    /// <summary>
    /// Achat repris en partie (demande de prix de deux chantiers → une commande par chantier, T1223d, S8-3) : l'entête
    /// prend le chantier commun des lignes ; l'adresse de livraison d'un autre chantier n'est pas gardée.
    /// </summary>
    public override void PreparerEnteteLignes(DocumentBtp cible, IReadOnlyList<DocumentLigneBtp> reprises, TypeDocument typeCible)
    {
        if (!FamillesDocument.EstAchat(typeCible.TydFamille)) return;
        var chantiers = reprises.Select(l => l.LigChaId ?? cible.EntChantierId).Distinct().ToList();
        if (chantiers.Count != 1 || chantiers[0] is not int chantier || chantier == cible.EntChantierId) return;
        if (cible.EntChantierId is not null) cible.EntAdresseLivraison = null;
        cible.EntChantierId = chantier;
    }

    /// <summary>
    /// Document créé depuis plusieurs sources : un rattachement (projet, affaire, chantier, marché) n'est gardé que s'il
    /// est commun à toutes (une facture fournisseur peut couvrir plusieurs chantiers).
    /// </summary>
    public override void PreparerEntetePlusieurs(DocumentBtp cible, IReadOnlyList<DocumentBtp> sources)
    {
        static T? Commun<T>(IEnumerable<T?> v) where T : struct => v.Distinct().Count() == 1 ? v.First() : null;
        cible.EntProjetId = Commun(sources.Select(s => s.EntProjetId));
        cible.EntAffaireId = Commun(sources.Select(s => s.EntAffaireId));
        cible.EntChantierId = Commun(sources.Select(s => s.EntChantierId));
        cible.EntMarcheId = Commun(sources.Select(s => s.EntMarcheId));
    }

    /// <summary>
    /// Une commande client d'un marché ne se transforme pas seule en BL, situation ou facture d'avancement : ces
    /// documents se créent depuis le marché, avec toutes ses commandes (CONCEPTION-ACHATS-MARCHES.md, Q19).
    /// </summary>
    /// <summary>
    /// Ordre (famille E, module Exécution) : un seul chantier par ordre (E4), obligatoire ; les documents repris (sources
    /// des transformations) sont du même chantier.
    /// </summary>
    private static async Task ControlerOrdreAsync(DocumentDbContext<DocumentBtp, DocumentLigneBtp> db, DocumentCompletBtp document, List<MessageCalcul> erreurs, CancellationToken ct)
    {
        var d = document.Document;
        if (d.EntChantierId is null)
        {
            erreurs.Add(new MessageCalcul(null, "EXE_CHANTIER", "Chantier obligatoire : un ordre porte sur un seul chantier"));
            return;
        }
        var autres = await db.Database.SqlQuery<string>($"""
            SELECT coalesce(s.ent_numero, s.ent_id::text) AS "Value" FROM document_lien l JOIN document s ON s.ent_id = l.lie_source_ent_id
            WHERE l.lie_cible_ent_id = {d.EntId} AND l.lie_type = 'TRANSFORMATION' AND s.ent_chantier_id IS DISTINCT FROM {d.EntChantierId}
            """).ToListAsync(ct);
        if (autres.Count > 0)
        {
            erreurs.Add(new MessageCalcul(null, "EXE_CHANTIER_UNIQUE", $"Documents repris d'un autre chantier : {string.Join(", ", autres)} (un ordre ne couvre qu'un chantier)"));
        }
    }

    public override void ControlerTransformation(DocumentCompletBtp source, TypeDocument typeSource, TypeDocument typeCible, bool depuisPlusieurs)
    {
        // Type d'ordre désactivé (E39) : plus de nouvel ordre de ce type.
        if (!typeCible.TydActif) throw LogiBTP.Socle.Web.ExceptionMetier.Invalide("TYPE_INACTIF", $"{typeCible.TydLibelle} : type de document désactivé");
        if (!depuisPlusieurs && typeSource.TydCode == TypesDocument.VCommande && source.Document.EntMarcheId is not null
            && TypesDocument.DepuisMarche.Contains(typeCible.TydCode))
        {
            throw LogiBTP.Socle.Web.ExceptionMetier.Invalide("MARCHE_CREATION", "Commande d'un marché : créez ce document depuis la fiche du marché (toutes ses commandes)");
        }
    }

    public override bool EstLigneCalculee(DocumentLigneBtp l) => l.LigIsEcartArrondi;

    public override void AjusterLigneTransformee(DocumentLigneBtp l)
    {
        l.LigQteSource = "S";
        l.LigCoefPerte = 1;
    }
}
