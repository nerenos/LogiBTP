namespace LogiBTP.Annuaire;

// Codes du module Annuaire, répliqués dans modules/annuaire/js/src/codes.js (parité vérifiée par CodesTests.cs).

/// <summary>Codes d'erreur testés par l'interface.</summary>
public static class ErreursAnnuaire
{
    public const string DoublonSiret = "DOUBLON_SIRET";
    public const string DoublonNom = "DOUBLON_NOM";
    public const string DoublonContact = "DOUBLON_CONTACT";
}

/// <summary>Usages des coordonnées saisies à la création rapide d'un contact (rattachement au tiers).</summary>
public static class UsagesContact
{
    public const string Email = "PRO";
    public const string Telephone = "PRO";
}
