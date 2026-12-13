using System.Globalization;
using System.Text;
using LogiBTP.Crm;
using LogiBTP.Import;
using LogiBTP.Import.Reprise;

namespace LogiBTP.Api.Reprise;

/// <summary>
/// Suivi des chantiers de l'outil PP de MDE (plan reprise-mde-optim, lot 17, analyse ANALYSE-REPRISE-PP-MDE.md) :
/// <list type="bullet">
/// <item><c>PP_ENTETECHANTIER</c> : cases d'avancement → parcours « SUIVI_MDE » du chantier (une étape par case, service
/// par la table « etape_suivi_chantier ») et état imposé de chaque service (toutes ses cases cochées : terminé ; une
/// partie : en cours) ; note, réunion et fin → note du CRM sur le chantier.</item>
/// <item><c>PP_LIGNECHANTIER</c> : notes du CRM du chantier ; type de note par libellé (MDE n'a pas de code, Q-PP2 : créé
/// s'il manque), service par la table « type_note_suivi », état par la table « etat_note_suivi » ; avec échéance : tâche,
/// sinon action ; rappel avant l'échéance si coché.</item>
/// <item><c>PP_ATELIER</c> : ordres de fabrication (E_OF) du chantier, une étape par poste utilisé (débits KBS, KKS,
/// plasma, montage, soudure ; 0 à faire, 1 en cours, 2 en attente, 3 terminé), opérateur rapproché d'un salarié en ressource.</item>
/// <item><c>PP_FONCTIONINTERLOC</c> : fonctions du contact (DP, commande, facture, SAV, commercial) en commentaire du
/// rattachement ; contact « facture » = contact de relance du tiers s'il n'en a pas.</item>
/// </list>
/// Non repris : <c>PP_PLAN</c> (visas des plans inutilisés, Q-PP3), <c>PP_AUTH</c>, <c>PP_SALARIESFICHEHEURE</c>, <c>PP_SYS</c>.
/// </summary>
public sealed class SuiviChantierMde : IDomaineReprise
{
    public string Code => DomainesReprise.Codes.SuiviChantier;
    public IReadOnlyList<string> Dependances =>
        [DomainesReprise.Codes.Annuaire, DomainesReprise.Codes.Ressources, DomainesReprise.Codes.Structure, DomainesReprise.Codes.PiecesVente];

    public const string Entete = "PP_ENTETECHANTIER";
    public const string Lignes = "PP_LIGNECHANTIER";
    public const string Atelier = "PP_ATELIER";
    public const string Plans = "PP_PLAN";
    public const string Fonctions = "PP_FONCTIONINTERLOC";
    public const string ModeleParcours = "SUIVI_MDE";
    public const string TypeOrdre = "E_OF";
    public const string ElementChantier = "chantier";
    public const string TableEtapes = "etape_suivi_chantier";
    public const string TableTypesNote = "type_note_suivi";
    public const string TableEtatsNote = "etat_note_suivi";
    public const string Motif = "Reprise MDE";

    /// <summary>Cases de <c>PP_ENTETECHANTIER</c>, dans l'ordre du suivi (code de l'étape = nom de la colonne).</summary>
    public static readonly (string Colonne, string Libelle)[] Cases =
    [
        ("RESA", "Réservation"), ("PRINCIPEENVOYE", "Principe envoyé"), ("PRINCIPEVALIDE", "Principe validé"), ("COTES3D", "Cotes 3D"),
        ("DESSIN", "Dessin"), ("FAB", "Fabrication"), ("PEINTURE", "Peinture"), ("POSE", "Pose"), ("PPSPS", "PPSPS"), ("DOE", "DOE"),
        ("RESERVES", "Réserves"), ("TERMINE", "Terminé"),
    ];

    /// <summary>Postes d'une fiche d'atelier : préfixe des colonnes (…ETAT, …OP), code et libellé de l'étape de l'ordre.</summary>
    public static readonly (string Prefixe, string Code, string Libelle)[] Postes =
    [
        ("DEBKBS", "DEBIT_KBS", "Débit KBS"), ("DEBKKS", "DEBIT_KKS", "Débit KKS"), ("DEBPLASMA", "DEBIT_PLASMA", "Débit plasma"),
        ("MONTEUR", "MONTAGE", "Montage"), ("SOUDEUR", "SOUDURE", "Soudure"),
    ];

    /// <summary>Fonctions d'un interlocuteur (<c>PP_FONCTIONINTERLOC</c>) : colonne et libellé.</summary>
    public static readonly (string Colonne, string Libelle)[] FonctionsContact =
        [("DP", "DP"), ("CDE", "commande"), ("FACT", "facture"), ("SAV", "SAV"), ("COMM", "commercial")];

    public async Task ExecuterAsync(ContexteReprise ctx, CancellationToken ct)
    {
        var tables = (await ctx.Lecteur.TablesAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var services = (await SqlReprise.LireAsync(ctx.Unite, "SELECT srv_code, srv_id FROM service", r => (r.GetString(0), r.GetInt32(1)), ct))
            .ToDictionary(x => x.Item1, x => x.Item2, StringComparer.Ordinal);
        var s = new Suivi(ctx, services);
        if (tables.Contains(Entete) || tables.Contains(Lignes)) await s.TypesNoteAsync(ct);
        if (tables.Contains(Entete)) await s.EntetesAsync(ct);
        if (tables.Contains(Lignes)) await s.LignesAsync(ct);
        if (tables.Contains(Atelier)) await s.AtelierAsync(ct);
        if (tables.Contains(Fonctions)) await s.FonctionsAsync(ct);
        if (tables.Contains(Plans))
        {
            var v = ctx.Rapport.Volume(Plans);
            foreach (var _ in await SqlReprise.SourceAsync(ctx, "SELECT ID FROM PP_PLAN", ct)) { v.Lues++; v.Ecartees++; }
            if (v.Lues > 0)
                ctx.Rapport.Signaler(NiveauAnomalie.Information, CodeAnomalie.SansEquivalent, Plans,
                    $"{v.Lues} plan(s) non repris : suivi des visas de plans inutilisé (Q-PP3)");
        }
    }

    /// <summary>Code d'un type de note tiré de son libellé : majuscules sans accent, autres caractères en « _ », 20 caractères.</summary>
    public static string CodeType(string libelle)
    {
        var b = new StringBuilder();
        foreach (var c in libelle.Trim().Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
            b.Append(char.IsAsciiLetterOrDigit(c) ? char.ToUpperInvariant(c) : '_');
        }
        var code = b.ToString().Trim('_');
        return code.Length > 20 ? code[..20] : code;
    }

    /// <summary>Libellés abrégés de MDE développés pour le type de note créé (valeurs lues sur une base réelle).</summary>
    public static readonly IReadOnlyDictionary<string, string> Abreges = new Dictionary<string, string>(StringComparer.Ordinal) { ["FAB"] = "Fabrication" };

    /// <summary>Libellé de type de note utilisable : au moins une lettre (MDE stocke aussi « -1 » ou vide pour « sans type »).</summary>
    public static bool TypeRenseigne(string? source) => source is not null && source.Any(char.IsLetter);

    /// <summary>Libellé lisible d'un libellé MDE en majuscules (« FABRICATION » → « Fabrication », « FAB » → « Fabrication »).</summary>
    public static string Libelle(string source)
    {
        if (Abreges.TryGetValue(source.Trim().ToUpperInvariant(), out var developpe)) return developpe;
        var t = source.Trim().ToLower(CultureInfo.GetCultureInfo("fr-FR"));
        return t.Length == 0 ? t : char.ToUpper(t[0], CultureInfo.GetCultureInfo("fr-FR")) + t[1..];
    }

    /// <summary>
    /// Opérateurs de l'atelier saisis en texte libre dans MDE (« Alex », « Chris/Jerem », « Philippe.m ») rapprochés des
    /// salariés : chaque partie séparée par « / » est cherchée par code, par prénom et nom, puis par prénom seul (sans accent
    /// ni casse ni ponctuation), sinon par son premier mot ; un nom porté par plusieurs salariés n'est pas rapproché.
    /// </summary>
    public sealed class Operateurs
    {
        private readonly Dictionary<string, List<int>> index = new(StringComparer.Ordinal);

        public Operateurs(IEnumerable<(int Id, string Code, string Prenom, string Nom)> salaries)
        {
            foreach (var (id, code, prenom, nom) in salaries)
                foreach (var cle in new[] { code, $"{prenom} {nom}", prenom }.Select(Cle).Where(c => c.Length > 0).Distinct())
                {
                    if (!index.TryGetValue(cle, out var ids)) index[cle] = ids = [];
                    ids.Add(id);
                }
        }

        /// <summary>Lettres et chiffres en minuscules sans accent (« Loïc » → « loic », « Alex.P » → « alexp »).</summary>
        public static string Cle(string texte)
        {
            var b = new StringBuilder();
            foreach (var c in texte.Normalize(NormalizationForm.FormD))
                if (char.IsLetterOrDigit(c)) b.Append(char.ToLowerInvariant(c));
            return b.ToString();
        }

        /// <summary>Premier salarié rapproché (null : aucun) et vrai si le texte désigne ce seul salarié.</summary>
        public (int? Id, bool Seul) Trouver(string texte)
        {
            var parties = texte.Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            foreach (var partie in parties)
            {
                var premier = partie.Split([' ', '.'], StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? partie;
                foreach (var cle in new[] { Cle(partie), Cle(premier) }.Distinct())
                    if (index.TryGetValue(cle, out var ids) && ids.Distinct().Count() == 1)
                        return (ids[0], parties.Length == 1 && cle == Cle(partie));
            }
            return (null, false);
        }
    }

    private sealed class Suivi(ContexteReprise ctx, Dictionary<string, int> services)
    {
        private readonly Dictionary<string, int> types = new(StringComparer.Ordinal);
        private string Auteur => AnnuaireReprise.Couper(ctx.Options.Auteur ?? "reprise", 50)!;

        private int? Service(string? code) => code is not null && services.TryGetValue(code, out var id) ? id : null;

        private int? Chantier(string? code) => code?.Trim() is { Length: > 0 } c ? (int?)ctx.Registre.Trouver(StructureMde.Chantier, c) : null;

        /// <summary>Types de notes des libellés lus (entêtes et lignes) : existant de même libellé ou de même code, sinon créé.</summary>
        public async Task TypesNoteAsync(CancellationToken ct)
        {
            var existants = await SqlReprise.LireAsync(ctx.Unite, "SELECT tno_id, tno_code, tno_libelle FROM crm_type_note",
                r => (Id: r.GetInt32(0), Code: r.GetString(1), Libelle: r.GetString(2)), ct);
            var libelles = new List<string>();
            foreach (var l in await SqlReprise.SourceAsync(ctx, """
                SELECT DISTINCT TYPENOTE FROM PP_LIGNECHANTIER WHERE TYPENOTE IS NOT NULL
                UNION SELECT DISTINCT TYPENOTE FROM PP_ENTETECHANTIER WHERE TYPENOTE IS NOT NULL
                """, ct))
                if (l.Texte("TYPENOTE")?.Trim() is { Length: > 0 } t && TypeRenseigne(t) && !libelles.Contains(t, StringComparer.OrdinalIgnoreCase)) libelles.Add(t);
            var ordre = existants.Count * 10;
            foreach (var source in libelles)
            {
                var code = CodeType(source);
                if (code.Length == 0) continue;
                var existant = existants.FirstOrDefault(e => string.Equals(e.Libelle.Trim(), source, StringComparison.OrdinalIgnoreCase))
                    is { Id: > 0 } x ? x : existants.FirstOrDefault(e => e.Code == code);
                if (existant.Id > 0) { types[source.ToUpperInvariant()] = existant.Id; continue; }
                ordre += 10;
                var id = Convert.ToInt32(await SqlReprise.ScalaireAsync(ctx.Unite,
                    "INSERT INTO crm_type_note (tno_code, tno_libelle, tno_ordre) VALUES ($1, $2, $3) RETURNING tno_id", ct,
                    code, AnnuaireReprise.Couper(Libelle(source), 80), ordre), CultureInfo.InvariantCulture);
                existants.Add((id, code, Libelle(source)));
                types[source.ToUpperInvariant()] = id;
                ctx.Rapport.Forcer("crm_type_note", code, "tno_libelle", Libelle(source));
            }
        }

        /// <summary>Entêtes : note du chantier, parcours et états imposés des services.</summary>
        public async Task EntetesAsync(CancellationToken ct)
        {
            var etapes = new List<(string Code, string Libelle, int? Srv)>();
            var table = ctx.Correspondances.Tables[TableEtapes];
            foreach (var (colonne, libelle) in Cases)
            {
                if (table.Trouver(colonne) is not { } e)
                {
                    ctx.Rapport.Signaler(NiveauAnomalie.Avertissement, ErreurCorrespondance.SansCible, $"{Entete}.{colonne}",
                        $"{TableEtapes} : case « {colonne} » sans service, étape non reprise");
                    continue;
                }
                if (e.Ignorer) continue;
                ctx.Rapport.Appliquer(TableEtapes, e.Source, e.Cible!);
                etapes.Add((colonne, libelle, Service(e.Cible)));
            }

            var volume = ctx.Rapport.Volume(Entete);
            int? modele = null;
            foreach (var l in await SqlReprise.SourceAsync(ctx, "SELECT * FROM PP_ENTETECHANTIER ORDER BY CODE", ct))
            {
                volume.Lues++;
                var emplacement = $"{Entete} {l.Texte("CODE")?.Trim()}";
                if (Chantier(l.Texte("CODE")) is not { } cha)
                {
                    volume.Ecartees++;
                    ctx.Rapport.Signaler(NiveauAnomalie.Avertissement, CodeAnomalie.ValeurInconnue, emplacement, "Chantier inconnu : suivi non repris");
                    continue;
                }
                volume.Ecrites++;

                var autres = new List<string>();
                if (l.Texte("REUNIONCHANTIER")?.Trim() is { Length: > 0 } reunion) autres.Add($"Réunion de chantier : {reunion}");
                if (SourcesRessources.Jour(l, "DATEFIN") is { } fin) autres.Add($"Fin : {fin.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture)}");
                if (!string.IsNullOrWhiteSpace(l.Texte("NOTE")) || autres.Count > 0) await NoteAsync(l, cha, emplacement, autres, ct);

                if (etapes.Count == 0) continue;
                modele ??= await ModeleAsync(etapes, ct);
                var idElement = cha.ToString(CultureInfo.InvariantCulture);
                var parId = Convert.ToInt32(await SqlReprise.ScalaireAsync(ctx.Unite, """
                    INSERT INTO exe_parcours (par_type_element, par_id_element, par_pam_id, par_maj_par) VALUES ($1, $2, $3, $4) RETURNING par_id
                    """, ct, ElementChantier, idElement, modele.Value, Auteur), CultureInfo.InvariantCulture);
                await SqlReprise.ExecuterAsync(ctx.Unite, """
                    INSERT INTO exe_parcours_element_etape (pee_par_id, pee_code, pee_libelle, pee_srv_id, pee_type_ordre, pee_amonts, pee_ordre, pee_etats)
                    SELECT $1, pae_code, pae_libelle, pae_srv_id, pae_type_ordre, pae_amonts, pae_ordre, pae_etats FROM exe_parcours_etape WHERE pae_pam_id = $2
                    """, ct, parId, modele.Value);
                foreach (var g in etapes.Where(e => e.Srv is not null).GroupBy(e => e.Srv!.Value))
                {
                    var cochees = g.Where(e => l.Booleen(e.Code) == true).Select(e => e.Libelle).ToList();
                    if (cochees.Count == 0) continue;
                    var etat = cochees.Count == g.Count() ? "TERMINE" : "EN_COURS";
                    await SqlReprise.ExecuterAsync(ctx.Unite, """
                        INSERT INTO exe_etat_manuel (etm_type_element, etm_id_element, etm_srv_id, etm_etat, etm_motif, etm_par) VALUES ($1, $2, $3, $4, $5, $6)
                        """, ct, ElementChantier, idElement, g.Key, etat, $"{Motif} : {string.Join(", ", cochees)}", Auteur);
                }
            }
        }

        /// <summary>Modèle de parcours du suivi MDE : existant (code SUIVI_MDE), sinon créé avec une étape par case retenue.</summary>
        private async Task<int> ModeleAsync(List<(string Code, string Libelle, int? Srv)> etapes, CancellationToken ct)
        {
            if (await SqlReprise.ScalaireAsync(ctx.Unite, "SELECT pam_id FROM exe_parcours_modele WHERE pam_code = $1", ct, ModeleParcours) is int existant)
                return existant;
            var id = Convert.ToInt32(await SqlReprise.ScalaireAsync(ctx.Unite, """
                INSERT INTO exe_parcours_modele (pam_code, pam_libelle, pam_description, pam_ordre, pam_maj_par) VALUES ($1, $2, $3, 90, $4) RETURNING pam_id
                """, ct, ModeleParcours, "Suivi de chantier (repris de MDE)", "Cases d'avancement de la fiche de suivi des chantiers de MDE", Auteur),
                CultureInfo.InvariantCulture);
            for (var i = 0; i < etapes.Count; i++)
                await SqlReprise.ExecuterAsync(ctx.Unite, """
                    INSERT INTO exe_parcours_etape (pae_pam_id, pae_code, pae_libelle, pae_srv_id, pae_amonts, pae_ordre) VALUES ($1, $2, $3, $4, $5, $6)
                    """, ct, id, etapes[i].Code, etapes[i].Libelle, etapes[i].Srv, i == 0 ? Array.Empty<string>() : new[] { etapes[i - 1].Code }, i + 1);
            return id;
        }

        /// <summary>Lignes de suivi : notes du CRM du chantier.</summary>
        public async Task LignesAsync(CancellationToken ct)
        {
            var volume = ctx.Rapport.Volume(Lignes);
            foreach (var l in await SqlReprise.SourceAsync(ctx, "SELECT * FROM PP_LIGNECHANTIER ORDER BY ID", ct))
            {
                volume.Lues++;
                var emplacement = $"{Lignes} {l.Texte("ID")}";
                if (Chantier(l.Texte("CODE")) is not { } cha)
                {
                    volume.Ecartees++;
                    ctx.Rapport.Signaler(NiveauAnomalie.Avertissement, CodeAnomalie.ValeurInconnue, emplacement, "Chantier inconnu : note non reprise");
                    continue;
                }
                if (string.IsNullOrWhiteSpace(l.Texte("NOTE"))) { volume.Ecartees++; continue; }
                await NoteAsync(l, cha, emplacement, [], ct);
                volume.Ecrites++;
            }
        }

        /// <summary>
        /// Note du CRM sur le chantier : type et service par le libellé du type de note, état par la table « etat_note_suivi »
        /// (vide : à faire), tâche avec échéance, action sans ; rappel AVANT l'échéance si <c>RAPPEL</c>.
        /// </summary>
        private async Task NoteAsync(LigneSource l, int cha, string emplacement, List<string> autres, CancellationToken ct)
        {
            var type = l.Texte("TYPENOTE")?.Trim() is { } brut && TypeRenseigne(brut) ? brut : null;
            int? tno = type is { Length: > 0 } && types.TryGetValue(type.ToUpperInvariant(), out var t) ? t : null;
            int? srv = null;
            if (type is { Length: > 0 } && ctx.Correspondances.Tables[TableTypesNote].Trouver(type.ToUpperInvariant()) is { Ignorer: false, Cible: { } sc } entree)
            {
                ctx.Rapport.Appliquer(TableTypesNote, entree.Source, sc);
                srv = Service(sc);
            }
            var etat = EtatNote.AFaire;
            if (l.Texte("ETAT")?.Trim() is { Length: > 0 } e && ctx.Correspondre(TableEtatsNote, e.ToUpperInvariant(), emplacement) is { Ignorer: false, Cible: { } ce })
                etat = ce;
            var echeance = SourcesRessources.Jour(l, "ECHEANCE");
            var texte = l.Texte("NOTE")?.Trim();
            var premiere = texte?.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).FirstOrDefault();
            var objet = AnnuaireReprise.Couper(premiere is { Length: > 0 } ? premiere : type is { Length: > 0 } ? Libelle(type) : autres.FirstOrDefault() ?? Motif,
                ReglesNote.LongueurObjet)!;
            var html = GedReprise.Html([texte, .. autres]);
            var cree = SourcesRessources.Jour(l, "DATECREATION") ?? SourcesRessources.Jour(l, "DATEMODIFICATION");
            var id = Convert.ToInt64(await SqlReprise.ScalaireAsync(ctx.Unite, """
                INSERT INTO crm_note (not_nature, not_etat, not_tno_id, not_srv_id, not_objet, not_message_html, not_echeance, not_cree_par, not_cree_le,
                    not_maj_par, not_maj_le)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9, now()), $10, coalesce($11, $9, now())) RETURNING not_id
                """, ct, echeance is null ? NatureNote.Action : NatureNote.Tache, etat, tno, srv, objet, html, Instant(echeance),
                AnnuaireReprise.Couper(l.Texte("USERMODIFICATION")?.Trim() is { Length: > 0 } u ? u : null, 50) ?? Auteur,
                Instant(cree), AnnuaireReprise.Couper(l.Texte("USERMODIFICATION")?.Trim(), 50), Instant(SourcesRessources.Jour(l, "DATEMODIFICATION"))),
                CultureInfo.InvariantCulture);
            await SqlReprise.ExecuterAsync(ctx.Unite,
                "INSERT INTO crm_note_lien (nli_not_id, nli_type_element, nli_id_element, nli_principal) VALUES ($1, $2, $3, TRUE)", ct,
                id, ElementChantier, cha.ToString(CultureInfo.InvariantCulture));
            if (l.Booleen("RAPPEL") == true && echeance is not null && etat is EtatNote.AFaire or EtatNote.EnCours)
                await SqlReprise.ExecuterAsync(ctx.Unite, "INSERT INTO crm_rappel (rap_not_id, rap_type, rap_cree_par) VALUES ($1, 'AVANT', $2)", ct, id, Auteur);
        }

        private static DateTimeOffset? Instant(DateOnly? d) => d is { } x ? new DateTimeOffset(x.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero) : null;

        /// <summary>
        /// Fiches d'atelier : ordre de fabrication du chantier (brouillon à 0, pris en charge sinon ; état d'exécution 0 à
        /// faire, 1 en cours, 2 en attente, 3 terminé : liste de MDE), étapes = postes utilisés (état ou opérateur renseigné ;
        /// aucun : tous), validées à 3, « En cours » ou « En attente » en commentaire à 1 ou 2. Opérateurs saisis en texte libre (prénoms, « Chris/Jerem ») : le premier rapproché d'un seul salarié
        /// (code, prénom ou prénom et nom, sans accent ni casse) devient la ressource, le texte saisi reste en commentaire.
        /// </summary>
        public async Task AtelierAsync(CancellationToken ct)
        {
            var volume = ctx.Rapport.Volume(Atelier);
            var lignes = await SqlReprise.SourceAsync(ctx, "SELECT * FROM PP_ATELIER ORDER BY ID", ct);
            if (lignes.Count == 0) return;
            var srv = await SqlReprise.ScalaireAsync(ctx.Unite, "SELECT tyd_srv_id FROM type_document WHERE tyd_code = $1", ct, TypeOrdre) as int?;
            var liste = await SqlReprise.LireAsync(ctx.Unite, """
                SELECT s.sal_id, coalesce(s.sal_code, ''), coalesce(i.ind_prenom, ''), coalesce(i.ind_nom, '') FROM salarie s LEFT JOIN individu i ON i.ind_id = s.sal_ind_id
                """, r => (Id: r.GetInt32(0), Code: r.GetString(1), Prenom: r.GetString(2), Nom: r.GetString(3)), ct);
            var salaries = liste.ToDictionary(x => x.Id, x => $"{x.Prenom} {x.Nom}".Trim());
            var operateurs = new Operateurs(liste.Select(x => (x.Id, x.Code, x.Prenom, x.Nom)));
            var inconnus = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            await using var pieces = await PiecesReprise.OuvrirAsync(ctx, ct);
            foreach (var l in lignes)
            {
                var cle = l.Texte("ID")!;
                var emplacement = $"{Atelier} {cle}";
                if (Chantier(l.Texte("CODE")) is not { } cha)
                {
                    volume.Lues++;
                    volume.Ecartees++;
                    ctx.Rapport.Signaler(NiveauAnomalie.Avertissement, CodeAnomalie.ValeurInconnue, emplacement, "Chantier inconnu : fiche d'atelier non reprise");
                    continue;
                }
                var etat = l.Entier("ETAT") ?? 0;
                var echeance = SourcesRessources.Jour(l, "ECHEANCE");
                var theorique = SourcesRessources.Jour(l, "ECHEANCETHEO");
                var entId = await pieces.EcrireAsync(new PieceSource
                {
                    Origine = (Atelier, cle), TypeDocument = TypeOrdre, Numero = $"AT{cle}", Date = theorique ?? echeance ?? ctx.Options.DateReprise,
                    Objet = AnnuaireReprise.Couper(l.Texte("LIBELLE")?.Trim(), 200), ChantierId = cha,
                    Statut = etat == 0 ? PiecesReprise.Statut.Brouillon : PiecesReprise.Statut.Valide,
                }, ct);
                if (entId is null) continue;

                var commentaire = new List<string>();
                if (l.Entier("MATIERE") is { } m and not 0) commentaire.Add($"Matière : {m}");
                if (l.Texte("FINITION")?.Trim() is { Length: > 0 } finition) commentaire.Add($"Finition : {finition}");
                if (theorique is { } th) commentaire.Add($"Échéance théorique : {th.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture)}");
                if (l.Texte("REMARQUE")?.Trim() is { Length: > 0 } remarque) commentaire.Add(remarque);
                await SqlReprise.ExecuterAsync(ctx.Unite, """
                    UPDATE document SET ent_srv_id = $2, ent_exe_etat = $3, ent_fin_prevue = $4, ent_exe_commentaire = $5 WHERE ent_id = $1
                    """, ct, entId.Value, srv, etat switch { >= 3 => "TERMINE", 2 => "EN_ATTENTE", 1 => "EN_COURS", _ => "A_FAIRE" }, echeance,
                    commentaire.Count > 0 ? string.Join("\n", commentaire) : null);

                var postes = Postes.Where(p => (l.Entier(p.Prefixe + "ETAT") ?? 0) != 0 || !string.IsNullOrWhiteSpace(l.Texte(p.Prefixe + "OP"))).ToList();
                if (postes.Count == 0) postes = [.. Postes];
                var ordre = 0;
                foreach (var p in postes)
                {
                    var etatPoste = l.Entier(p.Prefixe + "ETAT") ?? 0;
                    var op = l.Texte(p.Prefixe + "OP")?.Trim();
                    SqlReprise.Json? ressource = null;
                    string? note = null;
                    if (op is { Length: > 0 })
                    {
                        var (sal, seul) = operateurs.Trouver(op);
                        if (sal is { } id)
                            ressource = SqlReprise.Json.De(new { type = "SALARIE", id, libelle = salaries.GetValueOrDefault(id) is { Length: > 0 } n ? n : op });
                        else if (inconnus.Add(op))
                            ctx.Rapport.Signaler(NiveauAnomalie.Information, CodeAnomalie.ValeurInconnue, $"{Atelier}.{p.Prefixe}OP",
                                $"Opérateur « {op} » rapproché d'aucun salarié : noté en commentaire des étapes");
                        if (!seul) note = $"Opérateur : {op}";
                    }
                    var fait = etatPoste >= 3;
                    if (etatPoste is 1 or 2 && (etatPoste == 1 ? "En cours" : "En attente") is var etape)
                        note = note is null ? etape : $"{etape} ; {note}";
                    await SqlReprise.ExecuterAsync(ctx.Unite, """
                        INSERT INTO exe_ordre_etape (ore_ordre_id, ore_code, ore_libelle, ore_srv_id, ore_ordre, ore_valide_le, ore_valide_par, ore_commentaire, ore_ressource)
                        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                        """, ct, entId.Value, p.Code, p.Libelle, srv, ++ordre, fait ? echeance ?? ctx.Options.DateReprise : (DateOnly?)null,
                        fait ? AnnuaireReprise.Couper(op is { Length: > 0 } ? op : Auteur, 50) : null, note, ressource);
                }
            }
            await pieces.TerminerAsync(ct);
        }

        /// <summary>Fonctions des interlocuteurs : commentaire du rattachement ; « facture » = contact de relance du tiers.</summary>
        public async Task FonctionsAsync(CancellationToken ct)
        {
            var volume = ctx.Rapport.Volume(Fonctions);
            foreach (var l in await SqlReprise.SourceAsync(ctx, "SELECT * FROM PP_FONCTIONINTERLOC ORDER BY ID", ct))
            {
                volume.Lues++;
                var fonctions = FonctionsContact.Where(f => l.Booleen(f.Colonne) == true).ToList();
                if (fonctions.Count == 0) { volume.Ecartees++; continue; }
                if (ctx.Registre.Trouver("COMM_TIERSINTERLOC", l.Texte("ID")) is not long ind)
                {
                    volume.Ecartees++;
                    ctx.Rapport.Signaler(NiveauAnomalie.Avertissement, CodeAnomalie.ValeurInconnue, $"{Fonctions} {l.Texte("ID")}", "Interlocuteur inconnu : fonctions non reprises");
                    continue;
                }
                var texte = $"Fonctions MDE : {string.Join(", ", fonctions.Select(f => f.Libelle))}";
                await SqlReprise.ExecuterAsync(ctx.Unite, """
                    UPDATE rattachement SET rat_commentaire = left(coalesce(rat_commentaire || E'\n', '') || $2, 500) WHERE rat_ind_id = $1
                    """, ct, ind, texte);
                if (fonctions.Any(f => f.Colonne == "FACT"))
                    await SqlReprise.ExecuterAsync(ctx.Unite, """
                        UPDATE personne p SET per_rel_contact_ind_id = $1 FROM rattachement r
                        WHERE r.rat_ind_id = $1 AND r.rat_per_id = p.per_id AND p.per_rel_contact_ind_id IS NULL
                        """, ct, ind);
                volume.Ecrites++;
            }
        }
    }
}
