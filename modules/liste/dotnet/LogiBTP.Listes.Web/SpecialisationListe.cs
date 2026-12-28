using LogiBTP.Listes;
using LogiBTP.Socle.Web;

namespace LogiBTP.Listes.Web;

/// <summary>
/// Restriction d'une liste : types d'élément refusés (lignes écartées), colonnes masquées (RGPD), et colonnes vidées
/// (<paramref name="ColonnesVidees"/>) sur les seules lignes de certains types (<paramref name="TypesVides"/>).
/// </summary>
public sealed record RestrictionListe(IReadOnlyList<string> TypesRefuses, IReadOnlySet<string> ColonnesMasquees,
    IReadOnlyList<string>? ColonnesVidees = null, IReadOnlyList<string>? TypesVides = null)
{
    public static readonly RestrictionListe Aucune = new([], new HashSet<string>());
}

/// <summary>
/// Point de spécialisation du module Liste (classe mère) : droits sur les vues, requête manuelle, limites
/// d'exécution, construction des requêtes. Les droits et groupes d'utilisateurs seront affinés plus tard :
/// par défaut, une vue est visible par son propriétaire, son groupe (partage G) ou tous (partage T),
/// modifiable par son propriétaire et le profil ADMIN.
/// </summary>
public class SpecialisationListe
{
    /// <summary>Délai maximal d'une requête de liste (statement_timeout).</summary>
    public virtual int DelaiRequeteMs => 10000;

    public virtual int TailleLotMax => 1000;

    public virtual int IdsMax => 1000;

    public virtual bool PeutVoir(VueListe v, Utilisateur u) =>
        u.EstAdmin || v.VliProprietaire == u.Code || v.VliPartage == "T" || (v.VliPartage == "G" && v.VliGroupe is not null && v.VliGroupe == u.Groupe);

    public virtual bool PeutModifier(VueListe v, Utilisateur u) => u.EstAdmin || v.VliProprietaire == u.Code;

    /// <summary>Saisie ou exécution d'une requête manuelle non enregistrée (SELECT encadré) : profil ADMIN.</summary>
    public virtual bool PeutSaisirRequete(Utilisateur u) => u.EstAdmin;

    /// <summary>Saisie dans une liste sur cette source (par défaut : tout utilisateur ; droits affinés plus tard).</summary>
    public virtual bool PeutModifierDonnees(SourceResolue source, Utilisateur u) => true;

    /// <summary>Contrôles métier d'une saisie avant écriture (lever ExceptionMetier pour refuser).</summary>
    public virtual Task ValiderModification(SourceResolue source, string id, IReadOnlyDictionary<string, string?> valeurs, Utilisateur u, CancellationToken ct) =>
        Task.CompletedTask;

    /// <summary>Création, modification et suppression des thèmes de vues : profil ADMIN.</summary>
    public virtual bool PeutGererThemes(Utilisateur u) => u.EstAdmin;

    /// <summary>
    /// Restriction des lignes et des colonnes selon les droits de l'utilisateur (module Droits par l'application) : types
    /// d'élément refusés, colonnes confidentielles masquées (RGPD). Par défaut : aucune.
    /// </summary>
    public virtual Task<RestrictionListe> RestrictionAsync(SourceResolue source, Utilisateur u, CancellationToken ct) => Task.FromResult(RestrictionListe.Aucune);

    /// <summary>Libellés des colonnes d'une source ajoutées par l'utilisateur (code de colonne → libellé proposé comme titre) ; par défaut aucun.</summary>
    public virtual Task<IReadOnlyDictionary<string, string>> LibellesColonnesAsync(string source, CancellationToken ct) =>
        Task.FromResult<IReadOnlyDictionary<string, string>>(new Dictionary<string, string>());

    /// <summary>
    /// Début de l'exercice comptable (seuls son mois et son jour comptent) pour la période « exercice en cours » des filtres
    /// de date ; absent : année civile. Par défaut : aucun (le cœur le lit dans le module Comptabilité).
    /// </summary>
    public virtual Task<DateOnly?> DebutExerciceAsync(CancellationToken ct) => Task.FromResult<DateOnly?>(null);

    public virtual ConstructeurRequete Constructeur(SourceResolue source, DefinitionVue definition, DemandeListe demande) =>
        new(source, definition, demande);
}
