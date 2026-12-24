# Campagne de nuit T1223d : analyse des corrections et questions avant le plan par lots

> Source : [usage-2026-12-24-T1223d.md](../../audits/usage-2026-12-24-T1223d.md) (campagne de nuit du 23-24/12/2026 :
> retest T1223c, S7 à S16, relevé d'unité U1 à U8 ; 6 BLOQUANT, environ 45 MAJEUR distincts). Version testée :
> `d718becf`. **Version relue : `main` au commit `dacc19c3`**, dont le seul apport après `d718becf` est l'audit lui-même :
> aucun constat n'est donc corrigé dans `main` entre-temps. Vérifications par lectures ciblées (graphify absent du
> conteneur).
>
> Décisions antérieures reprises telles quelles, sans les rouvrir :
> - [usage-t1222a-questions.md](usage-t1222a-questions.md) : Q18 c, marge nette réservée aux profils qui ont VALIDER.
> - [usage-t1223a-questions.md](usage-t1223a-questions.md) : Q5 a (retenue posée sur les factures seulement), Q6 a
>   (magasinier = membre d'un service LOGISTIQUE), lot 12 (l'onglet Analyse ne compte pas les pieds), Q26(1) (« Nouveau »
>   crée la pièce aussitôt, par conception).
> - [usage-t1223c-questions.md](usage-t1223c-questions.md) : Q1 a et Q2 a (le magasinier valide ses pièces de stock et
>   ses réceptions, **sans dépassement de la commande** : la réception en excédent de RF2026-00043 se demande, c'est
>   voulu), retenue sur le TTC net, brouillon supprimable selon SUPPRIMER.
> - Décision du 16/12/2026 : coût d'achat compté au BL, la facture n'ajoute que l'écart de prix.
>
> **22 questions, dont 9 bloquantes (B), toutes répondues** (utilisateur, 24/12/2026) : « 1 - Ok c'est une base les
> utilisateurs pourront modifier. 5 - b sauf pour les ouvrages à PV fixe. / Ok pour le reste. » La recommandation est
> retenue partout, sauf Q5 (réponse b, avec une exception). Aucune question `OUVERT`.
> Plans (découpés en plusieurs, bloquants et urgents d'abord, Vente et Achat en tête) : [usage-t1223d.md](usage-t1223d.md).
> Le découpage du § 4 est remplacé par ces plans.

## 0. Ce qui change par rapport à l'audit

La relecture du code précise ou corrige huit constats :

| Constat | Ce que dit l'audit | Ce que montre le code |
| --- | --- | --- |
| S13-2 (la RH ne valide pas un congé) | Droit POINTER manquant au profil SAISIE | **C'est un défaut de code, pas un manque de droit.** `ServiceConges.TraiterAsync` appelle `pointage.SalarieAsync` (contrôle de saisie, `ServicePointage.cs:393`) **avant** le contrôle RH (`ServiceConges.cs:257-258`). La RH, reconnue par `EstRhAsync` (service ADMINISTRATIF, `SpecialisationPointageBtp.cs:281-285`), est refusée par `PeutSaisirAsync` (portée SERVICE du nœud `pointage`, `db/221_droits.sql:65`) avant d'arriver au contrôle qui l'aurait acceptée. Même chose pour la modification d'un congé (`:236`) et la saisie d'un pointage d'un autre service. |
| S7-1 (copie vers un autre client) | `tiersFige` vrai dès qu'une ligne a `lig_origine_id` | **Confirmé, et la cause est côté serveur.** La copie passe par `RenumeroterTemporaire`, qui pose `LigOrigineId = LigId` de la source (`DocumentService.cs:1296`) ; le serveur refuse ensuite le changement de tiers (`TIERS_FIGE`, `:407-410`) comme pour une transformation. Depuis T1223c (Q16), la copie a son propre lien `ent_copie_de_id` : l'origine des lignes n'y sert plus. Même cause que la ligne du TODO « Marge non affichée sur le nouvel indice d'un devis copié (origines gardées) ». |
| S7-2 (ouvrages au prix de revient) | Règle non trouvée, « à confirmer » | **Cause trouvée : deux modes de calcul différents.** L'ouvrage de la bibliothèque a son propre mode (`fiche-element.js:306-307`, D = déboursé × coefficients de l'élément, par défaut), le document le sien (`ent_mode_calcul_ouvrage`, V = somme des PV des composantes, par défaut, `moteur-btp.js:48`). Inséré dans un devis en V, un ouvrage conçu en D est recalculé par la somme des PV de ses composantes : ses coefficients FG 1,12 et Bénéf. 1,18 sont affichés mais ne servent plus. OUV01 : 40,25 au lieu de 53,19. Voir Q5. |
| S7-8 (PV arrondi à 2 décimales) | Précision des prix du document | **Confirmé** : `lig_precision_pv` vaut 2 par défaut à chaque création de ligne (`bibliotheque/donnees.js:79`, `fiche-element.js:33`, `devis-importe.js:16`) et le moteur arrondit le PV affiché et le PV remisé à cette précision (`moteur-document.js:529-530`). 0,0661 devient 0,07. Voir Q6. |
| S8-1 (« Fournisseur : non renseigné ») | Le tiers est lu dans l'entête | **Précisé** : le nom vient de l'intervenant dont `per_id` égale `ent_tiers_id` (`pages/document.js:1475`). Si `ent_tiers_id` est vide (fournisseur posé par l'annuaire seulement) ou d'un autre type (chaîne ou nombre), rien n'est trouvé. Cause exacte à confirmer en tête de lot sur DF2026-00028. |
| S9-1 (sous-traitant non conforme) | Non recherchée | **La règle existe déjà, sans effet.** Les pièces exigées déclarent ce qu'elles bloquent : Kbis et URSSAF bloquent le PAIEMENT (`modules/sous-traitance/db/092_sous_traitance.sql:41-42`, `spt_bloquant`), et la conformité les calcule (`ReglesConformite.cs:79`, `Bloquants`). Mais aucun code du règlement ni de la validation ne lit ces blocages : ils ne servent qu'à l'affichage de la fiche. |
| S10-2 (retenue bloquée réglable) | `ControlerPointages` ne refuse pas une retenue sans date | **Confirmé** (`ServiceReglement.cs:333-355`) : les contrôles portent sur le tiers, le sens, le signe et le montant, jamais sur l'exigibilité. |
| N4, S8-5, S10-13 (tâches de validation sans destinataire) | Déjà connu, `demande-validation.js:41-44` | **Précisé** : la demande va au responsable du service de la pièce, à défaut au service du demandeur (T1223c, lot 10, `demande-validation.js:45-58`). La démonstration ne désigne aucun responsable de service (TODO.md:310) : la tâche part au service Administration ou Atelier, que personne ne lit. C'est donc une règle à compléter (repli), plus qu'un défaut de code. Voir Q2. |

Confirmés tels quels, causes de l'audit exactes :
- **U-2** (429 sur l'onglet Stock) : un appel `api.stock.emplacements` par dépôt, tous lancés ensemble (`client/src/app/stock/article.js:24`).
- **S11-4** (Exécution du chantier vide) : `/api/execution/parcours-modeles` est en `ModeRoute.Parametrage` (`SpecialisationDroitsBtp.cs:182`), lecture comprise.
- **S10-1** (net annoncé sans l'acompte) : la fenêtre affiche `ent_net_a_payer` du moteur (`avertissements.js:72`) ; la déduction de l'acompte n'existe que côté serveur, à la validation (`src/LogiBTP.Api/Btp/Acomptes.cs:189-293`).
- **S13-1** (équipe refusée au conducteur) : règle voulue, administrateur ou responsable d'un service de l'équipe (`Equipes.cs:249-254`) ; le défaut est le refus tardif.
- **S16-1** (pas de menu Compta) : le profil SAISIE n'a pas le nœud `comptabilite` (`db/221_droits.sql:49-70`), donc pas `facture_electronique` non plus (`db/295`).

## 1. Points bloquants : questions B

Ces neuf questions changent le modèle de droits, une règle de calcul répliquée ou le périmètre du plan. Le développement
ne peut pas commencer sans elles.

### Q1 (B) – Droits par métier pour les profils de saisie

3 des 6 BLOQUANT (S13-1, S13-2, S16-1) et une dizaine de MAJEUR (S10-12, S11-3/5, S14-4, S16-3) viennent du même endroit :
tous les comptes de test sauf le gérant ont le profil SAISIE, qui ne valide rien et n'a ni Compta ni Rentabilité.
T1223c a réglé le cas du magasinier par la **nature du service** (LOGISTIQUE) ; cela ne suffit pas ici, parce que la RH
et la comptable sont toutes deux au service Administration.

- (a) **Profils métier livrés par défaut** dans les droits (module Droits, scripts du cœur), à côté de SAISIE :
  COMPTABLE, RH, CONDUCTEUR (et MAGASINIER si l'on veut aller plus loin que la nature du service), chacun avec ses
  nœuds et ses actions. Le préparateur des testeurs (`scripts/testeurs/preparer.mjs:13-25`) les attribue. Paramétrables
  ensuite par l'intégrateur comme tout profil.
- (b) Étendre la reconnaissance par nature de service (comme le magasinier) : service ADMINISTRATIF = Compta + RH ;
  responsable d'un service PRODUCTION = équipes et ordres.
- (c) Ne rien changer au code : paramétrer les droits de la démonstration seulement.

**Recommandation : (a).** Le profil est déjà l'outil prévu pour cela, il reste paramétrable, et il sépare RH et
comptable.

**Réponse (24/12/2026) : (a)**, « c'est une base, les utilisateurs pourront modifier » : profils livrés comme point de
départ, entièrement modifiables dans le paramétrage des droits ; le contenu du tableau ci-dessous est retenu. Contenu proposé (sous-question Q1 bis, à corriger ligne par ligne) :

| Profil | Ajouts par rapport à SAISIE |
| --- | --- |
| COMPTABLE | nœuds `comptabilite` et `facture_electronique` ; Rentabilité en consultation ; VALIDER les règlements et l'encaissement d'un acompte (S10-12) ; VALIDER les factures d'achat et de sous-traitance |
| RH | nœud `pointage` en portée TOUT ; congés et absences (déjà permis par `EstRhAsync` une fois le défaut S13-2 corrigé) ; paie |
| CONDUCTEUR | création des équipes de ses chantiers ; VALIDER les ordres de la famille E (OE, OF, PO, OST, DAP) ; Rentabilité en consultation |

À part, quelle que soit la réponse : **S13-2 est corrigé dans le code** (contrôle RH avant le contrôle de saisie, § 0),
et une action interdite est grisée avec son motif avant la saisie (S13-1, S16-3 ; critère R12 de l'audit).

### Q2 (B) – Destinataire d'une demande de validation

La tâche part au responsable du service de la pièce, sinon au service du demandeur. Sans responsable désigné, elle
n'arrive à personne (N4, S8-5, S10-13, S14-4 et cinq relais du § Interactions de l'audit). Les nouvelles pièces nées
d'une transformation (OF, PO, DAP…) n'ont aucune tâche (S11-1).

- (a) **Chaîne de repli** : responsable du service de la pièce → responsable du service du demandeur → comptes qui ont
  VALIDER sur le type (administrateurs compris), notifiés tous ; le premier qui valide clôt la tâche (c'est déjà le cas
  pour une tâche close à la validation, T1223c).
- (b) Valideur par type de document, désigné au paramétrage des documents.
- (c) Laisser la règle et désigner les responsables de service dans la démonstration.

**Recommandation : (a)**, plus (c) pour la démonstration. (b) peut venir plus tard sans rien défaire. Le point du TODO
(salarié sans fiche dans l'annuaire, non proposé comme responsable d'une note, TODO.md:305-307) est lié : sans individu,
le salarié ne peut pas recevoir la tâche. Recommandation sur ce point : créer l'individu à l'enregistrement du salarié
quand le champ est vide.

### Q3 (B) – Retenue de garantie non libérée : refuser ou avertir le pointage ?

S10-2 : une échéance RETENUE dont les réserves ne sont pas levées se règle sans un mot. La libération par le marché, elle,
est déjà refusée (`RetenuesMarche.cs:98`).

- (a) **Refuser** le pointage d'une retenue non exigible (code d'erreur du module Règlement), sauf caution déjà gérée ;
  bouton « Libérer la retenue » sur l'onglet Retenue du marché, qui pose « Réserves levées le » (S10-3).
- (b) Avertir sans bloquer (forçage).

**Recommandation : (a).** Une retenue payée avant la levée des réserves est une erreur comptable, pas un choix. Au
passage, la base de calcul s'affiche (« 5 % du TTC », U-5, S10) et l'échéance de retenue n'est plus modifiable à la main
sans message (S10-3).

### Q4 (B) – Net à payer d'une facture d'avancement avant validation (acompte)

S10-1 : quatre factures sur quatre annoncent un net faux dans la fenêtre de validation, et le brouillon a un échéancier
qui ignore l'acompte. La déduction est calculée par le serveur à la validation seulement.

- (a) **Calculer la déduction prévue dès l'enregistrement du brouillon** (même calcul serveur, `Acomptes.cs:189`), en
  poste du pied comme à la validation ; le net, l'échéancier et la fenêtre deviennent justes.
- (b) Garder le brouillon tel quel ; la fenêtre de validation demande la déduction prévue au serveur et annonce le net
  après acompte.

**Recommandation : (a)**, parce que le brouillon s'imprime et s'envoie : un net faux sur papier est plus grave que dans
la fenêtre. Si (a) touche trop la parité des moteurs (poste ajouté côté serveur seulement, comme la retenue de
`PostesMarche`), repli sur (b).

### Q5 (B) – Ouvrage inséré depuis la bibliothèque : quel mode de calcul l'emporte ?

Voir § 0. Règle répliquée (deux `MoteurDevisBtp`), avec un cas dans les jeux.

- (a) **L'ouvrage garde le prix de la bibliothèque** : à l'insertion dans un document en mode V, ses composantes reçoivent
  le PV calculé par la bibliothèque (PR × coefficients de l'ouvrage), de sorte que la somme des PV égale le PV de la
  fiche ; « Prix bibliothèque » fait de même sur une ligne déjà posée (S7-2 : « ne touche pas les ouvrages »).
- (b) L'ouvrage garde son mode : mode de calcul par ligne d'ouvrage (nouvelle colonne), le mode du document n'étant plus
  qu'un défaut.
- (c) Ne rien changer au calcul ; avertir à l'insertion que le prix diffère de la bibliothèque, avec l'écart.

**Recommandation : (a).** Le métreur conçoit son prix dans la bibliothèque et s'attend à le retrouver. (b) est plus
juste mais touche le modèle de ligne, les deux moteurs et la reprise MDE.

**Réponse (24/12/2026) : (b), sauf pour les ouvrages à PV fixe.** Chaque ligne d'ouvrage porte son mode de calcul (D ou
V), repris de la composition de la bibliothèque à l'insertion ; sans mode propre (lignes existantes, ouvrage saisi à la
main, reprise), la ligne suit le mode du document. Un ouvrage à PV fixe ne change pas : il garde son PV fixe et la
ventilation suit le mode du document, comme aujourd'hui. Le mode B (bordereau) reste un mode du document seulement.
Règle répliquée dans les deux `MoteurDevisBtp`, avec un cas de test ; une colonne BTP `lig_mode_calcul_ouvrage` (mineure
du cœur). S7-3 (même ouvrage à deux prix après Ctrl+←)
est à rejouer après (a) : il en dépend probablement.

### Q6 (B) – Précision du prix unitaire

S7-8 et le retest : 0,0648 × 250 vis = 15,00 dans la grille, 16,20 dans l'analyse ; 0,0661 → 0,07 (+6 %).

- (a) **Précision PV de la ligne = celle du prix de la bibliothèque**, de 2 à 4 décimales (4 si le PV a des décimales
  au-delà de la 2ᵉ), à l'insertion ; les montants restent à 2 décimales.
- (b) Précision PV par défaut du document (paramètre de type, 2 ou 4).
- (c) 4 décimales partout pour le PV unitaire.

**Recommandation : (a)** : seuls les petits prix changent, les devis existants et leurs impressions aussi. L'analyse et
la grille calculent alors la même chose (règle répliquée : cas de test dans les jeux du cœur).

### Q7 (B) – Sous-traitant non conforme : jusqu'où bloquer ?

Voir § 0 : `spt_bloquant` déclare déjà PAIEMENT pour Kbis et URSSAF, sans effet.

- (a) **Appliquer la règle déclarée** : règlement d'un sous-traitant dont une pièce bloquante (PAIEMENT) est en défaut
  refusé, forçable par un compte qui a FORCER, avec motif tracé ; avertissement (non bloquant) à la validation de
  l'appel d'offres, de la commande et des situations de sous-traitance ; pastille sur le marché de sous-traitance
  (aujourd'hui ⚠ 0, S9-1).
- (b) Avertir partout, ne bloquer nulle part.

**Recommandation : (a).** C'est ce que dit déjà le paramétrage (obligation de vigilance du donneur d'ordre).

### Q8 (B) – Transformation d'un ordre d'exécution : aiguillage par nature de ligne

S11-1 : chaque pièce créée (OF, PO, DAC, OST, DAP) reprend **toutes** les lignes (4 414 HT), sans service ni tâche.

- (a) **Fenêtre de choix des lignes**, précochées d'après la nature de la ligne et le type d'ordre visé (table nature →
  types d'ordre au paramétrage de l'exécution : FABAT → OF, MAT → DAP/DAC, ST → OST, MO_POSE → PO), le service de l'ordre
  repris, une tâche au responsable (Q2).
- (b) Reprise automatique des seules lignes de la nature, sans fenêtre.
- (c) Choix des lignes à la main, sans précochage.

**Recommandation : (a).** S11-2 (achat et stock ont la même nature MAT) se règle dans la même table : une ligne MAT va
vers DAP (stock) ou DAC (achat) selon que l'article est géré en stock. Pas de nouveau champ « provenance » sur la ligne.

### Q9 (B) – Périmètre du plan

L'audit compte environ 45 MAJEUR, 65 GENE et 130 écarts d'unité. Un plan qui prend tout dépasse 40 lots.

- (a) **Tout ce qui est BLOQUANT ou MAJEUR de code** (§ 2 et § 3), les données de démonstration (Q21), et de l'unité :
  U-1 (Ctrl+S), U-2 (429), U-3 (500 FE), U-4, et les formateurs communs de dates et de montants (R8, R9), l'accord de
  « Nouveau » (R17), le titre = entrée de menu (R1). Le reste de l'unité (R3, R5, R6, R10, R13, R15, R16) et les GENE vont
  au TODO, par zone.
- (b) BLOQUANT et MAJEUR seulement, toute l'unité au TODO.
- (c) Tout, en plusieurs plans successifs.

**Recommandation : (a)**, environ 30 lots. Les formateurs communs et les titres corrigent en une fois des dizaines
d'écrans ; les gabarits de page (R5, R15, R16) sont un chantier à part, à analyser.

## 2. Autres questions (non bloquantes)

Une recommandation chacune ; sans réponse, la recommandation est retenue.

| # | Constat | Question | Recommandation |
| --- | --- | --- | --- |
| Q10 | S7-5 | Nouvel indice d'un devis envoyé : la dévalidation est réservée à l'administrateur | Action « Nouvel indice » visible du profil de saisie, qui crée une demande de validation « dévalider » au gérant (Q2) ; texte sur la pièce validée |
| Q11 | S8-2 | Solder une ligne de commande fournisseur qui ne viendra pas | Action « Solder la ligne » (et « Clore la commande ») avec motif, sur une commande validée, sans dévalidation ; la ligne soldée sort du reste à recevoir |
| Q12 | S8-6 | Avoir depuis un retour fournisseur | Transformation A_RETOUR → avoir fournisseur, aux prix de la commande (pas au PMP, S8-7) |
| Q13 | S8-3, S9-2 | Transformer une demande de prix ou un appel d'offres non validé | Comme pour les ventes (T1223a lot 8) : « Demander la validation » depuis le refus de transformation ; transformation d'une sélection de lignes |
| Q14 | S10-10, S9-3 | Avenant au marché | Bouton « Avenant » sur le marché : commande client rattachée au marché (`ent_marche_id`), visible dans son récapitulatif ; « Transformer en situation » retiré du menu d'une commande de marché ; boutons du marché de sous-traitance qui créent les pièces d'achat (pas V_…) |
| Q15 | S10-6, S16-4 | Avoirs affichés en positif, avec une échéance « à encaisser » | Signe négatif dans toutes les listes et les totaux de pièces ; échéance d'avoir libellée « à imputer » ; cause à chercher dans les vues de liste (à confirmer en tête de lot) |
| Q16 | S10-4, M14 | Solde client | Onglet « Solde » de la fiche tiers : dû, échu, retenues non exigibles, par pièce, avec la date de la prochaine relance ; colonne « Reste dû » dans la liste des factures |
| Q17 | S10-8, S11 | Marge négative ou nulle à la validation | Point à vérifier non bloquant « marge nette négative » (réservé à VALIDER, Q18 c de T1222a) |
| Q18 | RT-N1, S12-1 | Sortie au-delà du disponible ; entrée d'un article non géré en stock | Sortie : avertissement non bloquant, refus si le stock du lieu devient négatif, sauf FORCER. Entrée d'un article non stocké : refus avec message. Les deux à rejouer en tête de lot (vus une fois) |
| Q19 | S14-1 à S14-3 | SAV : temps et pièces au bon d'intervention, lien équipement | Lignes de temps et de pièces (sortie de stock du véhicule ou du dépôt) au bon d'intervention ; champ équipement sur la demande ; chantiers du client dans la fiche équipement. Article « Main-d'œuvre SAV » ajouté à la démonstration (Q21) |
| Q20 | M13, RT-N2 | Situation créée vide par le menu des ventes ; « Net à payer » d'une situation | Pour les types qui exigent un marché (situation, facture d'avancement), le bouton de création de la liste ouvre le choix du marché. Sur une situation : « Cumul TTC » au lieu de « Net à payer », pas d'échéance |
| Q21 | S12-3, S14-1, S10-5, S10-11, S16-5 | Données de démonstration | Scripts hors manifeste `scripts/demo/` : articles EPI et outillage, article MO SAV, condition de paiement 50/50, responsables de service (Q2), comptes d'envoi factices ; nettoyage des pièces e2e du chantier CH-2026-002. Pour S16-5, la règle reste « engagé au BL, écart à la facture » (16/12) : la Rentabilité affiche la base du déboursé |
| Q22 | S13-3 à S13-5 | Contrôles de pointage | Avertissement à la demande d'un congé sur un jour pointé, à la planification d'un salarié en congé, à la validation et à l'export d'une semaine avec un jour ouvré vide |

## 3. Corrections sans question

Défauts dont la correction ne laisse pas de choix. Cause de l'audit reprise, à confirmer en tête de lot quand elle est
marquée (?).

| Zone | Constats | Correction |
| --- | --- | --- |
| Pointage (module) | S13-2 | Contrôle RH (`EstRhAsync`) accepté par `SalarieAsync` pour les congés et les pointages ; actions grisées sans droit |
| Document (module) | S7-1 | La copie ne garde pas `lig_origine_id` (`ent_copie_de_id` suffit) ; tiers modifiable ; ligne du TODO sur la marge du devis copié close |
| Document, client | U-1 | Ctrl+S valide le champ actif (fin de saisie) avant d'enregistrer ; test de non-régression |
| Stock, client | U-2 | Un seul appel pour les emplacements de tous les dépôts (nouvelle route groupée) ; bouton Réessayer sur 429 |
| Droits | S11-4 | `/api/execution/parcours-modeles` : lecture rattachée au nœud `execution`, écriture au paramétrage |
| Achats, client | S8-1 | Fournisseur lu dans l'intervenant de fonction Fournisseur à défaut de `ent_tiers_id` (?) ; TTC et chantier ajoutés au rappel |
| Validation, client | S11-5 | Fenêtre de validation aussi pour les ordres et les demandes, avec l'effet de la validation |
| Stock, achats | S8-4 | Lot saisi dans l'unité de la ligne et converti en unité de stock, unité affichée |
| Document | M4 | Changement d'unité : le bouton par défaut de « Convertir le prix ? » convertit prix **et** quantité |
| Grilles de pièces | S12-2, S11-5 | Bouton « Ajouter une ligne » sur les grilles de stock, réservation et transfert |
| Sous-traitance | S9-4, S9-5 | Total du récapitulatif = somme des lignes ; DC4 vide signalé ; avertissement « situation précédente en brouillon » (comme T1223a lot 6) |
| Situation, client | S10-7 | Libellé de titre décodé (entités HTML) à la création depuis le marché (?), à rejouer d'abord |
| Ventes | C-N2 | Une seule valeur de « déjà facturé / reste » (en-tête de fiche, onglet Gestion, situation), après la remise de pied |
| FE | U-3, S16-6 | 500 des paramètres FE cherché dans le journal de l'API ; motif lisible des flux en erreur |
| Bibliothèque | U-4, S7-7 | « + Famille racine » écrit à « Enregistrer » ; ouvrage sans composante rattachée signalé |
| Exécution, terrain | S11-3 | Bouton « Réception » de l'ordre de pose vers `/terrain/reception/:id` ; pose non terminable avant la fin de la fabrication |
| Analyse | M9 | Mention « hors remises et postes du pied » dans l'onglet Analyse (règle du lot 12 de T1223a gardée) |

## 4. Découpage pressenti (remplacé par les plans de [usage-t1223d.md](usage-t1223d.md))

Ordre : socle, modules, cœur ; un lot par module ; règles répliquées avec leur cas de test.

| # | Lot | Module | Dépend de |
| --- | --- | --- | --- |
| 1 | Profils métier par défaut (Q1) et préparateur des testeurs | Droits, cœur `db` | Q1 |
| 2 | RH : contrôle RH avant le contrôle de saisie (S13-2) | Pointage | – |
| 3 | Actions grisées avec motif sans droit (S13-1, S16-3, R12) | client | 1 |
| 4 | Destinataire des demandes de validation, repli, tâches des pièces transformées (Q2) ; individu du salarié | cœur, CRM | Q2 |
| 5 | Retenue non libérée refusée, bouton Libérer, base affichée (Q3) | Règlement, cœur | Q3 |
| 6 | Acompte déduit dès le brouillon (Q4) | cœur | Q4 |
| 7 | Ouvrages au PV de la bibliothèque (Q5) | cœur `calcul` (JS + C#) | Q5 |
| 8 | Précision du PV unitaire (Q6) | cœur `calcul` (JS + C#) | Q6 |
| 9 | Blocage du paiement d'un sous-traitant non conforme (Q7) | Sous-traitance, Règlement | Q7 |
| 10 | Transformation d'un OE par nature (Q8) | Exécution, cœur | Q8 |
| 11 | Copie sans origine de lignes (S7-1) | Document | – |
| 12 | Ctrl+S (U-1) | Document `ui` | – |
| 13 | Fenêtre de validation : fournisseur, ordres, marge négative (S8-1, S11-5, Q17) | client | – |
| 14 | Onglet Stock groupé, sortie et entrée contrôlées (U-2, Q18) | Stock, cœur | – |
| 15 | Solde d'une ligne de commande, retour → avoir (Q11, Q12) | Document, cœur | – |
| 16 | Avenant, boutons du marché de sous-traitance (Q14) | cœur | – |
| 17 | Avoirs en négatif (Q15) | cœur `db`, client | – |
| 18 | Solde client (Q16) | Règlement, client | – |
| 19 | Sous-traitance : récapitulatif, DC4, situation précédente (S9-4, S9-5) | Sous-traitance | – |
| 20 | SAV : temps, pièces, équipement (Q19) | cœur, terrain | Q19 |
| 21 | Situations : création par le marché, cumul TTC, libellés (Q20, S10-7, C-N2) | client, cœur | – |
| 22 | Unité : formateurs de dates et de montants (R8, R9) | socle, client | Q9 |
| 23 | Unité : titres et « Nouveau » accordé (R1, R17) | Navigation, Liste | Q9 |
| 24 | Pointage : contrôles congé / planning / export (Q22) | Pointage, Planning | – |
| 25 | Petites corrections (§ 3 restant : lot, unité, grilles, bibliothèque, FE, réception de pose) | plusieurs | – |
| 26 | Données de démonstration (Q21) | `scripts/demo` | 1, 4 |
| 27 | Tests e2e : S10 de bout en bout, S8 achats ; tests de non-régression de l'audit | e2e | tous |

SQL attendu : le lot 1 (profils), le lot 17 si les vues de liste changent, peut-être le lot 15 (solde de ligne) et le
lot 6 (poste d'acompte). Chaque script sera une mineure du module concerné, à appliquer avec l'accord écrit de
l'utilisateur.

## 5. À rejouer ou à confirmer avant de coder

- S10-7 (entités HTML), S12-1 (entrée sans effet), RT-N1 (sortie au-delà du disponible), S7-3 (ouvrage à deux prix),
  S10-9 (rentabilité de CH-2026-003) : vus une fois.
- S8-1 : `ent_tiers_id` de DF2026-00028 en base.
- S16-5 : déboursé de CH-2026-002, données e2e (probable).
- TS2026-00063 verrouillée par `test_magasinier` : résidu d'une session interrompue, à libérer à la main.
- Non testé : P1 à P8, S17, ordres de bureau d'études et de méthodes, relance envoyée.
