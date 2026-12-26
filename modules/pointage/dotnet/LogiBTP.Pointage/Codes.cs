namespace LogiBTP.Pointage;

// Codes du module Pointage, répliqués dans modules/pointage/js/src/codes.js (parité vérifiée par CodesTests.cs).

/// <summary>États d'une demande de congé.</summary>
public static class EtatConge
{
    public const string Demande = "DEMANDE";
    public const string Valide = "VALIDE";
    public const string Refuse = "REFUSE";
    public const string Annule = "ANNULE";
}

/// <summary>Codes d'erreur testés par l'interface.</summary>
public static class ErreursPointage
{
    public const string PoiValide = "POI_VALIDE";
    public const string BorneJeton = "BORNE_JETON";
    public const string RepasDeja = "REPAS_DEJA";
    public const string RepasHorsEquipe = "REPAS_HORS_EQUIPE";
    public const string CngJourPointe = "CNG_JOUR_POINTE";
    /// <summary>Congé validé, annulé ou modifié sur des jours déjà validés par le RH (T1225a, Q3).</summary>
    public const string CngSemaineValidee = "CNG_SEMAINE_VALIDEE";
}
