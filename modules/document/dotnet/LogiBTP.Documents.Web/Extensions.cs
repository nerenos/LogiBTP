using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using LogiBTP.Socle;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace LogiBTP.Documents.Web;

/// <summary>Branchement du module Document dans une application ASP.NET Core.</summary>
public static class Extensions
{
    /// <summary>
    /// Enregistre les services du module pour une spécialisation donnée : contexte EF, spécialisation,
    /// handlers (standard et facture d'avancement), persistance, services de documents et de transformations.
    /// Le contexte doit déjà être enregistré (AddDbContext) sous son type concret.
    /// </summary>
    public static IServiceCollection AddModuleDocument<TDoc, TLigne, TComplet, TContexte, TSpecialisation>(this IServiceCollection services)
        where TDoc : Document, new()
        where TLigne : DocumentLigne, new()
        where TComplet : DocumentComplet<TDoc, TLigne>, new()
        where TContexte : DocumentDbContext<TDoc, TLigne>
        where TSpecialisation : SpecialisationDocument<TDoc, TLigne, TComplet>, new()
    {
        services.AddScoped<DocumentDbContext<TDoc, TLigne>>(sp => sp.GetRequiredService<TContexte>());
        services.AddSingleton<TSpecialisation>();
        services.AddSingleton<SpecialisationDocument<TDoc, TLigne, TComplet>>(sp => sp.GetRequiredService<TSpecialisation>());
        services.AddSingleton<NettoyageHtml>();
        services.AddSingleton<IDocumentHandler<TDoc, TLigne>>(sp =>
            new HandlerStandard<TDoc, TLigne>(sp.GetRequiredService<TSpecialisation>().Calculer));
        services.AddSingleton<IDocumentHandler<TDoc, TLigne>>(sp =>
            new HandlerFactureAvancement<TDoc, TLigne>(sp.GetRequiredService<TSpecialisation>().Calculer));
        services.AddSingleton<RegistreHandlers<TDoc, TLigne>>();
        services.AddScoped<PersistanceDocument<TDoc, TLigne, TComplet>>();
        services.AddScoped<DocumentService<TDoc, TLigne, TComplet>>();
        services.AddScoped<TransformationService<TDoc, TLigne, TComplet>>();
        services.AddScoped<VerrouDocumentService<TDoc, TLigne, TComplet>>();
        services.AddScoped<TracabiliteService<TDoc, TLigne, TComplet>>();
        services.AddScoped<AffichageDocumentService<TDoc, TLigne>>();
        services.AddScoped<ReferentielsDocument<TDoc, TLigne>>();
        services.AddScoped<ZonesEnteteDocument<TDoc, TLigne>>();
        services.AddTraitement<TraitementTransformationMultiple<TDoc, TLigne, TComplet>>();
        return services;
    }

    /// <summary>Routes HTTP du module Document (paramétrage, documents, transformations, cas de test).</summary>
    public static RouteGroupBuilder MapModuleDocument<TDoc, TLigne, TComplet>(this RouteGroupBuilder api)
        where TDoc : Document, new()
        where TLigne : DocumentLigne, new()
        where TComplet : DocumentComplet<TDoc, TLigne>, new()
    {
        // Paramétrage : le client construit l'écran à partir de la définition du type.
        api.MapGet("/types-document", async (DocumentDbContext<TDoc, TLigne> db, CancellationToken ct) =>
            await db.TypesDocument.AsNoTracking().Where(t => t.TydActif).OrderBy(t => t.TydFamille).ThenBy(t => t.TydId).ToListAsync(ct));
        api.MapGet("/types-document/{code}/textes", (string code, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.TextesType(code, ct));
        api.MapPut("/types-document/{code}/textes", (string code, TextesType t, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.EnregistrerTextesType(code, t, Utilisateur.Depuis(http), ct));
        api.MapGet("/types-document/{code}/definition", (string code, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Definition(code, Utilisateur.Depuis(http), ct));
        api.MapGet("/unites", async (DocumentDbContext<TDoc, TLigne> db, CancellationToken ct) =>
            await db.Unites.AsNoTracking().Where(x => x.UntActif).OrderBy(x => x.UntOrdre).ThenBy(x => x.UntCode).ToListAsync(ct));
        // Référentiels paramétrables (écriture : administrateur) : unités (décimales, synonymes), modes de règlement,
        // numérotation des types (format, remise à zéro, reprise du dernier rang).
        api.MapGet("/unites/parametrage", (ReferentielsDocument<TDoc, TLigne> s, CancellationToken ct) => s.Unites(ct));
        api.MapPut("/unites/parametrage", (List<UniteDto> v, HttpContext http, ReferentielsDocument<TDoc, TLigne> s, CancellationToken ct) =>
            s.EnregistrerUnites(v, Utilisateur.Depuis(http), ct));
        api.MapGet("/modes-reglement", (ReferentielsDocument<TDoc, TLigne> s, CancellationToken ct) => s.Modes(true, ct));
        api.MapPut("/modes-reglement", (List<ModeReglementDto> v, HttpContext http, ReferentielsDocument<TDoc, TLigne> s, CancellationToken ct) =>
            s.EnregistrerModes(v, Utilisateur.Depuis(http), ct));
        api.MapGet("/types-document/numerotation", (ReferentielsDocument<TDoc, TLigne> s, CancellationToken ct) => s.Numerotations(ct));
        api.MapPut("/types-document/{code}/numerotation", (string code, NumerotationSaisie v, HttpContext http, ReferentielsDocument<TDoc, TLigne> s, CancellationToken ct) =>
            s.EnregistrerNumerotation(code, v, Utilisateur.Depuis(http), ct)).EnTransaction();

        // Affichage de la saisie : étiquettes de lignes, couleurs des modes de vente, modèles, vues de colonnes.
        api.MapGet("/etiquettes-ligne", (AffichageDocumentService<TDoc, TLigne> s, CancellationToken ct) => s.Etiquettes(ct));
        api.MapPut("/etiquettes-ligne", (List<EtiquetteDto> l, HttpContext http, AffichageDocumentService<TDoc, TLigne> s, CancellationToken ct) => s.EnregistrerEtiquettes(l, Utilisateur.Depuis(http), ct));
        api.MapGet("/couleurs-type-prix", (AffichageDocumentService<TDoc, TLigne> s, CancellationToken ct) => s.CouleursTypePrix(ct));
        api.MapPut("/couleurs-type-prix", (List<CouleurTypePrixDto> l, HttpContext http, AffichageDocumentService<TDoc, TLigne> s, CancellationToken ct) => s.EnregistrerCouleurs(l, Utilisateur.Depuis(http), ct));
        api.MapGet("/styles-lignes", (AffichageDocumentService<TDoc, TLigne> s, CancellationToken ct) => s.StylesLignes(ct));
        api.MapPut("/styles-lignes", (List<StyleParametre> l, HttpContext http, AffichageDocumentService<TDoc, TLigne> s, CancellationToken ct) => s.EnregistrerStylesLignes(l, Utilisateur.Depuis(http), ct));
        // Zones supplémentaires d'entête (colonnes x_ de document ; administrateur) : registre, création, modification, retrait.
        api.MapGet("/zones-entete", (HttpContext http, ZonesEnteteDocument<TDoc, TLigne> s, CancellationToken ct) => s.Lister(Utilisateur.Depuis(http), ct));
        api.MapPost("/zones-entete", (DemandeZoneEntete d, HttpContext http, ZonesEnteteDocument<TDoc, TLigne> s, CancellationToken ct) => s.Creer(d, Utilisateur.Depuis(http), ct));
        api.MapPut("/zones-entete/{colonne}", (string colonne, ModificationZoneEntete m, HttpContext http, ZonesEnteteDocument<TDoc, TLigne> s, CancellationToken ct) =>
            s.Modifier(colonne, m, Utilisateur.Depuis(http), ct));
        api.MapDelete("/zones-entete/{colonne}", async (string colonne, HttpContext http, ZonesEnteteDocument<TDoc, TLigne> s, CancellationToken ct) =>
        {
            await s.Supprimer(colonne, Utilisateur.Depuis(http), ct);
            return Results.NoContent();
        });
        api.MapGet("/modeles-document", (AffichageDocumentService<TDoc, TLigne> s, CancellationToken ct) => s.Modeles(ct));
        api.MapGet("/vues-document", (string? type, HttpContext http, AffichageDocumentService<TDoc, TLigne> s, CancellationToken ct) => s.Vues(type, Utilisateur.Depuis(http), ct));
        api.MapPut("/vues-document", (VueDocumentDto v, HttpContext http, AffichageDocumentService<TDoc, TLigne> s, CancellationToken ct) => s.EnregistrerVue(v, Utilisateur.Depuis(http), ct));
        api.MapDelete("/vues-document/{id:int}", async (int id, HttpContext http, AffichageDocumentService<TDoc, TLigne> s, CancellationToken ct) =>
        {
            await s.SupprimerVue(id, Utilisateur.Depuis(http), ct);
            return Results.NoContent();
        });

        // Documents
        api.MapGet("/documents", (string? type, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.Lister(type, ct));
        api.MapGet("/documents/{id:long}", async (long id, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
        {
            var c = await s.Charger(id, ct);
            await s.VerifierDroit(Utilisateur.Depuis(http), c.Document.EntTydId, ActionsDroits.Consulter, ct);
            await s.AjouterAvertissementsOuverture(c, ct);
            return c;
        });
        api.MapPost("/documents", async (CreationDocument c, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
        {
            var d = await s.Creer(c, Utilisateur.Depuis(http), ct);
            return Results.Created($"/api/documents/{d.Document.EntId}", d);
        });
        // Création et contenu en une transaction (import) : le créateur n'a pas de verrou à prendre sur un document neuf.
        api.MapPost("/documents/avec-contenu", (CreationAvecContenu<TComplet> c, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.CreerAvecContenu(c, Utilisateur.Depuis(http), ct));
        api.MapPut("/documents/{id:long}", async (long id, TComplet d, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, VerrouDocumentService<TDoc, TLigne, TComplet> v, CancellationToken ct) =>
        {
            var u = Utilisateur.Depuis(http);
            await v.Controler(id, u, ct);
            return await s.Enregistrer(id, d, u, ct);
        });
        // Verrou de modification : état, prise, libération, déverrouillage manuel.
        api.MapGet("/documents/{id:long}/verrou", (long id, Guid? jeton, HttpContext http, VerrouDocumentService<TDoc, TLigne, TComplet> v, CancellationToken ct) =>
            v.Etat(id, jeton, Utilisateur.Depuis(http), ct));
        api.MapPost("/documents/{id:long}/verrou", (long id, DemandeVerrouDocument d, HttpContext http, VerrouDocumentService<TDoc, TLigne, TComplet> v, CancellationToken ct) =>
            v.Verrouiller(id, d, Utilisateur.Depuis(http), ct));
        api.MapDelete("/documents/{id:long}/verrou", async (long id, Guid jeton, VerrouDocumentService<TDoc, TLigne, TComplet> v, CancellationToken ct) =>
        {
            await v.Deverrouiller(id, jeton, ct);
            return Results.NoContent();
        });
        api.MapDelete("/documents/{id:long}/verrou/force", async (long id, HttpContext http, VerrouDocumentService<TDoc, TLigne, TComplet> v, CancellationToken ct) =>
        {
            await v.Forcer(id, Utilisateur.Depuis(http), ct);
            return Results.NoContent();
        });
        // vide=true : pièce créée puis quittée sans rien enregistrer, retirée par son auteur (409 si elle a servi).
        api.MapDelete("/documents/{id:long}", async (long id, bool? vide, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
        {
            await s.Supprimer(id, Utilisateur.Depuis(http), ct, vide ?? false);
            return Results.NoContent();
        });
        // Cycle de vie : envoi d'un document approuvé, validation du tiers, rejet (motif).
        api.MapPost("/documents/{id:long}/envoyer", (long id, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Envoyer(id, Utilisateur.Depuis(http), ct));
        api.MapPost("/documents/{id:long}/valider-tiers", (long id, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.ValiderTiers(id, Utilisateur.Depuis(http), ct));
        api.MapPut("/documents/{id:long}/numero", (long id, DemandeNumero d, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.ChangerNumero(id, d, Utilisateur.Depuis(http), ct));
        api.MapPost("/documents/{id:long}/devalider", (long id, DemandeRejet d, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Devalider(id, d.Motif, Utilisateur.Depuis(http), ct));
        api.MapPost("/documents/{id:long}/rejeter", (long id, DemandeRejet d, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Rejeter(id, d.Motif, Utilisateur.Depuis(http), ct));
        // Avertissements de gestion avant une action (VALIDER, TRANSFORMER) : l'utilisateur choisit de poursuivre.
        api.MapGet("/documents/{id:long}/avertissements", (long id, string action, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Avertissements(id, action.ToUpperInvariant(), ct));
        api.MapPost("/documents/{id:long}/valider", (long id, DemandeVersion v, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Valider(id, v, Utilisateur.Depuis(http), ct));
        api.MapPost("/documents/{id:long}/indices", (long id, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.CreerIndice(id, Utilisateur.Depuis(http), ct));
        api.MapPost("/documents/{id:long}/reference", (long id, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.DesignerReference(id, Utilisateur.Depuis(http), ct));
        api.MapPost("/documents/{id:long}/copie", (long id, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Copier(id, Utilisateur.Depuis(http), ct));
        api.MapGet("/documents/{id:long}/historique", async (long id, HttpContext http, DocumentDbContext<TDoc, TLigne> db, DocumentService<TDoc, TLigne, TComplet> s,
            TracabiliteService<TDoc, TLigne, TComplet> t, CancellationToken ct) =>
        {
            var tyd = await db.Documents.AsNoTracking().Where(d => d.EntId == id).Select(d => (int?)d.EntTydId).FirstOrDefaultAsync(ct)
                ?? throw ExceptionMetier.Introuvable($"Document {id}");
            await s.VerifierDroit(Utilisateur.Depuis(http), tyd, ActionsDroits.Consulter, ct);
            return await t.Versions(id, ct);
        });
        // Détail d'une entrée de l'historique, à la demande : champs d'entête et lignes changés par l'action (consultation).
        api.MapGet("/documents/{id:long}/historique/{hisId:long}/detail", (long id, long hisId, HttpContext http, TracabiliteService<TDoc, TLigne, TComplet> t,
            CancellationToken ct) => t.Changements(id, hisId, Utilisateur.Depuis(http), ct));
        // Traçabilité : origine d'un import, documents liés, historique.
        api.MapGet("/documents/{id:long}/tracabilite", (long id, TracabiliteService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.Lire(id, ct));
        api.MapPut("/documents/{id:long}/origine", async (long id, OrigineDocumentDto o, HttpContext http, TracabiliteService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
        {
            await s.EnregistrerOrigine(id, o, Utilisateur.Depuis(http), ct);
            return Results.NoContent();
        });
        // Version enregistrée (instantané complet : entête, lignes, compléments, clés de ventilation) : droit de consultation
        // du document ; l'écran de restauration la recharge dans l'éditeur, enregistrée ensuite comme toute modification.
        api.MapGet("/historique/{hisId:long}", async (long hisId, HttpContext http, DocumentDbContext<TDoc, TLigne> db, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
        {
            if (await db.Historiques.AsNoTracking().FirstOrDefaultAsync(h => h.HisId == hisId, ct) is not { } h) return Results.NotFound();
            var tyd = await db.Documents.AsNoTracking().Where(d => d.EntId == h.HisEntId).Select(d => (int?)d.EntTydId).FirstOrDefaultAsync(ct);
            if (tyd is not int t) return Results.NotFound();
            await s.VerifierDroit(Utilisateur.Depuis(http), t, ActionsDroits.Consulter, ct);
            return Results.Ok(h);
        });

        // Transformations, suivi des reliquats, soldes, archivage
        api.MapPost("/documents/{id:long}/transformer", (long id, DemandeTransformation d, HttpContext http, TransformationService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Transformer(id, d, Utilisateur.Depuis(http), ct));
        api.MapGet("/documents/{id:long}/suivi", async (long id, DocumentService<TDoc, TLigne, TComplet> docs, TransformationService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            await s.Suivi(await docs.Charger(id, ct), ct));
        api.MapPost("/lignes/{ligId:long}/soldes", async (long ligId, DemandeSolde d, HttpContext http, TransformationService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
        {
            await s.Solder(ligId, d, Utilisateur.Depuis(http), ct);
            return Results.NoContent();
        });
        // Solde à la main d'une pièce validée : une ligne (et son annulation), ou toutes les lignes ouvertes (clôture).
        api.MapPost("/documents/{id:long}/lignes/{ligId:long}/solder", (long id, long ligId, MotifSolde m, HttpContext http, TransformationService<TDoc, TLigne, TComplet> s,
            CancellationToken ct) => s.SolderLignes(id, ligId, m.Motif, Utilisateur.Depuis(http), ct));
        api.MapDelete("/documents/{id:long}/lignes/{ligId:long}/solder", (long id, long ligId, HttpContext http, TransformationService<TDoc, TLigne, TComplet> s,
            CancellationToken ct) => s.AnnulerSolde(id, ligId, Utilisateur.Depuis(http), ct));
        api.MapPost("/documents/{id:long}/clore", (long id, MotifSolde m, HttpContext http, TransformationService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.SolderLignes(id, null, m.Motif, Utilisateur.Depuis(http), ct));
        // Plusieurs documents sources : création (une section par source), ajout à un brouillon, documents en attente.
        // Au-delà de TraitementTransformationMultiple.SeuilSynchrone sources : traitement long (202, lot 16), contrôles rapides avant.
        api.MapPost("/documents/plusieurs", async (DemandeTransformationMultiple d, HttpContext http, TransformationService<TDoc, TLigne, TComplet> s,
            CancellationToken ct) =>
        {
            var u = Utilisateur.Depuis(http);
            // Résolus à la demande : un hôte sans traitements longs (tests, outils) garde la route synchrone.
            var traitements = http.RequestServices.GetService<ServiceTraitements>();
            if (traitements is null || d.Sources.Distinct().Count() <= TraitementTransformationMultiple<TDoc, TLigne, TComplet>.SeuilSynchrone)
                return Results.Ok(await s.TransformerPlusieurs(d, u, ct));
            await s.ControlerPlusieurs(d, u, ct);
            return await traitements.SoumettreEtAccepterAsync(http.RequestServices.GetRequiredService<SocieteCourante>(), u, TraitementsDocument.TransformationMultiple,
                TraitementTransformationMultiple<TDoc, TLigne, TComplet>.Ecrire(d), "", ActionsDroits.Creer, ct);
        });
        api.MapPost("/documents/{id:long}/sources", (long id, DemandeSources d, HttpContext http, TransformationService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.AjouterSources(id, d.Sources, Utilisateur.Depuis(http), ct));
        api.MapGet("/documents/en-attente", (int cible, long? tiers, TransformationService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.EnAttente(cible, tiers, ct));
        // Condition et mode de règlement du tiers choisi sur une pièce pas encore enregistrée (B1228A-M7) : aperçu de l'échéancier.
        api.MapGet("/documents/reglement-tiers", async (long tiers, int type, DocumentDbContext<TDoc, TLigne> db, SpecialisationDocument<TDoc, TLigne, TComplet> s,
            CancellationToken ct) => Results.Ok(await s.ReglementTiersAsync(db, new TDoc { EntTiersId = tiers, EntTydId = type }, ct) ?? new ReglementTiers(null, null)));
        api.MapGet("/documents/{id:long}/restes", (long id, TransformationService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.Restes(id, ct));
        api.MapGet("/parametres-documents/seuils-solde", (DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.LireSeuilsSolde(ct));
        api.MapPut("/parametres-documents/seuils-solde", (SeuilsSolde v, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.EnregistrerSeuilsSolde(v, Utilisateur.Depuis(http), ct));
        // Règles des documents à trois niveaux (écriture : administrateur).
        api.MapGet("/regles-documents", (DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.Regles.Lire(ct));
        api.MapPut("/regles-documents", (List<RegleSaisie> v, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Regles.Enregistrer(v, Utilisateur.Depuis(http), ct));
        // Conditions de paiement (écriture : administrateur) et échéancier des pièces.
        api.MapGet("/conditions-paiement", (DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.Echeancier.Conditions(true, ct));
        api.MapPut("/conditions-paiement", (List<ConditionPaiementDto> v, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Echeancier.EnregistrerConditions(v, Utilisateur.Depuis(http), ct));
        api.MapGet("/parametres-documents/conditions-paiement", (DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.Echeancier.Defauts(ct));
        api.MapPut("/parametres-documents/conditions-paiement", (ConditionsDefaut v, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.Echeancier.EnregistrerDefauts(v, Utilisateur.Depuis(http), ct));
        api.MapPut("/documents/{id:long}/echeances", (long id, List<EcheanceSaisie> v, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.ModifierEcheances(id, v, Utilisateur.Depuis(http), ct));
        api.MapPost("/documents/{id:long}/echeances/recalculer", (long id, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            s.RecalculerEcheances(id, Utilisateur.Depuis(http), ct));
        api.MapGet("/documents/{id:long}/lot-archivage", (long id, TransformationService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.LotArchivage(id, ct));

        // Calcul serveur sans enregistrement et arbitrage des écarts
        api.MapPost("/calcul", (TComplet d, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.Recalculer(d, ct));
        api.MapPost("/cas-test", async (ArbitrageEcarts a, HttpContext http, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) =>
            Results.Ok(new { cas_id = await s.EnregistrerCasTest(a, Utilisateur.Depuis(http), ct) }));
        api.MapGet("/cas-test/{id:long}/export", (long id, DocumentService<TDoc, TLigne, TComplet> s, CancellationToken ct) => s.ExporterCasTest(id, ct));
        return api;
    }
}
