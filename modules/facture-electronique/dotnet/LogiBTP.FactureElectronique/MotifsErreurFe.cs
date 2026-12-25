namespace LogiBTP.FactureElectronique;

/// <summary>
/// Motif lisible d'un flux en erreur (T1223d, S16-6) : libellé du code (motif d'accusé de la plateforme ou erreur du
/// module) suivi du message reçu. Mêmes libellés que <c>facture_electronique.motifs_accuse</c> et
/// <c>facture_electronique.motifs_erreur</c> du dictionnaire (js/personnalisation/fr.json, parité testée).
/// </summary>
public static class MotifsErreurFe
{
    /// <summary>Refus reçu sans aucun détail : le dire, au lieu d'un accusé « Error » seul.</summary>
    public const string SansMotif = "La plateforme a refusé le flux sans donner de motif";

    public static readonly IReadOnlyDictionary<string, string> Accuse = new Dictionary<string, string>
    {
        [MotifAccuse.PjVide] = "Pièce jointe vide",
        [MotifAccuse.TypePj] = "Type de pièce jointe refusé",
        [MotifAccuse.FluxVide] = "Flux vide",
        [MotifAccuse.AutreErreurTechnique] = "Autre erreur technique",
        [MotifAccuse.SchemaInvalide] = "Schéma invalide",
        [MotifAccuse.TailleDepassee] = "Taille dépassée",
        [MotifAccuse.TypeFlux] = "Type de flux erroné",
        [MotifAccuse.FluxExistant] = "Flux déjà déposé",
        [MotifAccuse.Virus] = "Virus détecté",
        [MotifAccuse.Empreinte] = "Empreinte différente",
        [MotifAccuse.CdvStatutInvalide] = "Statut invalide",
        [MotifAccuse.CdvStatutErreur] = "Statut en erreur",
        [MotifAccuse.CdvRegle] = "Règle du cycle de vie non respectée",
        [MotifAccuse.CdvAccesRefuse] = "Accès refusé à la facture",
        [MotifAccuse.CdvMontant] = "Montant erroné",
    };

    public static readonly IReadOnlyDictionary<string, string> Erreurs = new Dictionary<string, string>
    {
        [ErreurFe.XmlIllisible] = "Fichier XML illisible",
        [ErreurFe.SyntaxeInconnue] = "Format de facture non pris en charge",
        [ErreurFe.XsdInvalide] = "Fichier non conforme au format",
        [ErreurFe.ProfilInconnu] = "Profil de facture inconnu",
        [ErreurFe.DonneeInvalide] = "Donnée absente ou illisible",
        [ErreurFe.PdfIllisible] = "PDF illisible",
        [ErreurFe.XmlAbsent] = "PDF sans facture électronique",
        [ErreurFe.ConnecteurInconnu] = "Plateforme inconnue",
        [ErreurFe.ParametreConnecteur] = "Paramètres de la plateforme incomplets",
        [ErreurFe.FonctionNonPriseEnCharge] = "Fonction non offerte par la plateforme",
        [ErreurFe.DemandeInvalide] = "Demande invalide",
        [ErreurFe.RequeteRefusee] = "Demande refusée par la plateforme",
        [ErreurFe.NonAuthentifie] = "Connexion à la plateforme refusée ou expirée",
        [ErreurFe.AccesRefusePlateforme] = "Accès refusé par la plateforme",
        [ErreurFe.RessourceIntrouvable] = "Introuvable sur la plateforme",
        [ErreurFe.DelaiDepasse] = "La plateforme n'a pas répondu à temps",
        [ErreurFe.FichierTropGros] = "Fichier trop volumineux",
        [ErreurFe.DonneesIncoherentes] = "Données incohérentes selon la plateforme",
        [ErreurFe.TropDeRequetes] = "Trop de demandes à la plateforme",
        [ErreurFe.ErreurPlateforme] = "Erreur de la plateforme",
        [ErreurFe.PlateformeIndisponible] = "Plateforme indisponible",
        [ErreurFe.ReponseIllisible] = "Réponse de la plateforme illisible",
        [ErreurFe.FactureEnDouble] = "Facture déjà enregistrée",
    };

    /// <summary>« Libellé : message » ; le message seul s'il répète le libellé ; un code inconnu (propre à une plateforme) reste tel quel.</summary>
    public static string Lisible(string code, string? message)
    {
        var libelle = Accuse.GetValueOrDefault(code) ?? Erreurs.GetValueOrDefault(code) ?? code;
        var texte = message?.Trim();
        return string.IsNullOrEmpty(texte) || texte.Equals(libelle, StringComparison.OrdinalIgnoreCase) ? libelle : $"{libelle} : {texte}";
    }
}
