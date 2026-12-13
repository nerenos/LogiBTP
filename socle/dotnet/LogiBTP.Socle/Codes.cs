namespace LogiBTP.Socle;

// Codes communs aux modules, répliqués dans socle/js/src/codes.js (parité vérifiée par CodesTests.cs).

/// <summary>Niveau d'une notification ou d'une alerte (du moins au plus pressant).</summary>
public static class NiveauNotification
{
    public const string Info = "INFO";
    public const string Attention = "ATTENTION";
    public const string Urgent = "URGENT";

    public static readonly string[] Tous = [Info, Attention, Urgent];
}

/// <summary>Profils connus du code (les autres profils sont du paramétrage) : ADMIN = profil total, BORNE = saisies d'une borne.</summary>
public static class Profils
{
    public const string Admin = "ADMIN";
    public const string Borne = "BORNE";
}

/// <summary>
/// Actions des droits (contrat <c>IDroits</c>) : les sept actions du modèle en cascade, les actions propres à un nœud
/// (RGPD, SUPERVISER, USURPER) et les noms employés par les modules, ramenés au modèle par le module Droits.
/// </summary>
public static class ActionsDroits
{
    public const string Consulter = "CONSULTER";
    public const string Modifier = "MODIFIER";
    public const string Valider = "VALIDER";
    public const string Creer = "CREER";
    public const string Supprimer = "SUPPRIMER";
    public const string Deverrouiller = "DEVERROUILLER";
    public const string Forcer = "FORCER";
    public const string Rgpd = "RGPD";
    public const string Superviser = "SUPERVISER";
    public const string Usurper = "USURPER";
    public const string Parametrer = "PARAMETRER";
    public const string Voir = "VOIR";
    public const string Transformer = "TRANSFORMER";
    public const string Approuver = "APPROUVER";
    public const string Devalider = "DEVALIDER";
    public const string Debloquer = "DEBLOQUER";
    public const string Confidentiel = "CONFIDENTIEL";
    /// <summary>Modifier le code d'une fiche déjà créée (module Fiche).</summary>
    public const string ModifierCode = "MODIFIER_CODE";

    /// <summary>Actions du modèle, en cascade (l'interface coche les précédentes).</summary>
    public static readonly IReadOnlyList<string> Cascade = [Consulter, Modifier, Valider, Creer, Supprimer, Deverrouiller, Forcer];
}

/// <summary>Portées d'une action accordée par le module Droits (de la plus étroite à la plus large).</summary>
public static class PorteesDroits
{
    public const string Soi = "SOI";
    public const string Equipe = "EQUIPE";
    public const string Service = "SERVICE";
    public const string Tout = "TOUT";
}

/// <summary>Niveaux de confidentialité (GED, modèles d'édition), du plus ouvert au plus strict.</summary>
public static class NiveauConfidentialite
{
    public const string Public = "PUBLIC";
    public const string Interne = "INTERNE";
    public const string Confidentiel = "CONFIDENTIEL";
    public const string Secret = "SECRET";

    public static readonly string[] Tous = [Public, Interne, Confidentiel, Secret];
}

/// <summary>
/// Erreurs communes de l'enregistrement des données (socle <c>LogiBTP.Socle.Donnees</c>) : refus de la base traduits
/// (<c>ErreursBase</c>) et refus de saisie (422 VALIDATION, détails = erreurs par champ).
/// </summary>
public static class ErreursEnregistrement
{
    /// <summary>Saisie refusée par les contrôles du serveur : détails = liste d'erreurs par champ (champ, code, message).</summary>
    public const string Validation = "VALIDATION";
    /// <summary>Unicité (23505), 409.</summary>
    public const string Doublon = "DOUBLON";
    /// <summary>Clé étrangère (23503) : élément utilisé ailleurs, ou lié introuvable, 409.</summary>
    public const string Utilise = "UTILISE";
    /// <summary>Valeur refusée par la base (NOT NULL, CHECK, conversion, trigger), 422.</summary>
    public const string Valeur = "VALEUR";
    /// <summary>Code d'une erreur par champ : valeur obligatoire.</summary>
    public const string Obligatoire = "OBLIGATOIRE";
    /// <summary>Élément d'un traitement en lot en erreur technique (journalisée).</summary>
    public const string Erreur = "ERREUR";
    /// <summary>Code d'une erreur par champ : texte trop long.</summary>
    public const string Longueur = "LONGUEUR";
    /// <summary>Code d'une erreur par champ : valeur hors des valeurs admises (liste, bornes, format).</summary>
    public const string Format = "FORMAT";
    /// <summary>Code d'une erreur par champ : élément lié introuvable.</summary>
    public const string Inconnu = "INCONNU";
}

/// <summary>
/// Types d'écriture de l'API : chaque route d'écriture en déclare un (registre de l'application, vérifié au démarrage),
/// qui fixe son format d'échange et de contrôle (voir <c>documentation/conception/plans/enregistrement-donnees.md</c>).
/// Refus de tout type : <c>{ status, code, title, details }</c> ; 422 VALIDATION : <c>details</c> = erreurs par champ.
/// </summary>
public static class TypesEcriture
{
    /// <summary>Fiche (module Fiche) : valeurs par colonne et champs gérés, une transaction ; erreurs par champ.</summary>
    public const string Fiche = "FICHE";
    /// <summary>Document (module Document) : entête, lignes et pied, une transaction ; messages du moteur par ligne.</summary>
    public const string Document = "DOCUMENT";
    /// <summary>Paramétrage : table ou liste de valeurs enregistrée entière, une transaction ; erreurs par champ (rang.champ).</summary>
    public const string Parametrage = "PARAMETRAGE";
    /// <summary>Action sur un élément (statut, rattachement, saisie ponctuelle) : une transaction ; erreurs par champ.</summary>
    public const string Action = "ACTION";
    /// <summary>Traitement en lot : une transaction par élément, rapport par élément (RapportLot).</summary>
    public const string Lot = "LOT";
    /// <summary>Fichier déposé (GED, import) : fichier et métadonnées, une transaction ; erreurs par champ.</summary>
    public const string Fichier = "FICHIER";
    /// <summary>Session, préférences et connexions (authentification, préférences du compte) : hors données métier.</summary>
    public const string Session = "SESSION";
    /// <summary>Lecture envoyée par POST (critères ou contenu dans le corps : aperçu, calcul, liste) : rien n'est écrit.</summary>
    public const string Lecture = "LECTURE";
}

/// <summary>Origine d'une écriture (module MCP : agents IA connectés) : qui a réellement agi.</summary>
public static class OrigineEcriture
{
    public const string Humain = "HUMAIN";
    public const string Agent = "AGENT";
    public const string Usurpation = "USURPATION";
    public const string Service = "SERVICE";
}

/// <summary>Garde-fous activables sur la délégation d'un agent (données sensibles, actions à effet externe, volume).</summary>
public static class GardeFou
{
    public const string Rgpd = "RGPD";
    public const string Tiers = "TIERS";
    public const string Salaries = "SALARIES";
    public const string Paie = "PAIE";
    public const string Couts = "COUTS";
    public const string GedConfidentiel = "GED_CONFIDENTIEL";
    public const string CrmNotes = "CRM_NOTES";
    public const string Envoi = "ENVOI";
    public const string Validation = "VALIDATION";
    public const string Volume = "VOLUME";
    public const string Facturation = "FACTURATION";
}

/// <summary>Modèles de plafond d'une délégation d'agent.</summary>
public static class ModelePlafond
{
    public const string Lecture = "LECTURE";
    public const string Preparation = "PREPARATION";
    public const string CommeMoi = "COMME_MOI";
    public const string SurMesure = "SUR_MESURE";
}

/// <summary>Erreurs communes de la délégation à un agent (403).</summary>
public static class ErreursAgent
{
    /// <summary>Action ou route hors du plafond de la délégation.</summary>
    public const string AgentInterdit = "AGENT_INTERDIT";
    /// <summary>Action arrêtée par un garde-fou actif de la délégation.</summary>
    public const string AgentGardeFou = "AGENT_GARDE_FOU";
}

/// <summary>
/// États d'une tâche de traitement long. EN_ATTENTE et EN_COURS sont actifs ; les quatre autres sont finaux
/// (ERREUR : échec du traitement ; INTERROMPU : l'API s'est arrêtée en cours de route ; ARRETE : arrêt demandé).
/// </summary>
public static class EtatsTraitement
{
    public const string EnAttente = "EN_ATTENTE";
    public const string EnCours = "EN_COURS";
    public const string Termine = "TERMINE";
    public const string Erreur = "ERREUR";
    public const string Interrompu = "INTERROMPU";
    public const string Arrete = "ARRETE";

    public static readonly string[] Tous = [EnAttente, EnCours, Termine, Erreur, Interrompu, Arrete];

    /// <summary>Un état final ne change plus.</summary>
    public static bool EstFinal(string etat) => etat is Termine or Erreur or Interrompu or Arrete;
}

/// <summary>Erreurs du suivi des traitements longs.</summary>
public static class ErreursTraitement
{
    /// <summary>Tâche inconnue de la base (404).</summary>
    public const string TraitementIntrouvable = "TRAITEMENT_INTROUVABLE";
    /// <summary>Arrêt demandé pour un traitement en cours qui ne se déclare pas arrêtable, ou une tâche déjà finie (409).</summary>
    public const string TraitementNonArretable = "TRAITEMENT_NON_ARRETABLE";
    /// <summary>Code de traitement qu'aucun module n'a déclaré (404).</summary>
    public const string TraitementInconnu = "TRAITEMENT_INCONNU";
    /// <summary>Relance d'une tâche qui n'est pas finie (409).</summary>
    public const string TraitementNonRelancable = "TRAITEMENT_NON_RELANCABLE";
    /// <summary>Module facultatif du traitement inactif à la prise de la tâche (Q16).</summary>
    public const string ModuleInactif = "MODULE_INACTIF";
    /// <summary>Droit du demandeur retiré entre la demande et l'exécution (Q13).</summary>
    public const string AccesRefuse = "ACCES_REFUSE";
    /// <summary>Exception du traitement sans code métier.</summary>
    public const string TraitementEchec = "TRAITEMENT_ECHEC";
    /// <summary>Résultat du traitement de plus de 16 Ko (Q14).</summary>
    public const string ResultatTropGros = "TRAITEMENT_RESULTAT_TROP_GROS";
}

/// <summary>Sujets de la diffusion en temps réel communs aux modules.</summary>
public static class SujetsDiffusion
{
    /// <summary>État et avancement des tâches de traitement long (identifiant, code, état, pourcentage seulement).</summary>
    public const string Traitements = "traitements";
}
