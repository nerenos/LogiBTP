using LogiBTP.Authentification.Web;
using LogiBTP.Droits.Web;
using LogiBTP.Droits;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Utilisateur d'un traitement long, hors requête (plan « Traitements longs », lot 8, Q13) : à la prise de la tâche, le compte
/// enregistré est relu (actif, valide) et les droits du paramétrage que l'intergiciel des droits pose à chaque requête sont
/// reposés d'après son profil actuel. Service de la portée de la société (sans <c>HttpContext</c>) ; <c>IDroits</c> (module Droits)
/// réévalue ensuite le nœud et l'action de la route d'origine. Un agent IA garde son plafond (jamais de paramétrage).
/// </summary>
public sealed class ReevaluationDroitsBtp(AuthDbContext comptes, ServiceDroits droits, TimeProvider horloge) : IReevaluationDroitsTraitement
{
    public async Task<Utilisateur> ReevaluerAsync(Utilisateur demandeur, CancellationToken ct)
    {
        var code = demandeur.Code.ToLower();
        var compte = await comptes.Comptes.AsNoTracking().FirstOrDefaultAsync(c => c.CptCode.ToLower() == code, ct);
        var aujourdhui = DateOnly.FromDateTime(horloge.GetUtcNow().UtcDateTime);
        if (compte is null || !compte.CptActif || compte.CptValideJusquAu < aujourdhui) throw ExceptionMetier.AccesRefuse("COMPTE_INACTIF");
        // Profil actuel du compte (changé depuis la demande) ; l'usurpation et l'agent de la demande sont conservés.
        var u = demandeur with { Profil = compte.CptProfil };
        var etat = await droits.DroitsAsync(u.Profil, ct);
        return u with
        {
            PeutConsulterParametres = ReglesDroits.Autorise(etat, "parametres", ActionsDroits.Consulter),
            PeutModifierParametres = ReglesDroits.Autorise(etat, "parametres", ActionsDroits.Modifier),
        };
    }
}
