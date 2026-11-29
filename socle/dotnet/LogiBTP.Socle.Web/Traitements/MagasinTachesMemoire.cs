using Microsoft.AspNetCore.Http;
using System.Text;

namespace LogiBTP.Socle.Web.Traitements;

/// <summary>
/// Magasin des tâches en mémoire : une liste par base (D2), pour les tests et le développement sans module Traitement.
/// Mêmes règles que le magasin PostgreSQL (rattachement, prise, plafond, arrêt, taille du résultat) ; verrou unique.
/// </summary>
public sealed class MagasinTachesMemoire(TimeProvider? horloge = null) : IMagasinTaches
{
    private readonly TimeProvider horloge = horloge ?? TimeProvider.System;
    private readonly Lock verrou = new();
    private readonly Dictionary<string, List<Tache>> bases = [];

    private List<Tache> Base(SocieteCourante s) => bases.TryGetValue(s.Base ?? "", out var l) ? l : bases[s.Base ?? ""] = [];

    private DateTimeOffset Maintenant => horloge.GetUtcNow();

    private static void Remplacer(List<Tache> liste, Tache avant, Tache apres) => liste[liste.IndexOf(avant)] = apres;

    private Tache Trouver(SocieteCourante s, Guid id) =>
        Base(s).FirstOrDefault(t => t.Id == id)
        ?? throw new ExceptionMetier(StatusCodes.Status404NotFound, ErreursTraitement.TraitementIntrouvable, "Traitement introuvable");

    public Task<(Tache Tache, bool Rattachee)> CreerOuRattacherAsync(SocieteCourante societe, DemandeTache demande, CancellationToken ct)
    {
        lock (verrou)
        {
            var liste = Base(societe);
            var attente = liste.FirstOrDefault(t => t.Etat == EtatsTraitement.EnAttente && t.Identique(demande.Code, demande.Cle));
            if (attente is not null)
            {
                var compte = demande.Demandeur.Code;
                if (attente.Concerne(compte)) return Task.FromResult((attente, true));
                var rattachee = attente with { Rattaches = [.. attente.Rattaches, compte] };
                Remplacer(liste, attente, rattachee);
                return Task.FromResult((rattachee, true));
            }
            var tache = new Tache
            {
                Id = Guid.NewGuid(),
                Code = demande.Code,
                Cle = demande.Cle,
                Parametres = demande.Parametres,
                Demandeur = demande.Demandeur,
                Noeud = demande.Noeud,
                Action = demande.Action,
                Arretable = demande.Arretable,
                DemandeLe = Maintenant,
            };
            liste.Add(tache);
            return Task.FromResult((tache, false));
        }
    }

    public Task<Tache?> PrendreAsync(SocieteCourante societe, string instance, int plafondBase, CancellationToken ct)
    {
        lock (verrou)
        {
            var liste = Base(societe);
            var enCours = liste.Where(t => t.Etat == EtatsTraitement.EnCours).ToList();
            if (enCours.Count >= plafondBase) return Task.FromResult<Tache?>(null);
            // La liste est dans l'ordre de création : la première éligible est la plus ancienne.
            var candidate = liste.FirstOrDefault(t => t.Etat == EtatsTraitement.EnAttente && !enCours.Any(e => e.Identique(t.Code, t.Cle)));
            if (candidate is null) return Task.FromResult<Tache?>(null);
            var prise = candidate with { Etat = EtatsTraitement.EnCours, Instance = instance, CommenceLe = Maintenant, Battement = Maintenant };
            Remplacer(liste, candidate, prise);
            return Task.FromResult<Tache?>(prise);
        }
    }

    public Task<bool> AvancerAsync(SocieteCourante societe, Guid id, AvancementTraitement avancement, CancellationToken ct)
    {
        lock (verrou)
        {
            var t = Trouver(societe, id);
            if (t.Etat != EtatsTraitement.EnCours) return Task.FromResult(t.ArretDemande);
            var etape = avancement.Etape is { Length: > LimitesTraitement.LongueurMaxEtape } e ? e[..LimitesTraitement.LongueurMaxEtape] : avancement.Etape;
            Remplacer(Base(societe), t, t with { Etape = etape, Faits = avancement.Faits, Total = avancement.Total, Battement = Maintenant });
            return Task.FromResult(t.ArretDemande);
        }
    }

    public Task<Tache> TerminerAsync(SocieteCourante societe, Guid id, string? resultat, string etat, CancellationToken ct)
    {
        if (etat is not (EtatsTraitement.Termine or EtatsTraitement.Arrete)) throw new ArgumentException("État final attendu : TERMINE ou ARRETE", nameof(etat));
        if (resultat is not null && Encoding.UTF8.GetByteCount(resultat) > LimitesTraitement.TailleMaxResultat)
            throw new ArgumentException($"Résultat de plus de {LimitesTraitement.TailleMaxResultat} octets : garder le produit lourd dans le module", nameof(resultat));
        lock (verrou)
        {
            var t = Trouver(societe, id);
            if (t.Etat != EtatsTraitement.EnCours) throw new InvalidOperationException($"Tâche {id} non en cours ({t.Etat})");
            var finie = t with { Etat = etat, Resultat = resultat, FiniLe = Maintenant, Battement = Maintenant };
            Remplacer(Base(societe), t, finie);
            return Task.FromResult(finie);
        }
    }

    public Task<Tache> EchouerAsync(SocieteCourante societe, Guid id, string code, string message, CancellationToken ct)
    {
        lock (verrou)
        {
            var t = Trouver(societe, id);
            if (t.EstFinale) throw new InvalidOperationException($"Tâche {id} déjà finie ({t.Etat})");
            var masque = Masquage.Texte(message) ?? "";
            if (masque.Length > LimitesTraitement.LongueurMaxMessage) masque = masque[..LimitesTraitement.LongueurMaxMessage];
            var finie = t with { Etat = EtatsTraitement.Erreur, ErreurCode = code, ErreurMessage = masque, FiniLe = Maintenant };
            Remplacer(Base(societe), t, finie);
            return Task.FromResult(finie);
        }
    }

    public Task<Tache> DemanderArretAsync(SocieteCourante societe, Guid id, CancellationToken ct)
    {
        lock (verrou)
        {
            var t = Trouver(societe, id);
            Tache apres;
            if (t.Etat == EtatsTraitement.EnAttente) apres = t with { Etat = EtatsTraitement.Arrete, ArretDemande = true, FiniLe = Maintenant };
            else if (t.Etat == EtatsTraitement.EnCours && t.Arretable) apres = t with { ArretDemande = true };
            else throw ExceptionMetier.Conflit(ErreursTraitement.TraitementNonArretable, "Ce traitement ne peut pas être arrêté");
            Remplacer(Base(societe), t, apres);
            return Task.FromResult(apres);
        }
    }

    public Task<Tache?> LireAsync(SocieteCourante societe, Guid id, CancellationToken ct)
    {
        lock (verrou) return Task.FromResult(Base(societe).FirstOrDefault(t => t.Id == id));
    }

    public Task<IReadOnlyList<Tache>> ListerAsync(SocieteCourante societe, FiltreTaches filtre, CancellationToken ct)
    {
        lock (verrou)
        {
            IEnumerable<Tache> q = Base(societe);
            if (filtre.Compte is not null) q = q.Where(t => t.Concerne(filtre.Compte));
            if (filtre.Etats is { Count: > 0 }) q = q.Where(t => filtre.Etats.Contains(t.Etat));
            if (filtre.DepuisLe is { } depuis) q = q.Where(t => !t.EstFinale || t.FiniLe >= depuis);
            // Plus récentes d'abord : la liste est dans l'ordre de création.
            return Task.FromResult<IReadOnlyList<Tache>>([.. q.Reverse().Take(Math.Max(1, filtre.Limite))]);
        }
    }

    public Task<int> InterrompreAsync(SocieteCourante societe, DateTimeOffset battementAvant, CancellationToken ct)
    {
        lock (verrou)
        {
            var liste = Base(societe);
            var perimees = liste.Where(t => t.Etat == EtatsTraitement.EnCours && (t.Battement ?? DateTimeOffset.MinValue) < battementAvant).ToList();
            foreach (var t in perimees) Remplacer(liste, t, t with { Etat = EtatsTraitement.Interrompu, FiniLe = Maintenant });
            return Task.FromResult(perimees.Count);
        }
    }

    public Task<int> PurgerAsync(SocieteCourante societe, DateTimeOffset finiAvant, CancellationToken ct)
    {
        lock (verrou) return Task.FromResult(Base(societe).RemoveAll(t => t.EstFinale && t.FiniLe < finiAvant));
    }
}
