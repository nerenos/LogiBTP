namespace LogiBTP.Socle.Web.Traitements;

/// <summary>
/// Point d'extension (implémenté par le module Droits ou le cœur, service de la portée de la société) : à la prise d'une
/// tâche, complète l'utilisateur refait par <see cref="DemandeurTraitement.Vers"/> avec les droits qu'une requête reçoit
/// de l'authentification (<c>PeutConsulterParametres</c>, <c>PeutModifierParametres</c>…), évalués à l'instant de
/// l'exécution et non à celui de la demande (Q13 a). Sans implémentation, l'utilisateur reste tel que refait.
/// </summary>
public interface IReevaluationDroitsTraitement
{
    Task<Utilisateur> ReevaluerAsync(Utilisateur demandeur, CancellationToken ct);
}
