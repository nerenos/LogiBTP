using LogiBTP.Annuaire;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;

namespace LogiBTP.Annuaire.Web;

/// <summary>
/// Saisie d'un contact créé à la volée pour un tiers : individu existant (IndId) ou nouvel individu (civilité, prénom,
/// nom), fonction et coordonnées du rattachement (e-mail, téléphone) ; Confirme : malgré des individus de même nom.
/// </summary>
public sealed class SaisieContact
{
    public long? IndId { get; set; }
    public string? Civilite { get; set; }
    public string? Prenom { get; set; }
    public string? Nom { get; set; }
    public string? Fonction { get; set; }
    public string? Email { get; set; }
    public string? Telephone { get; set; }
    public bool Confirme { get; set; }
}

/// <summary>Individu de même nom qu'un nouveau contact ; Rattache : déjà contact du tiers.</summary>
public sealed record DoublonContact(long Id, string NomComplet, string? Personnes, string? Email, string? Telephone, bool Rattache);

/// <summary>
/// Création rapide d'un contact (ex. depuis l'entête d'un document) : même modèle que les tiers provisoires — doublons
/// proposés avant la création (409 DOUBLON_CONTACT, individus de même nom en détail), puis rattachement écrit par la
/// même voie que l'onglet Contacts de la fiche (EcrireRattachements : nouvel individu, coordonnées du rattachement).
/// </summary>
public partial class ServiceAnnuaire
{
    /// <summary>Individus dont le nom et le prénom contiennent ceux saisis (sans accents), ceux du tiers d'abord.</summary>
    public virtual async Task<List<DoublonContact>> DoublonsContact(long perId, string? prenom, string? nom, CancellationToken ct)
    {
        var mots = Mots($"{prenom} {nom}");
        if (mots.Count == 0) return [];
        var p = new List<object?> { perId };
        string P(object? v) { p.Add(v); return $"@p{p.Count - 1}"; }
        var conditions = mots.Take(8).Select(m => $"f_annuaire_normaliser(concat_ws(' ', i.ind_nom, i.ind_prenom)) LIKE '%' || f_annuaire_normaliser({P(m)}) || '%'");
        var lignes = await Lire($"""
            SELECT i.*, EXISTS (SELECT 1 FROM rattachement r WHERE r.rat_ind_id = i.ind_id AND r.rat_per_id = @p0) AS rattache
            FROM v_annuaire_individus i WHERE {string.Join(" AND ", conditions)}
            ORDER BY rattache DESC, i.ind_nom, i.ind_prenom, i.ind_id LIMIT 10
            """, p, ct);
        return lignes.Select(l =>
        {
            var r = VersResumeIndividu(l);
            return new DoublonContact(r.Id, r.NomComplet, r.Personnes, r.Email, r.Telephone, l.GetValueOrDefault("rattache") is true);
        }).ToList();
    }

    /// <summary>
    /// Nouveau contact du tiers : individu existant (déjà rattaché : rattachement rendu tel quel) ou nouvel individu (nom
    /// obligatoire ; individus de même nom : 409 DOUBLON_CONTACT sauf confirmation). Premier contact du tiers : principal.
    /// Résout avec le rattachement créé (ind_id, individu, coordonnées).
    /// </summary>
    public virtual async Task<RattachementDto> CreerContact(long perId, SaisieContact saisie, Utilisateur u, CancellationToken ct)
    {
        if (!await db.Personnes.AnyAsync(p => p.PerId == perId, ct)) throw ExceptionMetier.Introuvable($"Personne {perId}");
        var rattachement = new SaisieRattachement
        {
            Fonction = Texte(saisie.Fonction),
            Principal = !await db.Rattachements.AnyAsync(r => r.RatPerId == perId && r.RatPrincipal && r.RatActif, ct),
        };
        if (Texte(saisie.Email) is { } email)
            rattachement.Coordonnees.Add(new SaisieCoordonnee { Nature = "EMAIL", Usage = UsagesContact.Email, Principal = true, Valeur = email });
        if (Texte(saisie.Telephone) is { } tel)
            rattachement.Coordonnees.Add(new SaisieCoordonnee { Nature = "TELEPHONE", Usage = UsagesContact.Telephone, Principal = true, Valeur = tel });
        if (saisie.IndId is { } ind)
        {
            var existant = await db.Rattachements.Where(r => r.RatPerId == perId && r.RatIndId == ind).Select(r => (long?)r.RatId).FirstOrDefaultAsync(ct);
            if (existant is { } ratId) return (await RattachementsDe([ratId], ct))[0];
            rattachement.IndId = ind;
        }
        else
        {
            var nom = Texte(saisie.Nom) ?? throw Validation("Nom obligatoire", "nom", "OBLIGATOIRE", "Nom du contact obligatoire");
            if (!saisie.Confirme && await DoublonsContact(perId, saisie.Prenom, nom, ct) is { Count: > 0 } doublons)
                throw ExceptionMetier.Conflit(ErreursAnnuaire.DoublonContact, "Des individus de même nom existent déjà : vérifiez avant de créer", new { individus = doublons });
            rattachement.NouvelIndividu = new NouvelIndividu { Civilite = Texte(saisie.Civilite), Prenom = Texte(saisie.Prenom), Nom = nom };
        }
        await EcrireRattachements("personne", perId, [rattachement], u, ct);
        // Rattachement écrit à l'instant, dans la même transaction : le dernier du tiers.
        var cree = await db.Rattachements.Where(r => r.RatPerId == perId).MaxAsync(r => r.RatId, ct);
        return (await RattachementsDe([cree], ct))[0];
    }
}
