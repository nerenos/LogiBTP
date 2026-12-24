using LogiBTP.Api.Btp;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Chaîne des demandes de validation (campagne T1223d, plan 1, lot 3) : une demande a toujours quelqu'un pour la recevoir.</summary>
public sealed class ChaineValidationTests
{
    private const long Moi = 7, Chef = 21, Directeur = 30, Gerant = 40, Comptable = 41;
    private const int Achats = 3, Logistique = 8, Direction = 1;
    private static readonly List<Valideur> Tous = [new(Gerant, "Gérant", Direction), new(Comptable, "Comptable", null)];

    private static List<ServiceValidation> Services(long? achats = null, long? logistique = null, long? direction = null) =>
        [new(Direction, "Direction", direction, null), new(Achats, "Achats", achats, Direction), new(Logistique, "Logistique", logistique, Direction)];

    private static void Verifier(ChaineValidation c, int? srv, long? responsable, params long[] destinataires)
    {
        Assert.Equal((srv, responsable), (c.SrvId, c.ResponsableId));
        Assert.Equal(destinataires, c.Destinataires);
    }

    [Fact]
    public void Responsable_du_service_de_la_piece() =>
        Verifier(DemandesValidationBtp.Chaine(Achats, Moi, Logistique, Services(achats: Gerant, logistique: Chef), Tous), Achats, Gerant);

    [Fact]
    public void Piece_sans_responsable_celui_du_service_du_demandeur()
    {
        Verifier(DemandesValidationBtp.Chaine(Achats, Moi, Logistique, Services(logistique: Gerant), Tous), Achats, Gerant);
        Verifier(DemandesValidationBtp.Chaine(null, Moi, Logistique, Services(logistique: Gerant), Tous), Logistique, Gerant);
    }

    [Fact]
    public void Aucun_responsable_tous_les_valideurs()
    {
        Verifier(DemandesValidationBtp.Chaine(Achats, Moi, Logistique, Services(), Tous), Achats, null, Gerant, Comptable);
        // Ni service de la pièce ni du demandeur : celui d'un valideur (une tâche sans responsable a un service).
        Verifier(DemandesValidationBtp.Chaine(null, Moi, null, Services(), Tous), Direction, null, Gerant, Comptable);
        Verifier(DemandesValidationBtp.Chaine(null, null, null, Services(), []), null, null);
    }

    [Fact]
    public void Responsable_qui_ne_peut_pas_valider_les_valideurs_aussi() =>
        Verifier(DemandesValidationBtp.Chaine(Achats, Moi, null, Services(achats: Chef), Tous), Achats, Chef, Gerant, Comptable);

    [Fact]
    public void Demandeur_responsable_de_son_service_celui_du_parent()
    {
        Verifier(DemandesValidationBtp.Chaine(null, Moi, Logistique, Services(logistique: Moi, direction: Directeur), [.. Tous, new(Directeur, "Directeur", 1)]), Logistique, Directeur);
        Verifier(DemandesValidationBtp.Chaine(null, Moi, Logistique, Services(logistique: Moi, direction: Moi), Tous), Logistique, null, Gerant, Comptable);
    }

    [Fact]
    public void Demandeur_jamais_destinataire_de_sa_demande() =>
        Verifier(DemandesValidationBtp.Chaine(Achats, Gerant, null, Services(), Tous), Achats, null, Comptable);
}
