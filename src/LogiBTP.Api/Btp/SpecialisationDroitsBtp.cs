using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Droits.Web;
using LogiBTP.Socle.Web;
using LogiBTP.Socle;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Module Droits spécialisé pour le BTP : catalogue (modules, types de documents par famille, types de fiches, fonctions
/// d'administration) et rattachement de chaque route /api à un nœud. Conventions des modules : documents/{famille}/{code}
/// (module Document), fiches/{type} (module Fiche), crm (module CRM), pointage (module Pointage).
/// </summary>
public sealed class SpecialisationDroitsBtp : SpecialisationDroits
{
    private static readonly string[] Cycle = [.. ActionsDroits.Cascade];
    private static readonly string[] Simple = [ActionsDroits.Consulter, ActionsDroits.Modifier, ActionsDroits.Creer, ActionsDroits.Supprimer];
    private static readonly string[] Fiche = [.. Simple, ActionsDroits.Deverrouiller, ActionsDroits.Rgpd, ActionsDroits.ModifierCode];
    private static readonly string[] Lecture = [ActionsDroits.Consulter, ActionsDroits.Modifier];

    private static readonly Dictionary<string, string> Familles = new()
    {
        ["V"] = "Ventes", ["A"] = "Achats", ["T"] = "Sous-traitance", ["S"] = "Stock", ["E"] = "Exécution",
    };

    private sealed record TypeLu(string Code, string Libelle, string Famille);
    private sealed record FicheLue(string Code, string Libelle);

    public override async Task<IReadOnlyList<NoeudCatalogue>> CatalogueAsync(IServiceProvider services, CancellationToken ct)
    {
        var db = services.GetRequiredService<LogiBtpContext>();
        var types = await db.Database.SqlQueryRaw<TypeLu>("SELECT tyd_code AS \"Code\", tyd_libelle AS \"Libelle\", tyd_famille AS \"Famille\" FROM type_document ORDER BY tyd_famille, tyd_code").ToListAsync(ct);
        var fiches = await db.Database.SqlQueryRaw<FicheLue>("SELECT tyf_code AS \"Code\", tyf_libelle AS \"Libelle\" FROM type_fiche WHERE tyf_actif ORDER BY tyf_libelle").ToListAsync(ct);
        var n = new List<NoeudCatalogue>
        {
            new("documents", "Documents", Cycle, Icone: "📄", Aide: "Pièces de vente, d'achat, de stock, d'exécution et de sous-traitance"),
        };
        foreach (var f in types.Select(t => t.Famille).Distinct())
        {
            n.Add(new(FamillesDocument.NoeudDroits(f), Familles.GetValueOrDefault(f, f), Cycle));
            n.AddRange(types.Where(t => t.Famille == f).Select(t => new NoeudCatalogue(FamillesDocument.NoeudDroits(f, t.Code), t.Libelle, Cycle)));
        }
        n.Add(new("fiches", "Fiches", Fiche, Icone: "🗂", Aide: "Salariés, matériels, tiers, structure des affaires, éléments de bibliothèque ; Modifier le code : changer le code d'une fiche déjà créée"));
        n.AddRange(fiches.Select(f => new NoeudCatalogue($"fiches/{f.Code}", f.Libelle, Fiche)));
        n.AddRange(
        [
            new(MontantsVente.Noeud, "Montants de vente", [ActionsDroits.Consulter], Icone: "💰",
                Aide: "Refusé : prix de vente, coefficients et totaux des ventes masqués dans les listes, les fiches, la bibliothèque, les pièces de vente (alors en lecture seule) et les échéances ; relances, rentabilité et édition des ventes refusées ; prix d'achat et de revient visibles"),
            new("listes", "Listes", Lecture, Icone: "📋", Aide: "Listes de données (vues, recherche, saisie en liste)"),
            new("structure", "Structure des affaires", Simple, Icone: "🏗", Aide: "Rattachements, marchés, acomptes, intervenants"),
            new("annuaire", "Annuaire", Simple, Icone: "📇"),
            new("bibliotheque", "Bibliothèque", Simple, Icone: "📚"),
            new("ged", "GED", Simple, Icone: "🗄"),
            new("editions", "Éditions", Simple, Icone: "🖨"),
            new("ressources", "Ressources", Simple, Icone: "🧰", Aide: "Habilitations, équipes, missions d'intérim, services"),
            new(Equipes.Noeud, "Équipes (toutes)", [ActionsDroits.Consulter, ActionsDroits.Modifier, ActionsDroits.Creer], Icone: "👷",
                Aide: "Refusé par défaut : composer les équipes de tous les services ; sans lui, chaque responsable de service compose celles de son service"),
            new("calendriers", "Calendriers", Simple, Icone: "📅"),
            new("crm", "CRM", [.. Simple, ActionsDroits.Superviser, ActionsDroits.Rgpd], Icone: "💬",
                Aide: "Superviser : voir les notes de tous ; RGPD : lever le masquage des notes privées"),
            new("reglement", "Règlements", [.. Simple, ActionsDroits.Forcer], Icone: "💶",
                Aide: "Forcer : payer un tiers dont le paiement est bloqué (sous-traitant non conforme), avec un motif gardé avec le règlement"),
            new(SpecialisationRelanceBtp.Noeud, "Relances", [ActionsDroits.Consulter, ActionsDroits.Creer, ActionsDroits.Valider], Portee: true, Icone: "📨",
                Aide: "Devis envoyés et factures à reste échu ; Créer : préparer un lot ; Valider : envoyer, noter une relance faite, saisir un numéro de recommandé ; portée : pièces dont on est le chargé (soi, son équipe, son service) ou tout"),
            new(SpecialisationFactureElectroniqueBtp.Noeud, "Facturation électronique", Lecture, Icone: "🧾",
                Aide: "Flux émis et reçus de la plateforme agréée, statuts, chronologie des pièces ; Modifier : nouvelle tentative, dépôt et import manuels, relève ; paramètres de la plateforme : nœud Paramètres"),
            new("execution", "Exécution", Simple, Icone: "🧭"),
            new(SpecialisationExecutionBtp.NoeudControle, "Contrôle du N+1 des étapes d'ordres", [ActionsDroits.Valider], Portee: true,
                Aide: "En plus du responsable du service porteur et de ses délégués : portée service (ordres des services dont on est membre) ou tout"),
            new("execution/sav", "Interventions SAV sur le terrain", Simple, Aide: "Refusé par défaut : ses interventions dans « Mon terrain », compte rendu, bon signé par le client"),
            new("sous_traitance", "Sous-traitance", Simple, Icone: "🤝"),
            new("stock", "Stock", Simple, Icone: "📦"),
            new("sav", "SAV : équipements installés", Simple, Icone: "🛠", Aide: "Numéros de série posés chez les clients : garantie, retrait, remplacement"),
            new(SpecialisationRentabiliteBtp.Noeud, "Rentabilité", Lecture, Portee: true, Icone: "📈",
                Aide: "Suivi économique des chantiers ; portée : soi (chantiers dont on est chargé d'affaires, conducteur ou responsable de l'affaire) ou tout ; Modifier : recalculer"),
            new(SpecialisationRentabiliteBtp.NoeudCouts, "Coûts (PA / PR) dans le détail des chiffres", [ActionsDroits.Consulter],
                Aide: "Refusé : les PA et PR sont masqués dans la page des faits et le rapprochement (les autres écrans gardent leurs montants)"),
            new(SpecialisationRentabiliteBtp.NoeudPrevisions, "Saisies prévisionnelles", Simple,
                Aide: "Budget d'un avenant en négociation, facture non parvenue… : créer, modifier, solder, supprimer une saisie sur les chantiers visibles"),
            new(SpecialisationRentabiliteBtp.NoeudFacturation, "Prévisionnel de facturation", Lecture,
                Aide: "Montants à facturer par chantier et par mois ; Modifier : enregistrer une nouvelle version de la prévision"),
            new("comptabilite", "Comptabilité", Simple, Icone: "📒", Aide: "Plan comptable, comptes des tiers, TVA et catégories de TVA"),
            new("pointage", "Pointage MO", [ActionsDroits.Consulter, ActionsDroits.Modifier, ActionsDroits.Valider, ActionsDroits.Creer, ActionsDroits.Supprimer], Portee: true, Icone: "⏱",
                Aide: "Portée : soi (ses heures), son équipe (chef du jour), son service (responsable), tout"),
            new("pointage/saisie_libre", "Saisie libre du terrain", [ActionsDroits.Creer], Portee: true,
                Aide: "Travail non planifié saisi sur le terrain : soi (seul), son équipe (le chef compose l'équipe de la tâche)"),
            new("pointage/bornes", "Bornes d'atelier", Simple, Aide: "Appareils, PIN, paramétrage des bornes"),
            new(SpecialisationListeBtp.NoeudRepas, "Liste des repas des salariés", [ActionsDroits.Consulter], Aide: "Repas déclarés par salarié et par période (réservé aux droits RH) ; refusé : la liste des repas répond 403"),
            new("planning", "Planning", Simple, Icone: "📆"),
            new("terrain", "Application de terrain", [ActionsDroits.Consulter], Icone: "📱", Aide: "Ses tâches du planning, leur adresse, leur contact et les pièces diffusées sur le terrain"),
            new("terrain/livraison", "Réception de livraison sur le terrain", [ActionsDroits.Creer], Aide: "Bon de livraison en brouillon depuis une commande du chantier, validé au bureau"),
            new("terrain/demande", "Demandes d'approvisionnement sur le terrain", [ActionsDroits.Consulter, ActionsDroits.Creer],
                Aide: "Créer : demande depuis une tâche (ordre E_DAP brouillon) ; Consulter : onglet « Mes demandes »"),
            new("terrain/avancement", "Avancement des tâches sur le terrain", [ActionsDroits.Creer], Aide: "Avancement réel daté d'une tâche de son planning"),
            new("terrain/materiel", "Pointage des matériels sur le terrain", [ActionsDroits.Creer], Aide: "Heures d'engin, compteurs et pleins des matériels d'une tâche"),
            new("mail", "Messagerie", Simple, Icone: "📧"),
            new("connexions", "Connexions externes (OAuth)", Simple, Icone: "🔐"),
            new(SpecialisationMcpBtp.NoeudAgents, "Agents IA (délégations)", [ActionsDroits.Consulter, ActionsDroits.Creer], Icone: "🤖",
                Aide: "Consulter : ses délégations et leur journal ; Créer : déléguer ses droits à un agent IA (dans la limite de son profil) et révoquer ; jamais ouvert à un agent"),
            new("parametres", "Paramètres", Lecture, Icone: "🛠",
                Aide: "Pages de paramétrage (/parametres) : Consulter pour les voir, Modifier pour les enregistrer ; comptes, profils et installation restent à l'administrateur"),
            new("administration", "Administration", Lecture, Icone: "⚙"),
            new("administration/profils", "Profils et droits", Lecture),
            new("administration/comptes", "Comptes utilisateurs", Lecture),
            new("administration/installation", "Installation (certificat, bases, sauvegardes)", Lecture),
        ]);
        return n;
    }

    public override IReadOnlyList<RouteDroits> Routes { get; } =
    [
        new("/api/sante", ModeRoute.Publique),
        new("/api/societe", ModeRoute.Publique),
        new("/api/oauth/retour", ModeRoute.Publique),
        new("/api/pointage/borne", ModeRoute.Publique),
        new("/api/auth", ModeRoute.Session),
        new("/api/auth/comptes", ModeRoute.Module, "administration/comptes"),
        new("/api/auth/personne", ModeRoute.Module, "administration/comptes"),
        new("/api/auth/personnes", ModeRoute.Module, "administration/comptes"),
        new("/api/auth/comptes-api", ModeRoute.Module, "administration/comptes"),
        new("/api/auth/exclusions", ModeRoute.Module, "administration/comptes"),
        new("/api/droits", ModeRoute.Session),
        // Module MCP : délégations et journal de l'utilisateur ; levées par profil réservées à l'administrateur (service).
        new("/api/mcp", ModeRoute.Module, SpecialisationMcpBtp.NoeudAgents),
        new("/api/mcp/delegations/{code}/revoquer", ModeRoute.Action, SpecialisationMcpBtp.NoeudAgents, ActionsDroits.Creer),
        new("/api/mcp/parametres", ModeRoute.Parametrage),
        // File des propositions (lot 10) : ouverte à toute session ; le service filtre par le droit exigé par chaque proposition
        // (nœud et action de l'exécuteur) et refuse tout agent (AGENT_INTERDIT) ; l'acceptation agit sous les droits de l'humain.
        new("/api/mcp/propositions", ModeRoute.Session),
        // Serveur d'autorisation OAuth 2.1 (lot 12) : demande (navigation depuis le client, sans cookie) et jeton (client
        // distant) publics, débit borné par le module ; consentement sous le nœud agents (création d'une délégation) ;
        // liste blanche des clients réservée à l'administrateur (service).
        new("/api/mcp/oauth/authorize", ModeRoute.Publique),
        new("/api/mcp/oauth/token", ModeRoute.Publique),
        new("/api/mcp/oauth/demandes", ModeRoute.Module, SpecialisationMcpBtp.NoeudAgents),
        new("/api/mcp/clients", ModeRoute.Parametrage),
        // Recettes (lot 13) : lues par toute session (bouton « Demander à l'agent » : recettes actives, délégation active),
        // gérées par l'administrateur seul (service : ExigerAdmin) ; jamais par un agent (AGENT_INTERDIT).
        new("/api/mcp/recettes", ModeRoute.Session),
        // Désignation d'un tiers (code, raison sociale d'une personne morale, ville ; particulier : code seul) : qui consulte
        // des pièces en voit les tiers ; lecture seule, ouverte à un agent sous le garde-fou TIERS (plans/mcp.md, lot 6).
        new("/api/designation", ModeRoute.Module, "documents"),
        new("/api/droits/catalogue", ModeRoute.Module, "administration/profils"),
        new("/api/droits/profils", ModeRoute.Module, "administration/profils"),
        new("/api/droits/journal", ModeRoute.Module, "administration/profils"),
        new("/api/modules", ModeRoute.Session),
        new("/api/listes-valeurs", ModeRoute.Session),
        new("/api/installation", ModeRoute.Module, "administration/installation"),
        new("/api/diffusion", ModeRoute.Session),
        // Traitements longs : chacun suit les siens ; consultation, arrêt et relance contrôlés par tâche dans le module (Q4, Q8).
        new("/api/traitements", ModeRoute.Session),
        new("/api/notifications", ModeRoute.Session),
        // Préférences du compte connecté (accueil) : chacun les siennes, sans nœud de droits.
        new("/api/preferences", ModeRoute.Session),
        // Pages de paramétrage : lecture (Consulter sur « parametres ») et écriture (Modifier). Seules les routes qui ne
        // servent que ces pages ; les référentiels lus aussi par les écrans métier restent sous leur module.
        new("/api/parametres-documents", ModeRoute.Parametrage),
        new("/api/regles-documents", ModeRoute.Parametrage),
        new("/api/types-document/numerotation", ModeRoute.Parametrage),
        new("/api/unites/parametrage", ModeRoute.Parametrage),
        new("/api/fiches/{type}/parametrage", ModeRoute.Parametrage),
        new("/api/fiches/{type}/chrono", ModeRoute.Parametrage),
        // Champs supplémentaires en colonnes x_ des fiches : administrateur (u.ExigerAdmin) et droit sur « parametres ».
        new("/api/champs-supplementaires", ModeRoute.Parametrage),
        // Zones supplémentaires d'entête des documents (colonnes x_ de document) : administrateur (u.ExigerAdmin) et droit sur « parametres ».
        new("/api/zones-entete", ModeRoute.Parametrage),
        // Reprise d'une base MDE ou OptimBTP (module Import) : administrateur seul (service : ExigerAdmin).
        new("/api/reprise", ModeRoute.Parametrage),
        new("/api/crm/parametres", ModeRoute.Parametrage),
        new("/api/crm/statuts-visa", ModeRoute.Parametrage),
        new("/api/comptabilite/parametres", ModeRoute.Parametrage),
        new("/api/ged/parametres", ModeRoute.Parametrage),
        new("/api/ged/regles", ModeRoute.Parametrage),
        new("/api/mail/parametres", ModeRoute.Parametrage),
        new("/api/mail/regles", ModeRoute.Parametrage),
        new("/api/oauth/parametres", ModeRoute.Parametrage),
        new("/api/planning/parametres", ModeRoute.Parametrage),
        new("/api/pointage/parametres", ModeRoute.Parametrage),
        new("/api/pointage/sous-types", ModeRoute.Parametrage),
        new("/api/pointage/profils", ModeRoute.Parametrage),
        new("/api/stock/parametres", ModeRoute.Parametrage),
        new("/api/stock/clotures", ModeRoute.Parametrage),
        new("/api/editions-btp/mentions", ModeRoute.Parametrage),
        new("/api/editions/chartes", ModeRoute.Parametrage),
        new("/api/editions/defauts", ModeRoute.Parametrage),
        new("/api/execution/natures-ordres", ModeRoute.Parametrage),
        new("/api/execution/sav-parametres", ModeRoute.Parametrage),
        new("/api/rentabilite/parametres", ModeRoute.Parametrage),
        new("/api/facture-electronique/parametres", ModeRoute.Parametrage),
        new("/api/facture-electronique/annuaire/option", ModeRoute.Parametrage),
        new("/api/facture-electronique/ereporting/option", ModeRoute.Parametrage),
        new("/api/facture-electronique/parametrage", ModeRoute.Parametrage),
        // Module Document : définitions et référentiels lus par la page document.
        new("/api/documents", ModeRoute.Module, "documents"),
        new("/api/calcul", ModeRoute.Module, "documents"),
        new("/api/cas-test", ModeRoute.Module, "documents"),
        new("/api/historique", ModeRoute.Module, "documents"),
        new("/api/lignes", ModeRoute.Module, "documents"),
        new("/api/types-document", ModeRoute.Module, "documents"),
        new("/api/vues-document", ModeRoute.Module, "documents"),
        new("/api/etiquettes-ligne", ModeRoute.Module, "documents"),
        new("/api/couleurs-type-prix", ModeRoute.Module, "documents"),
        new("/api/styles-lignes", ModeRoute.Module, "documents"),
        new("/api/modeles-document", ModeRoute.Module, "documents"),
        new("/api/conditions-paiement", ModeRoute.Module, "documents"),
        new("/api/modes-reglement", ModeRoute.Module, "documents"),
        new("/api/unites", ModeRoute.Module, "documents"),
        new("/api/parametres-documents", ModeRoute.Module, "documents"),
        new("/api/regles-documents", ModeRoute.Module, "documents"),
        new("/api/comptes-comptables", ModeRoute.Module, "documents"),
        new("/api/fiches/{type}", ModeRoute.Module, "fiches/{type}"),
        new("/api/listes", ModeRoute.Module, "listes"),
        // Lectures des listes envoyées en POST (demande dans le corps) : consultation.
        new("/api/listes/lot", ModeRoute.Action, "listes", ActionsDroits.Consulter),
        new("/api/listes/segments", ModeRoute.Action, "listes", ActionsDroits.Consulter),
        new("/api/listes/controle", ModeRoute.Action, "listes", ActionsDroits.Consulter),
        new("/api/listes/agregats", ModeRoute.Action, "listes", ActionsDroits.Consulter),
        new("/api/listes/lignes", ModeRoute.Action, "listes", ActionsDroits.Consulter),
        new("/api/structure", ModeRoute.Module, "structure"),
        // Litige d'une facture reçue : droit sur les documents (et Modifier sur son type, contrôlé par la route).
        new("/api/structure/documents/{id}/litige", ModeRoute.Module, "documents"),
        new("/api/annuaire", ModeRoute.Module, "annuaire"),
        new("/api/entreprises-fr", ModeRoute.Module, "annuaire"),
        new("/api/bibliotheque", ModeRoute.Module, "bibliotheque"),
        // Article provisoire : création en Créer ; validation et fusion en Modifier (le droit de valider est en outre contrôlé par le service).
        new("/api/bibliotheque/elements/provisoire", ModeRoute.Action, "bibliotheque", ActionsDroits.Creer),
        new("/api/bibliotheque/elements/{id}/validation", ModeRoute.Action, "bibliotheque", ActionsDroits.Modifier),
        new("/api/bibliotheque/elements/{id}/fusion", ModeRoute.Action, "bibliotheque", ActionsDroits.Modifier),
        // Lecture groupée des éléments d'un document (POST pour la liste des identifiants).
        new("/api/bibliotheque/elements/lot", ModeRoute.Action, "bibliotheque", ActionsDroits.Consulter),
        new("/api/ged", ModeRoute.Module, "ged"),
        new("/api/editions", ModeRoute.Module, "editions"),
        new("/api/editions-btp", ModeRoute.Module, "editions"),
        new("/api/ressources", ModeRoute.Module, "ressources"),
        new("/api/services", ModeRoute.Module, "ressources"),
        new("/api/calendriers", ModeRoute.Module, "calendriers"),
        new("/api/crm", ModeRoute.Module, "crm"),
        new("/api/reglements", ModeRoute.Module, "reglement"),
        // Module Relances : lecture et suspensions (écriture : toute action d'écriture) ; préparation (POST /lots) : Créer,
        // posé par DroitsRelancesBtp ; annulation de relances proposées : Créer ; envoi, relance notée et numéro : Valider.
        new("/api/relances", ModeRoute.Module, SpecialisationRelanceBtp.Noeud),
        new("/api/relances/lots/{id}/annuler", ModeRoute.Action, SpecialisationRelanceBtp.Noeud, ActionsDroits.Creer),
        new("/api/relances/lots/{id}/valider", ModeRoute.Action, SpecialisationRelanceBtp.Noeud, ActionsDroits.Valider),
        new("/api/relances/{id}/recommande", ModeRoute.Action, SpecialisationRelanceBtp.Noeud, ActionsDroits.Valider),
        new("/api/relances/notees", ModeRoute.Action, SpecialisationRelanceBtp.Noeud, ActionsDroits.Valider),
        // Module Facturation électronique : lecture (flux, détail, fichiers, chronologies, santé, vérification du journal)
        // Consulter ; actions sur un flux (nouvelle tentative, dépôt manuel confirmé, import, relève) : Modifier ; état de
        // l'émission d'une pièce (GET …/documents/{id}/envoi) en lecture, bouton « Émettre » (POST) en écriture (lot 24).
        new("/api/facture-electronique", ModeRoute.Module, SpecialisationFactureElectroniqueBtp.Noeud),
        // Option d'émission : lue par qui valide une facture (la fenêtre dit si elle part aussitôt, B1226C-M5) ; l'écriture
        // reste réservée au paramétrage (ExigerParametrage).
        new("/api/facture-electronique/emission/option", ModeRoute.Module, SpecialisationFactureElectroniqueBtp.Noeud),
        new("/api/facture-electronique/flux/{id}/tentative", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/flux/{id}/relire", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/flux/{id}/depot-manuel", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/flux/{id}/statut", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/documents/{id}/annulation", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/documents/{id}/engagement", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/encaissements/validation", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        // E-reporting (lot 28) : périodes en lecture ; préparation, envoi, correction et relance d'une période : Modifier.
        new("/api/facture-electronique/ereporting/periodes/preparation", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/ereporting/periodes/{id}/envoi", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/ereporting/periodes/{id}/correction", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/ereporting/periodes/{id}/relance", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/import", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/courriels/{id}/facture", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/releve", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/facture-electronique/annuaire/personnes/{id}/verification", ModeRoute.Action, SpecialisationFactureElectroniqueBtp.Noeud, ActionsDroits.Modifier),
        new("/api/execution", ModeRoute.Module, "execution"),
        // Modèles de parcours : lus par la fiche d'exécution d'un chantier (S11-4), écrits par l'administrateur seul (contrôle du service).
        new("/api/execution/parcours-modeles", ModeRoute.Module, "execution"),
        // Agents IA, lot 9 (McpExecutionBtp, lecture seule) : lignes d'un marché pour un ordre filtré, unités de stock d'une pièce,
        // ventilation proposée d'une demande d'appro ; droits du type de pièce vérifiés en plus par la route.
        new("/api/execution/marches", ModeRoute.Module, "execution"),
        new("/api/execution/ordres/{id}/unites-stock", ModeRoute.Module, "execution"),
        new("/api/stock/demandes", ModeRoute.Module, "stock"),
        new("/api/liaisons", ModeRoute.Module, "planning"),
        new("/api/sous-traitance", ModeRoute.Module, "sous_traitance"),
        new("/api/stock", ModeRoute.Module, "stock"),
        new("/api/sav", ModeRoute.Module, "sav"),
        new("/api/comptabilite", ModeRoute.Module, "comptabilite"),
        new("/api/rentabilite", ModeRoute.Module, SpecialisationRentabiliteBtp.Noeud),
        new("/api/rentabilite/previsions", ModeRoute.Module, SpecialisationRentabiliteBtp.NoeudPrevisions),
        new("/api/rentabilite/facturation", ModeRoute.Module, SpecialisationRentabiliteBtp.NoeudFacturation),
        new("/api/stock/bornes", ModeRoute.Module, "pointage/bornes"),
        new("/api/pointage", ModeRoute.Module, "pointage"),
        new("/api/pointage/appareils", ModeRoute.Module, "pointage/bornes"),
        new("/api/pointage/pins", ModeRoute.Module, "pointage/bornes"),
        new("/api/planning", ModeRoute.Module, "planning"),
        new("/api/terrain", ModeRoute.Module, "terrain"),
        // Pointage de la journée sur le terrain : droit de saisie de ses heures (équipe et saisie libre contrôlées ensuite).
        new("/api/terrain/journee", ModeRoute.Action, "pointage", ActionsDroits.Modifier),
        // Étapes, avancement, non-conformités et photos : sur ses ordres et ses tâches seulement (contrôlé par la route).
        new("/api/terrain/etapes", ModeRoute.Action, "terrain", ActionsDroits.Consulter),
        new("/api/terrain/taches", ModeRoute.Action, "terrain", ActionsDroits.Consulter),
        // Réception de pose et demande d'approvisionnement : ordres et chantiers de son planning (contrôlé par la route ;
        // la demande crée un ordre E_DAP sous le droit CREER de son type). Réserves suivies et leur levée
        // (receptions/{ent}/reserves, terrain-suites lot 14) : mêmes règles que la réception.
        new("/api/terrain/receptions", ModeRoute.Action, "terrain", ActionsDroits.Consulter),
        // Demandes : nœud terrain/demande (Consulter : ses demandes ; Créer : nouvelle demande, posé par la route).
        new("/api/terrain/demandes", ModeRoute.Action, "terrain", ActionsDroits.Consulter),
        // Bibliothèque simplifiée (terrain-suites lot 17) : articles des demandes, nœud terrain/demande (Consulter).
        new("/api/terrain/bibliotheque", ModeRoute.Action, "terrain/demande", ActionsDroits.Consulter),
        // SAV du terrain : droit à part, refusé par défaut (T20).
        new("/api/terrain/sav", ModeRoute.Module, "execution/sav"),
        // Livraison : chantiers de son planning (contrôlé par la route), bon brouillon créé par le serveur.
        new("/api/terrain/livraisons", ModeRoute.Action, "terrain/livraison", ActionsDroits.Creer),
        new("/api/mail", ModeRoute.Module, "mail"),
        new("/api/oauth", ModeRoute.Module, "connexions"),
    ];

    /// <summary>Écritures du magasinier sans pièce désignée : création (droit du type contrôlé par le service), calcul, comptoir.</summary>
    private static readonly HashSet<string> EcrituresMagasinier =
    [
        "POST /api/documents", "POST /api/calcul", "POST /api/stock/magasin/sorties", "POST /api/stock/magasin/retours",
    ];

    /// <summary>Écritures du magasinier sur une pièce de stock, un bon de réception ou un retour.</summary>
    private static readonly HashSet<string> EcrituresPieceMagasinier =
    [
        // Suppression : le service la limite à la pièce vide que l'on quitte (SUPPRIMER n'est jamais accordé hors profil).
        "PUT /api/documents/{id}", "DELETE /api/documents/{id}", "POST /api/documents/{id}/valider", "POST /api/documents/{id}/verrou", "DELETE /api/documents/{id}/verrou",
        "POST /api/stock/magasin/sorties/{id}/correction",
    ];

    /// <summary>
    /// Magasinier (campagne T1223c, lot 6, Q1 a) : ses écritures passent le contrôle de route même si son profil n'en a
    /// aucune sur les documents ou le stock ; le droit par type (<see cref="SpecialisationBtp.ActionsAccordeesAsync"/>) et
    /// le comptoir (<see cref="MagasinBtp.PeutGererAsync"/>) restent contrôlés ensuite.
    /// </summary>
    public override async Task<bool> RouteAccordeeAsync(HttpContext http, Utilisateur u, string gabarit, CancellationToken ct)
    {
        var route = $"{http.Request.Method.ToUpperInvariant()} {gabarit}";
        long id = 0;
        var surPiece = EcrituresPieceMagasinier.Contains(route) && long.TryParse(http.Request.RouteValues["id"]?.ToString(), out id);
        if (!surPiece && !EcrituresMagasinier.Contains(route)) return false;
        var db = http.RequestServices.GetRequiredService<LogiBtpContext>();
        if (!await SpecialisationStockBtp.MagasinierAsync(db.Database, u.Code, ct)) return false;
        return !surPiece || await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id
                           WHERE d.ent_id = {id} AND (t.tyd_famille = {FamillesDocument.Stock} OR t.tyd_code = ANY({SpecialisationBtp.PiecesMagasinier}))) AS "Value"
            """).FirstAsync(ct);
    }

    private sealed record ProfilCompte(string Profil, int Nombre);

    public override async Task<IReadOnlyDictionary<string, int>> ComptesParProfilAsync(IServiceProvider services, CancellationToken ct) =>
        (await services.GetRequiredService<LogiBtpContext>().Database
            .SqlQueryRaw<ProfilCompte>("SELECT cpt_profil AS \"Profil\", COUNT(*)::int AS \"Nombre\" FROM compte GROUP BY cpt_profil").ToListAsync(ct))
        .ToDictionary(p => p.Profil, p => p.Nombre);
}
