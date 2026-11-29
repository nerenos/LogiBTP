namespace LogiBTP.Socle.Web.Traitements;

/// <summary>Limites des tâches de traitement long (le résultat reste court : le produit lourd reste dans le module qui le range).</summary>
public static class LimitesTraitement
{
    /// <summary>Taille maximale du résultat JSON d'une tâche, en octets UTF-8 (compteurs, identifiants, rapport tronqué).</summary>
    public const int TailleMaxResultat = 16 * 1024;

    /// <summary>Longueur maximale du message d'erreur enregistré (au-delà : tronqué).</summary>
    public const int LongueurMaxMessage = 1000;

    /// <summary>Longueur maximale de l'étape en cours (au-delà : tronquée).</summary>
    public const int LongueurMaxEtape = 200;

    /// <summary>Délai des commandes SQL d'un traitement qui ne déclare pas le sien.</summary>
    public static readonly TimeSpan DelaiCommandesDefaut = TimeSpan.FromMinutes(10);
}

/// <summary>
/// Qui a demandé le traitement (enregistré avec la tâche, Q13) : de quoi refaire l'utilisateur hors requête, sans les
/// droits du paramétrage (réévalués à l'exécution par <c>IDroits</c>). Délégation et client : l'agent IA, s'il a agi.
/// </summary>
public sealed record DemandeurTraitement(string Code, string Profil, string? Groupe = null, string? Usurpateur = null, string? Delegation = null, string? Client = null)
{
    public static DemandeurTraitement Depuis(Utilisateur u) =>
        new(u.Code, u.Profil, u.Groupe, u.Usurpateur, u.Agent?.Delegation, u.Agent?.Client);

    /// <summary>L'utilisateur tel que la requête d'origine l'avait posé (usurpation et agent compris).</summary>
    public Utilisateur Vers() => new(Code, Profil, Groupe)
    {
        Usurpateur = Usurpateur,
        Agent = Delegation is null ? null : new AgentRequete(Delegation, Client ?? ""),
    };
}

/// <summary>Avancement signalé par un traitement : étape en cours, éléments faits sur total (0 : total inconnu).</summary>
public sealed record AvancementTraitement(string? Etape, long Faits, long Total)
{
    /// <summary>Pourcentage de 0 à 100, null quand le total est inconnu.</summary>
    public int? Pourcentage => Total > 0 ? (int)Math.Min(100, Math.Max(0, Faits * 100 / Total)) : null;
}

/// <summary>Demande de tâche : ce que la soumission fournit au magasin.</summary>
public sealed record DemandeTache(
    string Code,
    string Cle,
    string Parametres,
    DemandeurTraitement Demandeur,
    string Noeud,
    string Action,
    bool Arretable);

/// <summary>
/// État d'une tâche (instantané lu par l'écran et par l'exécuteur), dates en UTC. Le résultat est un JSON court,
/// jamais le produit lourd (Q14).
/// </summary>
public sealed record Tache
{
    public Guid Id { get; init; }
    public string Code { get; init; } = "";
    /// <summary>Clé de périmètre (calculée par le traitement depuis la demande) : même code et même clé = tâches « identiques ».</summary>
    public string Cle { get; init; } = "";
    /// <summary>Paramètres de la demande (JSON).</summary>
    public string Parametres { get; init; } = "{}";
    public string Etat { get; init; } = EtatsTraitement.EnAttente;
    public DemandeurTraitement Demandeur { get; init; } = new("", "");
    /// <summary>Comptes rattachés à la tâche par une demande identique pendant son attente (Q2), en plus du demandeur.</summary>
    public IReadOnlyList<string> Rattaches { get; init; } = [];
    /// <summary>Nœud et action de la route d'origine : droits réévalués à la prise (Q13) et droit de consultation (Q4).</summary>
    public string Noeud { get; init; } = "";
    public string Action { get; init; } = "";
    /// <summary>Le traitement accepte un arrêt en cours d'exécution (Q8).</summary>
    public bool Arretable { get; init; }
    public DateTimeOffset DemandeLe { get; init; }
    public DateTimeOffset? CommenceLe { get; init; }
    public DateTimeOffset? FiniLe { get; init; }
    public string? Etape { get; init; }
    public long Faits { get; init; }
    public long Total { get; init; }
    /// <summary>Résultat JSON court (taille bornée par <see cref="LimitesTraitement.TailleMaxResultat"/>).</summary>
    public string? Resultat { get; init; }
    public string? ErreurCode { get; init; }
    /// <summary>Message d'erreur masqué par <see cref="Masquage.Texte"/>.</summary>
    public string? ErreurMessage { get; init; }
    public bool ArretDemande { get; init; }
    /// <summary>Instance de l'API qui exécute la tâche (Q9).</summary>
    public string? Instance { get; init; }
    /// <summary>Dernier signe de vie d'une tâche en cours (Q9) : sert à interrompre les tâches d'une instance disparue.</summary>
    public DateTimeOffset? Battement { get; init; }

    public int? Pourcentage => new AvancementTraitement(Etape, Faits, Total).Pourcentage;

    public bool EstFinale => EtatsTraitement.EstFinal(Etat);

    /// <summary>Le compte a demandé la tâche ou s'y est rattaché.</summary>
    public bool Concerne(string compte) => Demandeur.Code == compte || Rattaches.Contains(compte);

    /// <summary>Même traitement sur le même périmètre (D3, Q2).</summary>
    public bool Identique(string code, string cle) => Code == code && Cle == cle;
}

/// <summary>Filtre de la liste des tâches : compte (demandeur ou rattaché), états, tâches finies depuis une date (les actives restent).</summary>
public sealed record FiltreTaches(string? Compte = null, IReadOnlyCollection<string>? Etats = null, DateTimeOffset? DepuisLe = null, int Limite = 200);
