using System.Text.Json;
using System.Text.Json.Nodes;

namespace LogiBTP.Socle.Web.Traitements;

/// <summary>
/// Contrat d'un traitement long (plus de quelques secondes) déclaré par un module : le module enregistre son
/// implémentation (<c>AddTraitement&lt;T&gt;()</c>, lot 2) sans connaître le stockage des tâches (module Traitement)
/// ni l'exécuteur. Le traitement s'exécute hors requête : il ne lit jamais <c>HttpContext</c> mais le
/// <see cref="ContexteTraitement"/> ; ses écritures passent par l'unité d'écriture du socle (<c>db.Unite()</c>).
/// </summary>
public interface ITraitementLong
{
    /// <summary>Code unique du traitement (« comptabilite.export »), enregistré avec la tâche.</summary>
    string Code { get; }

    /// <summary>
    /// Code du module facultatif qui porte le traitement (<c>IModulesActifs</c>, Q16) : inactif à la prise de la tâche,
    /// elle finit en ERREUR MODULE_INACTIF sans exécution. Null : module obligatoire.
    /// </summary>
    string? ModuleFacultatif => null;

    /// <summary>Le traitement se laisse arrêter en cours d'exécution (Q8) ; sinon seule une tâche en attente s'annule.</summary>
    bool Arretable => false;

    /// <summary>Délai des commandes SQL dans la portée de la tâche (Q19) : celui de la requête la plus lourde du traitement.</summary>
    TimeSpan DelaiCommandes => LimitesTraitement.DelaiCommandesDefaut;

    /// <summary>
    /// Clé de périmètre calculée depuis la demande : deux demandes de même code et même clé sont identiques (rattachées
    /// si la première attend, mises en file derrière si elle tourne : D3, Q2). Chaîne stable (éléments triés).
    /// </summary>
    string CleDePerimetre(JsonElement parametres);

    /// <summary>
    /// Exécute le traitement et rend son résultat JSON court (compteurs, identifiants, rapport tronqué, Q14) ou null.
    /// Une exception met la tâche en ERREUR (message masqué) ; une annulation de <see cref="ContexteTraitement.JetonArret"/>
    /// la met en ARRETE (traitement arrêtable seulement).
    /// </summary>
    Task<JsonNode?> ExecuterAsync(ContexteTraitement contexte, CancellationToken ct);
}
