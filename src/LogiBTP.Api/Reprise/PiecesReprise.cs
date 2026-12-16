using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Calcul;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Import;
using LogiBTP.Import.Reprise;
using LogiBTP.Metres;
using LogiBTP.Socle;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Reprise;

/// <summary>Ligne d'une pièce source traduite (pivot commun MDE / OPTIM, comme la ligne du devis neutre du module Import).</summary>
public sealed record LignePiece
{
    public required string Cle { get; init; }
    /// <summary>Clé de la ligne dans toute la source (ligne du marché citée par les situations), null si sans objet.</summary>
    public string? Reference { get; init; }
    public string? ParentCle { get; init; }
    /// <summary>Type de ligne (<see cref="TL"/>).</summary>
    public required short Type { get; init; }
    /// <summary>Composante d'ouvrage (quantité relative au parent, sauf <see cref="QteAbsolue"/>).</summary>
    public bool Composante { get; init; }
    public bool QteAbsolue { get; init; }
    public string? Code { get; init; }
    public string LibelleHtml { get; init; } = "";
    public bool NonEditee { get; init; }
    public decimal? Qte { get; init; }
    public short PrecisionQte { get; init; } = 2;
    public string? Unite { get; init; }
    public int? NatId { get; init; }
    public int? TvaId { get; init; }
    public decimal? Pa { get; init; }
    public decimal CoefFg { get; init; } = 1;
    public decimal CoefBenef { get; init; } = 1;
    public decimal CoefRemise { get; init; } = 1;
    /// <summary>PV unitaire de la source (null : vide ou nul).</summary>
    public decimal? PvUnitaire { get; init; }
    /// <summary>Prix fixé dans la source (PV imposé).</summary>
    public bool PvFixe { get; init; }
    /// <summary>Montant HT de la source (contrôle des lignes de prix hors composantes).</summary>
    public decimal? MontantHt { get; init; }
    /// <summary>Chantier de la ligne (achats : ventilation des coûts par les lignes, lot 12).</summary>
    public int? ChantierId { get; init; }
    /// <summary>Métré de la ligne, traduit en script (quantité issue du métré si son résultat retrouve <see cref="Qte"/>).</summary>
    public MetrePiece? Metre { get; init; }
    /// <summary>Données techniques de la ligne (m, m², m³, kg), lues par les métrés ({{lig_poids}}…).</summary>
    public decimal? Poids { get; init; }
    public decimal? Longueur { get; init; }
    public decimal? Largeur { get; init; }
    public decimal? Hauteur { get; init; }
    public decimal? Surface { get; init; }
    public decimal? Volume { get; init; }
}

/// <summary>Métré d'une ligne source traduit en script LogiBTP.</summary>
public sealed record MetrePiece(string? Libelle, string Script);

/// <summary>Variable du document ($$) reprise de la source (formule au format des définitions de variables).</summary>
public sealed record VariablePiece(string Nom, string Formule);

/// <summary>Pièce de vente source traduite.</summary>
public sealed record PieceSource
{
    /// <summary>Table et clé source (registre, document_origine).</summary>
    public required (string Table, string Cle) Origine { get; init; }
    public required string TypeDocument { get; init; }
    public string? Numero { get; init; }
    public required DateOnly Date { get; init; }
    public string? Objet { get; init; }
    public long? TiersPerId { get; init; }
    /// <summary>Adresse recopiée sur la pièce (nom, lignes, code postal, ville, pays ISO).</summary>
    public AdressePiece? Adresse { get; init; }
    /// <summary>Adresse de livraison (achats) ou des travaux, reprise en saisie libre (origine LIBRE), avec son contact sur place.</summary>
    public AdressePiece? AdresseLivraison { get; init; }
    public string? ContactLivraison { get; init; }
    public string? TelephoneLivraison { get; init; }
    public int? AffaireId { get; init; }
    public int? ChantierId { get; init; }
    /// <summary>Statut cible : BROUILLON, ENVOYE ou VALIDE (<see cref="PiecesReprise.Statut"/>).</summary>
    public required string Statut { get; init; }
    public bool Verrouille { get; init; }
    /// <summary>Clé source de la première version du groupe (versions d'un devis) ; null : la pièce est seule.</summary>
    public string? GroupeCle { get; init; }
    public bool Reference { get; init; } = true;
    public string? NotreReference { get; init; }
    public string? ReferenceExterne { get; init; }
    public short? ValiditeJours { get; init; }
    public string? TexteIntroHtml { get; init; }
    public string? TexteFinHtml { get; init; }
    public string? CpaCode { get; init; }
    public string? ModeReglement { get; init; }
    public decimal? TotalHt { get; init; }
    public decimal? TotalTtc { get; init; }
    public List<LignePiece> Lignes { get; init; } = [];
    /// <summary>Table source des lignes : chaque ligne reprise y est inscrite au registre par sa <see cref="LignePiece.Reference"/> (traçabilité des lignes).</summary>
    public string? TableLignes { get; init; }
    /// <summary>Variables du document ($$) lues par les métrés des lignes.</summary>
    public List<VariablePiece> Variables { get; init; } = [];
    /// <summary>Métré du document (sans ligne) : ses variables non locales sont publiées en $$ (récapitulatif MDE).</summary>
    public MetrePiece? MetreDocument { get; init; }
    /// <summary>Propriétés de l'entête (établissement d'origine…).</summary>
    public Dictionary<string, string> Proprietes { get; init; } = [];
    /// <summary>Avancement (situation, facture d'avancement) : lignes copiées du marché, <see cref="Lignes"/> ignorées.</summary>
    public AvancementSource? Avancement { get; init; }
}

/// <summary>
/// Avancement d'une pièce source (lot 11) : marché (pièce reprise au lot 10), avancement par ligne du marché ou global,
/// situation facturée (lien de transformation vers la facture d'avancement).
/// </summary>
public sealed record AvancementSource
{
    /// <summary>Pièce du marché (table et clé de son entête), sinon déduite des lignes citées.</summary>
    public (string Table, string Cle)? Marche { get; init; }
    /// <summary>Table d'entête des pièces dont les lignes sont citées (<see cref="LignePiece.Reference"/>).</summary>
    public required string TableLignes { get; init; }
    /// <summary>Seconde table où chercher une ligne citée absente de <see cref="TableLignes"/> (MDE : lignes du devis).</summary>
    public string? TableLignesRepli { get; init; }
    /// <summary>Avenants du marché après sa pièce de base (table et clé), dans l'ordre : leurs lignes suivent celles de la base.</summary>
    public List<(string Table, string Cle)> Avenants { get; init; } = [];
    /// <summary>Avancement global cumulé en % (eTypeAvancement C / S, ou situation sans ligne) : toutes les lignes du marché.</summary>
    public decimal? PctGlobal { get; init; }
    public List<LigneAvancement> Lignes { get; init; } = [];
    /// <summary>Situation source facturée par cette pièce (table et clé).</summary>
    public (string Table, string Cle)? Situation { get; init; }
}

/// <summary>Avancement d'une ligne : cumulé (montant ou %) ou de la période ; ligne sans marché reprise en ligne libre.</summary>
public sealed record LigneAvancement
{
    public string? LigneMarche { get; init; }
    public decimal? MontantCumul { get; init; }
    public decimal? MontantPeriode { get; init; }
    public decimal? PctCumul { get; init; }
    public string LibelleHtml { get; init; } = "";
    public int? TvaId { get; init; }
}

public sealed record AdressePiece(string? Nom, string? Lignes, string? CodePostal, string? Ville, string? Pays);

/// <summary>
/// Écriture des pièces de vente reprises (plan reprise-mde-optim, lot 10) : entête, lignes traduites calculées par
/// <see cref="MoteurDevisBtp"/> en mode bordereau (B : ouvrages et composantes au PV unitaire de la source, comme
/// l'import d'un devis OptimBTP), PV source imposé aux lignes dont le montant diffère (et à toutes les lignes de prix des
/// pièces verrouillées), ligne d'écart de reprise pour retrouver le total HT source (§ 10.1), TVA recalculée, origine
/// <c>document_origine</c>, compteurs repartant après le plus grand numéro repris (lot 4, R1).
/// </summary>
public sealed class PiecesReprise : IAsyncDisposable
{
    /// <summary>Statuts posés par la reprise.</summary>
    public static class Statut
    {
        public const string Brouillon = "BROUILLON";
        public const string Envoye = "ENVOYE";
        public const string Valide = "VALIDE";
        public const string Remplace = "REMPLACE";
        /// <summary>Situation facturée (lot 11).</summary>
        public const string Facture = "FACTURE";
    }

    /// <summary>Présentation d'un document d'avancement : C cumul (situation), P période (facture d'avancement).</summary>
    public static class Presentation
    {
        public const string Cumul = "C";
        public const string Periode = "P";
    }

    public const string TypeFactureAvancement = "F";
    public const string LienTransformation = "TRANSFORMATION";

    public const string TableDocument = "document";
    public const string LibelleEcart = "Écart de reprise";
    /// <summary>Origine d'une adresse saisie librement sur la pièce (AdressesDocument, structure/adresses.js).</summary>
    public const string OrigineLibre = "LIBRE";
    public const string TableLigne = "document_ligne";
    private const string FormatNumeros = """{"separateur":".","niveaux":[{"style":"1"}]}""";
    private const decimal Centime = 0.01m;

    private readonly ContexteReprise ctx;
    private readonly LogiBtpContext db;
    private readonly Dictionary<string, TypeDocument> types;
    private readonly Dictionary<(int, string), int> statuts;
    private readonly List<TauxTva> taux;
    private readonly int? natureOuvrage;
    private readonly int? natureEcart;
    private readonly Dictionary<(int Tyd, int Exercice), int> rangs = [];
    private readonly Dictionary<string, (long Id, int Versions)> groupes = new(StringComparer.Ordinal);
    /// <summary>Lignes reprises citées par les situations : (table d'entête, référence) → (document, ligne).</summary>
    private readonly Dictionary<(string Table, string Reference), (long Ent, long Lig)> lignesMarche = [];
    /// <summary>Cumul du dernier document d'avancement facturé, par ligne du marché (précédent des suivants).</summary>
    private readonly Dictionary<long, DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>.Precedent> precedents = [];

    private PiecesReprise(ContexteReprise ctx, LogiBtpContext db, Dictionary<string, TypeDocument> types, Dictionary<(int, string), int> statuts,
        List<TauxTva> taux, int? natureOuvrage, int? natureEcart)
    {
        this.ctx = ctx;
        this.db = db;
        this.types = types;
        this.statuts = statuts;
        this.taux = taux;
        this.natureOuvrage = natureOuvrage;
        this.natureEcart = natureEcart;
    }

    /// <summary>Contexte EF du cœur sur la connexion et la transaction du moteur de reprise.</summary>
    public static async Task<PiecesReprise> OuvrirAsync(ContexteReprise ctx, CancellationToken ct)
    {
        // Types de la base (ltree de lig_chemin) relus : la connexion a pu être ouverte avant leur création (base neuve).
        await ctx.Unite.Connexion.ReloadTypesAsync(ct);
        var options = new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(ctx.Unite.Connexion).UseSnakeCaseNamingConvention().Options;
        var db = new LogiBtpContext(options);
        if (ctx.Unite.Transaction is { } tx) await db.Database.UseTransactionAsync(tx, ct);
        var types = await db.TypesDocument.AsNoTracking().ToDictionaryAsync(t => t.TydCode, StringComparer.Ordinal, ct);
        var statuts = await db.StatutsDocument.AsNoTracking().ToDictionaryAsync(s => (s.StdTydId, s.StdCode), s => s.StdId, ct);
        var taux = await db.TauxTva.AsNoTracking().ToListAsync(ct);
        var natures = await SqlReprise.LireAsync(ctx.Unite, "SELECT nat_id, nat_code, coalesce(nat_rgn_code, '') FROM nature_element",
            r => (Id: r.GetInt32(0), Code: r.GetString(1), Rgn: r.GetString(2)), ct);
        int? Nature(params string[] codes) => codes.SelectMany(c => natures.Where(n => n.Code == c)).Select(n => (int?)n.Id).FirstOrDefault();
        return new PiecesReprise(ctx, db, types, statuts, taux, Nature("OUV", "PRE"), Nature("PRE", "OUV"));
    }

    public ValueTask DisposeAsync() => db.DisposeAsync();

    /// <summary>Type de pièce d'avancement (situation, facture d'avancement…) : repris au lot 11, avec son marché.</summary>
    public bool EstAvancement(string typeDocument) => types.TryGetValue(typeDocument, out var t) && t.TydAvancement is not null;

    /// <summary>Enregistrement EF : l'erreur de la base (contrainte…) remonte avec la pièce en cause.</summary>
    private async Task EnregistrerAsync(string emplacement, CancellationToken ct)
    {
        try
        {
            await ChronosReprise.MesurerAsync(PosteEntete, () => db.SaveChangesAsync(ct));
        }
        catch (DbUpdateException e) when (e.InnerException is { } cause)
        {
            throw new InvalidOperationException($"{emplacement} : {cause.Message}", e);
        }
    }

    /// <summary>Statut d'après un libellé d'état libre (OPTIM) : accepté → VALIDE, envoyé → ENVOYE, sinon brouillon.</summary>
    public static string StatutDe(string? libelle)
    {
        var n = Associations.Normaliser(libelle);
        bool A(params string[] mots) => mots.Any(m => n.Contains(m, StringComparison.Ordinal));
        return A("ACCEPT", "SIGNE", "COMMANDE", "GAGNE", "OBTENU", "VALIDE") ? Statut.Valide
            : A("ENVOY", "TRANSMI", "REMIS", "REFUS", "PERDU", "EDITE", "FACTURE") ? Statut.Envoye
            : Statut.Brouillon;
    }

    /// <summary>Indice d'une version (1 → A, 2 → B… ; 27 → AA).</summary>
    public static string Indice(int rang)
    {
        var s = "";
        for (var n = Math.Max(1, rang); n > 0; n = (n - 1) / 26) s = (char)('A' + (n - 1) % 26) + s;
        return s;
    }

    /// <summary>Rang final d'un numéro source (chiffres de fin), null sans chiffre.</summary>
    public static int? RangDe(string? numero)
    {
        if (string.IsNullOrWhiteSpace(numero)) return null;
        var fin = numero.Length;
        while (fin > 0 && !char.IsAsciiDigit(numero[fin - 1])) fin--;
        var debut = fin;
        while (debut > 0 && char.IsAsciiDigit(numero[debut - 1])) debut--;
        return fin > debut && int.TryParse(numero.AsSpan(debut, Math.Min(fin - debut, 9)), NumberStyles.None, CultureInfo.InvariantCulture, out var r) ? r : null;
    }

    /// <summary>Lignes de document de la pièce : identifiants négatifs, prix selon le mode bordereau.</summary>
    /// <summary>
    /// Décimales de la quantité d'une ligne : celles demandées (MDE : 3), relevées à celles de la quantité source quand elle
    /// en a plus (jusqu'à 6) : sinon la quantité arrondie change le montant et une ligne d'écart de reprise s'ajoute à la
    /// pièce et à chacune de ses suites (BL et facture d'une même quantité : écart compté deux fois).
    /// </summary>
    public static short PrecisionQte(LignePiece l, short? decimalesQte) =>
        decimalesQte is short d ? Math.Max(d, l.Qte is decimal q ? SourcesPieces.Precision(q) : (short)0) : l.PrecisionQte;

    public static List<DocumentLigneBtp> Lignes(PieceSource p, int? natureOuvrage, short? decimalesQte = null, short? decimalesPrix = null)
    {
        var ids = new Dictionary<string, long>(StringComparer.Ordinal);
        long prochain = -1;
        foreach (var l in p.Lignes) ids[l.Cle] = prochain--;
        var parents = p.Lignes.Where(l => l.ParentCle is not null).Select(l => l.ParentCle!).ToHashSet(StringComparer.Ordinal);
        var ordres = new Dictionary<long, int>();
        var res = new List<DocumentLigneBtp>();
        long prochainMetre = -1;
        foreach (var l in p.Lignes)
        {
            long? parent = l.ParentCle is { } pc && ids.TryGetValue(pc, out var pid) ? pid : null;
            var cleOrdre = parent ?? 0;
            var ordre = ordres[cleOrdre] = ordres.GetValueOrDefault(cleOrdre) + 1;
            // Ouvrage sans composante : élément (prix fixe interdit sur un ouvrage vide).
            var type = l.Type == TL.Ouvrage && !parents.Contains(l.Cle) ? TL.Element : l.Type;
            var x = new DocumentLigneBtp
            {
                LigId = ids[l.Cle], LigParentId = parent, LigOrdre = ordre, LigTylId = type, LigCode = l.Code, LigLibelleHtml = l.LibelleHtml,
                LigIsNonEditee = l.NonEditee, LigProprietes = JsonDocument.Parse("{}"),
            };
            if (type == TL.Titre)
            {
                // Tranche à quantité (plan metres-tranches-document, lot 7) : quantité ≠ 1 (0 ou vide = 1) multiplie ses
                // lignes ; métré de la tranche (quantité issue du métré si son résultat retrouve la quantité source).
                if (l.Qte is decimal qt && qt != 0 && qt != 1)
                {
                    x.LigQte = qt;
                    x.LigPrecisionQte = PrecisionQte(l, decimalesQte);
                }
                if (l.Metre is not null)
                {
                    x.LigQteSource = "M";
                    x.LigMtrId = prochainMetre--;
                    x.LigPrecisionQte = PrecisionQte(l, decimalesQte);
                }
            }
            if (type is TL.Element or TL.Ouvrage)
            {
                x.LigQte = l.Qte ?? 0;
                x.LigQteType = l.Composante ? (l.QteAbsolue ? "A" : "R") : null;
                x.LigPrecisionQte = PrecisionQte(l, decimalesQte);
                x.LigUntCode = l.Unite;
                x.LigNatId = l.NatId ?? (type == TL.Ouvrage || l.Type == TL.Ouvrage ? natureOuvrage : null);
                x.LigTvaId = l.Composante ? null : l.TvaId;
                x.LigCoefBenef = l.CoefBenef <= 0 ? 1 : l.CoefBenef;
                x.LigCoefRemise = l.CoefRemise <= 0 ? 1 : l.CoefRemise;
                x.LigPrecisionPv = decimalesPrix ?? 6;
                x.LigChaId = l.Composante ? null : l.ChantierId;
                (x.LigPoids, x.LigLongueur, x.LigLargeur, x.LigHauteur, x.LigSurface, x.LigVolume) = (l.Poids, l.Longueur, l.Largeur, l.Hauteur, l.Surface, l.Volume);
                if (l.Metre is not null)
                {
                    // Quantité issue du métré (repasse à la saisie si son résultat ne retrouve pas la quantité source).
                    x.LigQteSource = "M";
                    x.LigMtrId = prochainMetre--;
                }
                if (type == TL.Element)
                {
                    x.LigPa = l.Pa ?? 0;
                    x.LigCoefFg = l.CoefFg <= 0 ? 1 : l.CoefFg;
                }
                // Bordereau : ouvrages composés et composantes au PV unitaire de la source ; prix fixes de la source.
                var impose = type == TL.Ouvrage || l.Composante || l.PvFixe;
                if (impose && l.PvUnitaire is { } pv)
                {
                    x.LigPvFixe = true;
                    x.LigPv = pv;
                }
                else if (type == TL.Element && l.Type == TL.Ouvrage && l.PvUnitaire is { } pvo)
                {
                    // Ancien ouvrage vide : son PV devient le prix d'achat (coefficients à 1).
                    x.LigPa = pvo;
                    x.LigCoefFg = x.LigCoefBenef = 1;
                }
            }
            res.Add(x);
        }
        return res;
    }

    /// <summary>
    /// Métrés des lignes (identifiants négatifs posés par <see cref="Lignes"/>), sans résultat : le script le calcule ;
    /// puis le métré du document (sans ligne), à l'identifiant suivant.
    /// </summary>
    public static List<Metre> Metres(PieceSource p, List<DocumentLigneBtp> lignes)
    {
        var res = p.Lignes.Zip(lignes).Where(x => x.First.Metre is not null && x.Second.LigMtrId is not null)
            .Select(x => new Metre
            {
                MtrId = x.Second.LigMtrId!.Value, MtrLigId = x.Second.LigId, MtrLibelle = Couper(x.First.Metre!.Libelle, 200),
                MtrUntCode = x.Second.LigUntCode, MtrScript = x.First.Metre.Script,
            }).ToList();
        if (p.MetreDocument is { } d)
            res.Add(new Metre { MtrId = res.Select(m => m.MtrId).DefaultIfEmpty().Min() - 1, MtrLibelle = Couper(d.Libelle, 200), MtrScript = d.Script });
        return res;
    }

    /// <summary>Variables du document ($$) de la pièce.</summary>
    public static List<VariableDefinition> Variables(PieceSource p) =>
        p.Variables.Select((v, i) => new VariableDefinition
        {
            VarId = -(i + 1), VarPortee = "$$", VarNom = v.Nom, VarOperation = "=", VarFormule = v.Formule, VarOrdre = i + 1, VarType = "N",
        }).ToList();

    /// <summary>
    /// Métrés repris : un résultat (arrondi à la précision de la ligne) qui ne retrouve pas la quantité source, ou un
    /// script en erreur, rend la ligne à la quantité saisie (la source) ; le métré reste attaché et l'écart est signalé.
    /// Vrai si une ligne a changé (nouveau calcul).
    /// </summary>
    private bool ControlerMetres(ResultatCalcul calcul, List<DocumentLigneBtp> lignes, Dictionary<long, string> cles, Dictionary<string, LignePiece> sources, string emplacement)
    {
        var change = false;
        foreach (var l in lignes.Where(l => l.LigQteSource == "M" && l.LigMtrId is not null))
        {
            var metre = calcul.Metres.First(m => m.MtrId == l.LigMtrId);
            var source = sources[cles[l.LigId]].Qte ?? 0;
            if (l.LigTylId == TL.Titre && source == 0) source = 1; // tranche MDE sans quantité : 1
            if (metre.MtrResultat is { } res
                && ArrondiCalcul.Arrondir(res, l.LigPrecisionQte) == ArrondiCalcul.Arrondir(source, l.LigPrecisionQte)) continue;
            l.LigQteSource = "S";
            change = true;
            ctx.Rapport.Signaler(NiveauAnomalie.Avertissement, CodeAnomalie.MetreEcart, emplacement,
                metre.MtrResultat is { } r
                    ? $"Métré « {metre.MtrLibelle} » : résultat {r:0.######} ≠ quantité source {source:0.######}, quantité source gardée (script à vérifier)"
                    : $"Métré « {metre.MtrLibelle} » : script sans résultat ou en erreur, quantité source {source:0.######} gardée (script à vérifier)");
        }
        return change;
    }

    private List<Metre> metres = [];
    private List<VariableDefinition> variables = [];

    /// <summary>Postes des chronomètres de la reprise (temps des pièces).</summary>
    public const string PosteCalcul = "PIECES_CALCUL", PosteEntete = "PIECES_ECRITURE_ENTETE", PosteLignes = "PIECES_ECRITURE_LIGNES";

    private ResultatCalcul Calculer(DocumentBtp doc, List<DocumentLigneBtp> lignes) => ChronosReprise.Mesurer(PosteCalcul, () =>
        MoteurDevisBtp.Calculer(new EntreeCalcul { Document = doc, Lignes = lignes, TauxTva = taux, Metres = metres, Variables = variables }));

    /// <summary>Écrit la pièce ; null si son type est inconnu de la base (signalé).</summary>
    public async Task<long?> EcrireAsync(PieceSource p, CancellationToken ct)
    {
        var emplacement = $"{p.Origine.Table} {p.Origine.Cle}";
        var volume = ctx.Rapport.Volume(p.Origine.Table);
        volume.Lues++;
        if (!types.TryGetValue(p.TypeDocument, out var type) || !statuts.TryGetValue((type.TydId, p.Statut), out var std))
        {
            volume.Ecartees++;
            ctx.Rapport.Signaler(NiveauAnomalie.Avertissement, CodeAnomalie.ValeurInconnue, emplacement,
                $"Type de pièce {p.TypeDocument} ou statut {p.Statut} inconnu de la base : pièce non reprise");
            return null;
        }
        var verrouille = p.Verrouille || p.Statut != Statut.Brouillon;
        var doc = new DocumentBtp
        {
            EntTydId = type.TydId, EntDate = p.Date, EntObjet = p.Objet, EntStdId = std, EntTiersId = p.TiersPerId,
            EntNotreReference = p.NotreReference, EntReferenceExterne = p.ReferenceExterne,
            EntValiditeJours = p.ValiditeJours is > 0 ? p.ValiditeJours : null,
            EntTexteIntroHtml = p.TexteIntroHtml, EntTexteFinHtml = p.TexteFinHtml,
            EntAffaireId = p.AffaireId, EntChantierId = p.ChantierId, EntCpaCode = p.CpaCode, EntModeReglement = p.ModeReglement,
            EntModeCalculOuvrage = "B", EntNumFormat = JsonDocument.Parse(FormatNumeros),
            EntProprietes = JsonSerializer.SerializeToDocument(p.Proprietes), EntEtiquettes = JsonDocument.Parse("[]"),
            EntAdresseFacturation = p.Adresse is { } a ? JsonSerializer.SerializeToDocument(new
            {
                origine = OrigineLibre, libelle = a.Nom,
                adresse = new { ligne1 = a.Lignes, ligne2 = (string?)null, ligne3 = (string?)null, code_postal = a.CodePostal, ville = a.Ville, pays = a.Pays ?? "FR" },
            }) : null,
            EntAdresseLivraison = p.AdresseLivraison is { } al ? JsonSerializer.SerializeToDocument(new Dictionary<string, object?>
            {
                ["origine"] = OrigineLibre, ["source_id"] = null, ["libelle"] = al.Nom,
                ["adresse"] = new { ligne1 = al.Lignes, ligne2 = (string?)null, ligne3 = (string?)null, code_postal = al.CodePostal, ville = al.Ville, pays = al.Pays ?? "FR" },
                ["contact"] = p.ContactLivraison is { } nom ? new { ind_id = (long?)null, nom } : null,
                ["telephone"] = p.TelephoneLivraison, ["instructions"] = null, ["mention"] = null, ["releve_le"] = p.Date,
            }) : null,
            EntVerrouille = verrouille, EntEnvoyeLe = verrouille ? new DateTimeOffset(p.Date.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero) : null,
            EntCreeLe = DateTimeOffset.UtcNow, EntCreePar = ctx.Options.Auteur ?? "reprise",
            // Référence de chaque groupe posée à la fin (TerminerAsync) : une seule par groupe.
            EntIsReference = false,
        };
        // Numéro : celui de la source ; une facture brouillon (numérotation continue) n'en a pas encore.
        if (!(type.TydNumerotationContinue && p.Statut == Statut.Brouillon)) doc.EntNumero = Couper(p.Numero, 30);
        else doc.EntNotreReference ??= Couper(p.Numero, 50);
        if (p.GroupeCle is { } g && groupes.TryGetValue(g, out var groupe))
        {
            doc.EntGroupeId = groupe.Id;
            doc.EntIndice = Indice(groupe.Versions + 1);
        }

        // Avancement : lignes du marché, avancement cumulé ou de la période (lot 11), rattaché au marché de vente du
        // chantier (un seul par chantier dans MDE) ; les autres factures et avoirs restent au chantier seul.
        if (p.Avancement is not null)
        {
            if (p.ChantierId is { } cha && await SqlReprise.ScalaireAsync(ctx.Unite,
                    "SELECT mar_id FROM marche WHERE mar_cha_id = $1 AND mar_sens = 'V' ORDER BY mar_id LIMIT 1", ct, cha) is int mar)
                doc.EntMarcheId = mar;
            doc.EntAvtPresentation = type.TydAvancement == TypeFactureAvancement ? Presentation.Periode : Presentation.Cumul;
        }
        // Calcul : lignes au mode bordereau, PV source imposé aux lignes de prix qui s'en écartent (toutes si la pièce est verrouillée).
        var (lignes, marche) = p.Avancement is { } av ? await LignesAvancementAsync(doc, av, emplacement, ct) : (Lignes(p, natureOuvrage, ctx.Options.DecimalesQte, ctx.Options.DecimalesPrix), null);
        var sources = p.Lignes.ToDictionary(l => l.Cle, StringComparer.Ordinal);
        var cles = p.Lignes.Zip(lignes, (s, l) => (l.LigId, s.Cle)).ToDictionary(x => x.LigId, x => x.Cle);
        metres = p.Avancement is null ? Metres(p, lignes) : [];
        variables = p.Avancement is null ? Variables(p) : [];
        var r = Calculer(doc, lignes);
        if (metres.Count > 0 && ControlerMetres(r, lignes, cles, sources, emplacement)) r = Calculer(doc, lignes);
        var imposees = 0;
        foreach (var l in lignes.Where(l => p.Avancement is null && TL.EstChiffree(l) && l.LigQteType is null && !l.LigPvFixe))
        {
            var s = sources[cles[l.LigId]];
            if (s.PvUnitaire is not { } pv) continue;
            var calcule = r.Lignes.First(x => x.LigId == l.LigId).LigMontantHt ?? 0;
            var differe = s.MontantHt is { } m && Math.Abs(calcule - m) >= Centime;
            if (!verrouille && !differe) continue;
            l.LigPvFixe = true;
            l.LigPv = pv;
            if (differe) imposees++;
        }
        if (imposees > 0 || lignes.Any(l => l.LigPvFixe)) r = Calculer(doc, lignes);
        if (imposees > 0)
            ctx.Rapport.Signaler(NiveauAnomalie.Information, CodeAnomalie.PrixImpose, emplacement, $"{imposees} ligne(s) au PV unitaire de la source");

        // Écart de reprise : total HT source retrouvé par une ligne au PV fixe (§ 10.1).
        if (p.TotalHt is { } totalSource && Math.Abs(r.Document.EntTotalHt - totalSource) >= Centime)
        {
            var ecart = totalSource - r.Document.EntTotalHt;
            ctx.Rapport.EcartsArrondi.Add(new EcartArrondi($"{p.TypeDocument} {p.Numero ?? p.Origine.Cle}", totalSource, r.Document.EntTotalHt, ecart));
            lignes = r.Lignes.Where(l => !l.LigIsEcartArrondi || l.LigParentId is not null).ToList();
            lignes.Add(new DocumentLigneBtp
            {
                LigId = lignes.Select(l => l.LigId).DefaultIfEmpty().Min() - 1, LigOrdre = lignes.Where(l => l.LigParentId is null).Select(l => l.LigOrdre).DefaultIfEmpty().Max() + 1,
                LigTylId = TL.Element, LigLibelleHtml = LibelleEcart, LigQte = 1, LigPa = ecart, LigPv = ecart, LigPvFixe = true, LigPrecisionPv = 6,
                LigNatId = natureEcart, LigTvaId = lignes.Where(l => TL.EstChiffree(l) && l.LigTvaId is not null).Select(l => l.LigTvaId).FirstOrDefault(),
                LigIsNonEditee = true, LigProprietes = JsonDocument.Parse("""{"reprise_ecart":true}"""),
            });
            r = Calculer(doc, lignes);
        }
        if (p.TotalTtc is { } ttc && Math.Abs(r.Document.EntTotalTtc - ttc) >= Centime)
            ctx.Rapport.Signaler(NiveauAnomalie.Avertissement, CodeAnomalie.EcartTtc, emplacement,
                $"TTC calculé {r.Document.EntTotalTtc:0.00} ≠ TTC source {ttc:0.00} (taux de TVA des lignes)");

        // Entête calculé puis écriture (persistance du module Document).
        doc.EntTotalHt = r.Document.EntTotalHt;
        doc.EntTotalTva = r.Document.EntTotalTva;
        doc.EntTotalTtc = r.Document.EntTotalTtc;
        doc.EntNetAPayer = r.Document.EntNetAPayer;
        doc.EntVersionCalcul = r.VersionMoteur;
        db.Documents.Add(doc);
        await EnregistrerAsync(emplacement, ct);
        if (doc.EntGroupeId is null)
        {
            doc.EntGroupeId = doc.EntId;
            groupes[p.GroupeCle ?? $"{p.Origine.Table}|{p.Origine.Cle}"] = (doc.EntId, 1);
        }
        else if (p.GroupeCle is { } gc) groupes[gc] = (groupes[gc].Id, groupes[gc].Versions + 1);
        await EnregistrerAsync(emplacement, ct);
        var complet = new DocumentCompletBtp { Document = r.Document, Lignes = r.Lignes, Tva = r.Tva, Metres = r.Metres, Variables = r.Variables };
        try
        {
            var corr = await ChronosReprise.MesurerAsync(PosteLignes, () =>
                new PersistanceDocument<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>(db, new SpecialisationBtp()).Ecrire(doc.EntId, complet, ct));
            ctx.CompterDetails(r.Lignes.Count + r.Metres.Count);
            foreach (var (l, x) in p.Lignes.Zip(lignes))
                if (l.Reference is { } reference && corr.Lignes.TryGetValue(x.LigId, out var reel))
                {
                    lignesMarche[(p.Origine.Table, reference)] = (doc.EntId, reel);
                    if (p.Avancement is null && p.TableLignes is { } tl && ctx.Registre.Trouver(tl, reference) is null) ctx.Registre.Inscrire(tl, reference, TableLigne, reel);
                }
        }
        catch (DbUpdateException e) when (e.InnerException is { } cause)
        {
            throw new InvalidOperationException($"{emplacement} : {cause.Message}", e);
        }
        db.Origines.Add(new DocumentOrigine
        {
            DorEntId = doc.EntId, DorFormat = ctx.Options.Source, DorReference = emplacement, DorDate = DateTimeOffset.UtcNow,
            DorUtilisateur = ctx.Options.Auteur ?? "reprise",
        });
        await EnregistrerAsync(emplacement, ct);
        db.ChangeTracker.Clear();
        if (doc.EntAvtPresentation == Presentation.Periode)
            foreach (var l in r.Lignes.Where(l => l.LigAvtSourceLigId is not null))
                precedents[l.LigAvtSourceLigId!.Value] = new(l.LigAvtMontantCumul ?? 0, l.LigAvtQteCumul ?? 0, l.LigAvtPct ?? 0);
        if (marche is { } mid) await LierAsync(mid, doc.EntId, ct);
        if (p.Avancement?.Situation is { } sit && ctx.Registre.Trouver(sit.Table, sit.Cle) is { } sid) await LierAsync(sid, doc.EntId, ct);

        if (doc.EntNumero is { } numero)
        {
            var exercice = DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>.ExerciceCompteur(type, p.Date.Year);
            var rang = DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>.LireNumero(type, numero, p.Date.Year) is { } lu ? lu.Rang : RangDe(numero);
            if (rang is { } rg && rg > rangs.GetValueOrDefault((type.TydId, exercice))) rangs[(type.TydId, exercice)] = rg;
        }
        ctx.Registre.Inscrire(p.Origine.Table, p.Origine.Cle, TableDocument, doc.EntId);
        volume.Ecrites++;
        return doc.EntId;
    }

    /// <summary>
    /// Lignes d'un document d'avancement : copie des lignes du marché (structure, prix, TVA), chaque ligne de prix suivant sa
    /// ligne du marché (<c>lig_avt_source_lig_id</c>) en montant cumulé (ou en % : avancement global, ligne sans prix) ;
    /// précédent du dernier document facturé repris ; ligne de la source sans ligne du marché : ligne libre au montant de la
    /// source (signalée). Le marché est renvoyé pour le lien de transformation.
    /// </summary>
    private async Task<(List<DocumentLigneBtp> Lignes, long? Marche)> LignesAvancementAsync(DocumentBtp doc, AvancementSource av, string emplacement, CancellationToken ct)
    {
        (long Ent, long Lig)? LigneCitee(LigneAvancement l) =>
            l.LigneMarche is not { } r ? null
            : lignesMarche.TryGetValue((av.TableLignes, r), out var x) ? x
            : av.TableLignesRepli is { } repli && lignesMarche.TryGetValue((repli, r), out var y) ? y : null;
        long? marche = av.Marche is { } m ? ctx.Registre.Trouver(m.Table, m.Cle) : null;
        marche ??= av.Lignes.Select(l => LigneCitee(l)?.Ent).FirstOrDefault(x => x is not null);
        // Pièces du marché : la base puis ses avenants (MDE : PMEAFFBASEDOC par NUMORDRE).
        var documentsMarche = marche is { } mb
            ? new List<long> { mb }.Concat(av.Avenants.Select(a => ctx.Registre.Trouver(a.Table, a.Cle)).OfType<long>().Where(a => a != mb)).ToList()
            : [];
        var parLigne = new Dictionary<long, List<LigneAvancement>>();
        var libres = new List<LigneAvancement>();
        foreach (var l in av.Lignes)
        {
            if (LigneCitee(l) is { } x && documentsMarche.Contains(x.Ent))
                (parLigne.TryGetValue(x.Lig, out var liste) ? liste : parLigne[x.Lig] = []).Add(l);
            else if ((l.MontantCumul ?? l.MontantPeriode ?? 0) != 0) libres.Add(l);
        }
        var periode = doc.EntAvtPresentation == Presentation.Periode;
        var res = new List<DocumentLigneBtp>();
        if (marche is not null)
        {
            // Lignes de la base puis de chaque avenant, les racines d'un avenant après celles de la pièce précédente.
            var source = new List<DocumentLigneBtp>();
            var decalage = 0;
            foreach (var de in documentsMarche)
            {
                var ls = await db.Lignes.AsNoTracking().Where(l => l.LigEntId == de).OrderBy(l => l.LigId).ToListAsync(ct);
                var racines = ls.Where(l => l.LigParentId is null).ToList();
                foreach (var r in racines) r.LigOrdre += decalage;
                decalage = racines.Select(r => r.LigOrdre).DefaultIfEmpty(decalage).Max();
                source.AddRange(ls);
            }
            var ids = source.Select((l, i) => (l.LigId, Temp: -(i + 1L))).ToDictionary(x => x.LigId, x => x.Temp);
            foreach (var s in source)
            {
                var l = JsonCalcul.Cloner(s);
                l.LigId = ids[s.LigId];
                l.LigEntId = 0;
                l.LigParentId = s.LigParentId is { } pp && ids.TryGetValue(pp, out var tp) ? tp : null;
                l.LigOrigineId = s.LigId;
                if (TL.EstChiffree(l) && l.LigQteType is null)
                {
                    var precedent = precedents.GetValueOrDefault(s.LigId);
                    var marcheHt = s.LigMontantHt ?? 0;
                    l.LigAvtMontantMarche = marcheHt;
                    l.LigAvtQteMarche = s.LigQteVendue ?? s.LigQte;
                    l.LigAvtSourceLigId = s.LigId;
                    DocumentService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>.EcrirePrecedent(l, precedent);
                    var saisies = parLigne.GetValueOrDefault(s.LigId);
                    if (saisies?.Any(x => x.MontantCumul is not null || x.MontantPeriode is not null) == true)
                    {
                        l.LigAvtMode = "M";
                        l.LigAvtValeur = saisies.Sum(x => x.MontantCumul ?? (precedent?.Montant ?? 0) + (x.MontantPeriode ?? 0));
                    }
                    else if ((saisies?.FirstOrDefault(x => x.PctCumul is not null)?.PctCumul ?? av.PctGlobal) is { } pct)
                    {
                        l.LigAvtMode = "P";
                        l.LigAvtValeur = pct;
                    }
                    else
                    {
                        // Ligne sans avancement dans la source : avancement du précédent (période nulle).
                        l.LigAvtMode = marcheHt == 0 ? "P" : "M";
                        l.LigAvtValeur = marcheHt == 0 ? precedent?.Pct ?? 0 : precedent?.Montant ?? 0;
                    }
                    var cumul = l.LigAvtMode == "M" ? l.LigAvtValeur ?? 0 : marcheHt * (l.LigAvtValeur ?? 0) / 100;
                    if (Math.Abs(cumul) > Math.Abs(marcheHt) || l.LigAvtMode == "P" && l.LigAvtValeur > 100) doc.EntAvtDepassement = true;
                }
                res.Add(l);
            }
        }
        if (libres.Count > 0 || marche is null)
            ctx.Rapport.Signaler(NiveauAnomalie.Avertissement, CodeAnomalie.AvancementSansMarche, emplacement, marche is null
                ? "Marché de la situation introuvable : lignes reprises en lignes libres, sans suivi d'avancement"
                : $"{libres.Count} ligne(s) sans ligne du marché : reprises en lignes libres");
        var ordre = res.Where(l => l.LigParentId is null).Select(l => l.LigOrdre).DefaultIfEmpty().Max();
        var prochain = res.Select(l => l.LigId).DefaultIfEmpty().Min() - 1;
        foreach (var l in marche is null ? av.Lignes.Where(x => (x.MontantCumul ?? x.MontantPeriode ?? 0) != 0) : libres)
        {
            var montant = periode ? l.MontantPeriode ?? l.MontantCumul ?? 0 : l.MontantCumul ?? l.MontantPeriode ?? 0;
            res.Add(new DocumentLigneBtp
            {
                LigId = prochain--, LigOrdre = ++ordre, LigTylId = TL.Element, LigLibelleHtml = l.LibelleHtml, LigQte = 1, LigPa = montant, LigPv = montant,
                LigPvFixe = true, LigPrecisionPv = ctx.Options.DecimalesPrix ?? 6, LigNatId = natureEcart, LigTvaId = l.TvaId, LigProprietes = JsonDocument.Parse("""{"reprise_libre":true}"""),
            });
        }
        return (res, marche);
    }

    /// <summary>Lien de transformation entre pièces reprises (table et clé source), si les deux le sont.</summary>
    public async Task LierAsync((string Table, string? Cle) source, (string Table, string? Cle) cible, CancellationToken ct)
    {
        if (ctx.Registre.Trouver(source.Table, source.Cle) is { } s && ctx.Registre.Trouver(cible.Table, cible.Cle) is { } c && s != c) await LierAsync(s, c, ct);
    }

    /// <summary>Lien de transformation (marché → document d'avancement, situation → facture), une fois.</summary>
    public async Task LierAsync(long source, long cible, CancellationToken ct) =>
        await SqlReprise.ExecuterAsync(ctx.Unite, """
            INSERT INTO document_lien (lie_source_ent_id, lie_cible_ent_id, lie_type) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING
            """, ct, source, cible, LienTransformation);

    /// <summary>
    /// Lien entre deux lignes reprises (traçabilité de la source) : ligne d'origine de la cible, et lien de ligne à
    /// l'étape de la transformation autorisée entre les deux types de pièce ; faux si aucune n'est autorisée. La quantité du
    /// lien n'est pas celle de la source (MDE y garde une conversion d'unité parfois fausse : 5 190 000 pour 5,19 t) : elle
    /// est recalculée depuis les deux lignes (<see cref="UnitesLignesBtp.QuantiteLien"/>) ; unités différentes sans
    /// conversion dans la fiche de l'article : quantité de la cible telle quelle, signalée (REPRISE_CONVERSION_MANQUANTE).
    /// </summary>
    public async Task<bool> LierLignesAsync(long source, long cible, string reference, CancellationToken ct)
    {
        var lignes = await SqlReprise.LireAsync(ctx.Unite, """
            SELECT l.lig_id, coalesce(l.lig_qte_totale, l.lig_qte, 0), l.lig_unt_code, e.ele_code, e.ele_unt_stock, e.ele_unites::text, e.ele_proprietes::text,
                   e.ele_poids, e.ele_surface, e.ele_surface_peinture, e.ele_volume, e.ele_hauteur, e.ele_largeur, e.ele_epaisseur, e.ele_longueur
            FROM document_ligne l LEFT JOIN element e ON e.ele_id = l.lig_art_id WHERE l.lig_id = ANY($1)
            """, r => (Id: r.GetInt64(0), Qte: r.GetDecimal(1), Unite: r.IsDBNull(2) ? null : r.GetString(2), Code: r.IsDBNull(3) ? null : r.GetString(3),
                Article: r.IsDBNull(4) ? null : new MouvementsStockBtp.UnitesArticle(r.GetString(4), r.IsDBNull(5) ? "[]" : r.GetString(5), r.IsDBNull(6) ? "{}" : r.GetString(6),
                    Dec(r, 7), Dec(r, 8), Dec(r, 9), Dec(r, 10), Dec(r, 11), Dec(r, 12), Dec(r, 13), Dec(r, 14))), ct, new[] { source, cible });
        var s = lignes.FirstOrDefault(x => x.Id == source);
        var c = lignes.FirstOrDefault(x => x.Id == cible);
        decimal qte = c.Qte;
        if (s.Id != 0 && c.Id != 0)
        {
            var article = c.Article ?? s.Article;
            var facteur = article is not null && !string.IsNullOrWhiteSpace(c.Unite) && !string.IsNullOrWhiteSpace(s.Unite)
                ? UnitesLignesBtp.FacteurArticle(c.Unite!, s.Unite!, article) : null;
            if (UnitesLignesBtp.QuantiteLien(s.Qte, s.Unite, c.Qte, c.Unite, facteur) is { } q) qte = q;
            else ctx.Rapport.Signaler(NiveauAnomalie.Avertissement, CodeAnomalie.ConversionManquante, reference,
                $"Lien de {s.Unite} vers {c.Unite} sans conversion dans la fiche de l'article {c.Code ?? s.Code ?? "?"} : quantité de la ligne cible reprise telle quelle");
        }
        await SqlReprise.ExecuterAsync(ctx.Unite, "UPDATE document_ligne SET lig_origine_id = $1 WHERE lig_id = $2 AND lig_origine_id IS NULL", ct, source, cible);
        return await SqlReprise.ExecuterAsync(ctx.Unite, """
            INSERT INTO document_ligne_lien (lil_source_lig_id, lil_cible_lig_id, lil_etape, lil_qte, lil_montant_ht)
            SELECT ls.lig_id, lc.lig_id, t.tra_etape, $3, lc.lig_montant_ht
            FROM document_ligne ls JOIN document ds ON ds.ent_id = ls.lig_ent_id,
                 document_ligne lc JOIN document dc ON dc.ent_id = lc.lig_ent_id
                 JOIN transformation_autorisee t ON t.tra_cible_tyd_id = dc.ent_tyd_id
            WHERE ls.lig_id = $1 AND lc.lig_id = $2 AND t.tra_source_tyd_id = ds.ent_tyd_id
            ORDER BY t.tra_etape LIMIT 1
            """, ct, source, cible, qte) > 0;

        static decimal? Dec(Npgsql.NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetDecimal(i);
    }

    /// <summary>
    /// Fin des pièces : référence de chaque groupe = sa dernière version, les précédentes non acceptées passent REMPLACE ;
    /// compteurs repartant après le plus grand rang repris.
    /// </summary>
    public async Task TerminerAsync(CancellationToken ct)
    {
        await SqlReprise.ExecuterAsync(ctx.Unite, """
            UPDATE document d SET ent_is_reference = (d.ent_id = g.dernier)
            FROM (SELECT ent_groupe_id, max(ent_id) AS dernier FROM document GROUP BY ent_groupe_id) g
            WHERE g.ent_groupe_id = d.ent_groupe_id AND d.ent_id IN (SELECT dor_ent_id FROM document_origine WHERE dor_format = $1)
            """, ct, ctx.Options.Source);
        await SqlReprise.ExecuterAsync(ctx.Unite, """
            UPDATE document d SET ent_std_id = s.std_id
            FROM statut_document s, statut_document a
            WHERE NOT d.ent_is_reference AND s.std_tyd_id = d.ent_tyd_id AND s.std_code = 'REMPLACE'
              AND a.std_id = d.ent_std_id AND a.std_code <> 'VALIDE'
              AND d.ent_id IN (SELECT dor_ent_id FROM document_origine WHERE dor_format = $1)
            """, ct, ctx.Options.Source);
        foreach (var ((tyd, exercice), rang) in rangs)
            await SqlReprise.ExecuterAsync(ctx.Unite, """
                INSERT INTO compteur_numero (cnu_tyd_id, cnu_exercice, cnu_dernier_numero) VALUES ($1, $2, $3)
                ON CONFLICT (cnu_tyd_id, cnu_exercice) DO UPDATE SET cnu_dernier_numero = greatest(compteur_numero.cnu_dernier_numero, excluded.cnu_dernier_numero)
                """, ct, tyd, exercice, rang);
        // Montant des marchés aux commandes reprises : valables seulement une fois leur référence posée ci-dessus.
        await SqlReprise.ExecuterAsync(ctx.Unite, """
            SELECT f_marche_recalculer(m.mar_id) FROM marche m
            WHERE m.mar_id IN (SELECT x.mdo_mar_id FROM marche_document x JOIN document_origine o ON o.dor_ent_id = x.mdo_ent_id AND o.dor_format = $1)
            """, ct, ctx.Options.Source);
    }

    /// <summary>Marché d'un chantier rattaché à sa pièce d'origine (devis initial, lot 9).</summary>
    public async Task LierMarcheAsync(int chaId, long entId, CancellationToken ct) =>
        await SqlReprise.ExecuterAsync(ctx.Unite, """
            UPDATE marche SET mar_ent_id = $2 WHERE mar_cha_id = $1 AND mar_sens = 'V' AND mar_ent_id IS NULL
            """, ct, chaId, entId);

    /// <summary>
    /// Commande reprise inscrite au marché de vente du chantier (dans l'ordre d'appel : la première en base, les suivantes
    /// en avenants, <c>f_marche_commande</c>) ; faux si le chantier n'a pas de marché de vente.
    /// </summary>
    public async Task<bool> InscrireMarcheAsync(int chaId, long entId, CancellationToken ct)
    {
        var inscrite = await SqlReprise.ExecuterAsync(ctx.Unite, """
            UPDATE document SET ent_marche_id = m.mar_id
            FROM (SELECT mar_id FROM marche WHERE mar_cha_id = $1 AND mar_sens = 'V' ORDER BY mar_id LIMIT 1) m
            WHERE ent_id = $2
            """, ct, chaId, entId) > 0;
        if (inscrite) await SqlReprise.ExecuterAsync(ctx.Unite, "SELECT f_marche_commande($1)", ct, entId);
        return inscrite;
    }

    public static string? Couper(string? texte, int longueur) => AnnuaireReprise.Couper(texte, longueur);
}
