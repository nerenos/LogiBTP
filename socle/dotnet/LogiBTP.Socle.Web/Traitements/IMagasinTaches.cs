namespace LogiBTP.Socle.Web.Traitements;

/// <summary>
/// Magasin des tâches de traitement long d'une société (une file par base, D2) : implémenté en PostgreSQL par le module
/// Traitement, en mémoire (<see cref="MagasinTachesMemoire"/>) pour les tests. Chaque méthode est atomique et
/// indépendante de la transaction du traitement (connexion propre). La société désigne la base.
/// </summary>
public interface IMagasinTaches
{
    /// <summary>
    /// Crée la tâche en attente, ou rattache le demandeur à la tâche identique déjà en attente (Q2 a : même code, même
    /// clé, pas encore commencée → aucune nouvelle tâche). Une tâche identique en cours n'empêche pas la création (D3).
    /// </summary>
    Task<(Tache Tache, bool Rattachee)> CreerOuRattacherAsync(SocieteCourante societe, DemandeTache demande, CancellationToken ct);

    /// <summary>
    /// Prend la plus ancienne tâche en attente sans identique en cours (D3), si la base a moins de <paramref name="plafondBase"/>
    /// tâches en cours (Q3) : elle passe EN_COURS (instance, début, battement). Null : rien à prendre. Atomique (Q9).
    /// </summary>
    Task<Tache?> PrendreAsync(SocieteCourante societe, string instance, int plafondBase, CancellationToken ct);

    /// <summary>Enregistre l'avancement et le battement d'une tâche en cours ; rend vrai si l'arrêt a été demandé (lu en base, Q8, Q9).</summary>
    Task<bool> AvancerAsync(SocieteCourante societe, Guid id, AvancementTraitement avancement, CancellationToken ct);

    /// <summary>
    /// Termine une tâche en cours : TERMINE ou ARRETE (arrêt coopératif, résultat partiel). Un résultat JSON de plus de
    /// <see cref="LimitesTraitement.TailleMaxResultat"/> octets est refusé (<see cref="ArgumentException"/>).
    /// </summary>
    Task<Tache> TerminerAsync(SocieteCourante societe, Guid id, string? resultat, string etat, CancellationToken ct);

    /// <summary>Met la tâche (en attente ou en cours) en ERREUR avec le code et le message, masqué par <see cref="Masquage.Texte"/> et tronqué.</summary>
    Task<Tache> EchouerAsync(SocieteCourante societe, Guid id, string code, string message, CancellationToken ct);

    /// <summary>
    /// Demande l'arrêt (Q8) : une tâche en attente passe ARRETE tout de suite ; une tâche en cours arrêtable reçoit
    /// l'arrêt demandé ; en cours non arrêtable ou déjà finie : 409 TRAITEMENT_NON_ARRETABLE ; inconnue : 404 TRAITEMENT_INTROUVABLE.
    /// Le droit d'arrêter (demandeur, administrateur) est contrôlé par l'appelant.
    /// </summary>
    Task<Tache> DemanderArretAsync(SocieteCourante societe, Guid id, CancellationToken ct);

    /// <summary>Lit une tâche (null : inconnue).</summary>
    Task<Tache?> LireAsync(SocieteCourante societe, Guid id, CancellationToken ct);

    /// <summary>Liste les tâches (plus récentes d'abord) selon le filtre.</summary>
    Task<IReadOnlyList<Tache>> ListerAsync(SocieteCourante societe, FiltreTaches filtre, CancellationToken ct);

    /// <summary>Passe INTERROMPU les tâches en cours dont le battement est antérieur à la date (reprise au démarrage, Q9) ; rend leur nombre.</summary>
    Task<int> InterrompreAsync(SocieteCourante societe, DateTimeOffset battementAvant, CancellationToken ct);

    /// <summary>Supprime les tâches finies avant la date (purge, Q7) ; rend leur nombre.</summary>
    Task<int> PurgerAsync(SocieteCourante societe, DateTimeOffset finiAvant, CancellationToken ct);
}
