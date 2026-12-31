using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Postes de pied du marché (campagne T1223c, lot 7) : retenue de garantie sur le TTC net.</summary>
public class PostesMarcheTests
{
    /// <summary>Facture de la période de SI2026-00027 (6 649,64 HT à 20 %), sans pied.</summary>
    private static DocumentCompletBtp Facture(params DocumentLigneBtp[] pied)
    {
        var lignes = new List<DocumentLigneBtp>
        {
            new() { LigId = 1, LigOrdre = 1, LigTylId = TL.Element, LigQte = 1, LigPv = 6649.64m, LigPvFixe = true, LigTvaId = 1, LigTypePrix = "V" },
        };
        lignes.AddRange(pied);
        return new DocumentCompletBtp { Document = new DocumentBtp(), Lignes = lignes };
    }

    private static DocumentLigneBtp Tva(int ordre) => new() { LigId = 2, LigOrdre = ordre, LigTylId = TL.Tva, LigLibelleHtml = "TVA", LigTypePrix = "V" };

    private static PosteMarche Remise => new(7, "G", "REMISE", "Remise", "HT", "P", 10m, -1, null, 1, true);

    private static ResultatCalcul Calculer(DocumentCompletBtp d) => MoteurDevisBtp.Calculer(new EntreeCalcul
    {
        Document = d.Document, Lignes = d.Lignes,
        TauxTva = [new TauxTva { TtvId = 1, TtvCode = "T20", TtvLibelle = "TVA 20 %", TtvTaux = 20, TtvCategorie = "N" }],
    });

    private static decimal? Retenue(ResultatCalcul r) => r.Lignes.Single(l => l.LigPiedRetenue).LigMontantHt;

    [Fact]
    public void Sans_ligne_tva_elle_est_ajoutee_et_la_retenue_porte_sur_le_ttc()
    {
        var d = Facture();
        Assert.True(PostesMarche.Appliquer(d, [], 5m));
        Assert.Equal([TL.Element, TL.Tva, TL.PiedTtc], d.Lignes.OrderBy(l => l.LigOrdre).Select(l => l.LigTylId));
        var r = Calculer(d);
        Assert.Equal((6649.64m, 1329.93m, 7979.57m), (r.Document.EntTotalHt, r.Document.EntTotalTva, r.Document.EntTotalTtc));
        Assert.Equal(-398.98m, Retenue(r));
        Assert.Equal("Retenue de garantie 5 % du TTC", d.Lignes.Single(l => l.LigPiedRetenue).LigLibelleHtml);
        Assert.Equal(7580.59m, r.Document.EntNetAPayer);
        Assert.False(PostesMarche.Appliquer(d, [], 5m));
    }

    [Fact]
    public void Retenue_reprise_de_la_commande_n_est_pas_doublee()
    {
        // B1226A-B4 : commande à 5 % de retenue (pied copié sans marqueur) et marché à 5 % : une seule retenue, adoptée
        // comme ligne du marché, et elle ne revient pas en double au second passage.
        var copiee = new DocumentLigneBtp
        {
            LigId = 3, LigOrdre = 3, LigTylId = TL.PiedTtc, LigLibelleHtml = "Retenue de garantie 5 %", LigPiedMode = "P", LigPiedBase = "CUMUL",
            LigPiedSens = -1, LigPiedValeur = 5m, LigPiedRetenue = true, LigTypePrix = "V",
        };
        var d = Facture(Tva(2), copiee);
        PostesMarche.Appliquer(d, [], 5m);
        Assert.Single(d.Lignes, l => l.LigPiedRetenue);
        Assert.Equal(-398.98m, Retenue(Calculer(d)));
        Assert.False(PostesMarche.Appliquer(d, [], 5m));
        Assert.Single(d.Lignes, l => l.LigPiedRetenue);
    }

    [Fact]
    public void Avec_ligne_tva_rien_n_est_ajoute()
    {
        var d = Facture(Tva(2));
        PostesMarche.Appliquer(d, [], 5m);
        Assert.Single(d.Lignes, l => l.LigTylId == TL.Tva);
        Assert.Equal(-398.98m, Retenue(Calculer(d)));
    }

    [Fact]
    public void Poste_ht_reste_avant_la_tva()
    {
        var d = Facture();
        PostesMarche.Appliquer(d, [Remise], 5m);
        Assert.Equal([TL.Element, TL.PiedHt, TL.Tva, TL.PiedTtc], d.Lignes.OrderBy(l => l.LigOrdre).Select(l => l.LigTylId));
        // 6 649,64 - 664,96 = 5 984,68 HT ; TTC 7 181,62.
        Assert.Equal(-359.08m, Retenue(Calculer(d)));
    }

    /// <summary>Brouillon écrit sans TVA : retenue puis remise HT ; la TVA passe entre les deux, la remise devant.</summary>
    [Fact]
    public void Brouillon_deja_pourvu_sans_tva_est_remis_en_ordre()
    {
        var d = Facture();
        PostesMarche.Appliquer(d, [Remise], 5m);
        d.Lignes.RemoveAll(l => l.LigTylId == TL.Tva);
        d.Lignes.Single(l => l.LigTylId == TL.PiedTtc).LigOrdre = 2;
        d.Lignes.Single(l => l.LigTylId == TL.PiedHt).LigOrdre = 3;
        Assert.True(PostesMarche.Appliquer(d, [Remise], 5m));
        Assert.Equal([TL.Element, TL.PiedHt, TL.Tva, TL.PiedTtc], d.Lignes.OrderBy(l => l.LigOrdre).Select(l => l.LigTylId));
        Assert.Equal(-359.08m, Retenue(Calculer(d)));
    }

    [Fact]
    public void Sections_avec_pied_pas_de_tva_a_la_racine()
    {
        var d = new DocumentCompletBtp
        {
            Document = new DocumentBtp(),
            Lignes =
            [
                new() { LigId = 10, LigOrdre = 1, LigTylId = TL.Section, LigTypePrix = "V" },
                new() { LigId = 1, LigParentId = 10, LigOrdre = 1, LigTylId = TL.Element, LigQte = 1, LigPv = 100, LigPvFixe = true, LigTvaId = 1, LigTypePrix = "V" },
                new() { LigId = 2, LigParentId = 10, LigOrdre = 2, LigTylId = TL.Tva, LigTypePrix = "V" },
                new() { LigId = 20, LigOrdre = 2, LigTylId = TL.Section, LigTypePrix = "V" },
            ],
        };
        PostesMarche.Appliquer(d, [], 5m);
        Assert.DoesNotContain(d.Lignes, l => l.LigParentId is null && l.LigTylId == TL.Tva);
        var r = Calculer(d);
        Assert.Empty(r.Erreurs);
        Assert.Equal(-6m, Retenue(r));
    }

    /// <summary>
    /// Marché avec avenant (deux sections, TVA et retenue à la racine) et acompte soumis à la TVA : déduction HT dans chaque
    /// section, TVA descendue avec elle, aucune erreur PIED_GLOBAL. Montants du scénario e2e commercial-chantier-complet.
    /// </summary>
    [Fact]
    public void Acompte_ht_sur_plusieurs_commandes_la_tva_descend_dans_les_sections()
    {
        DocumentLigneBtp Travaux(long id, long parent, int ordre, decimal ht, int tva) => new()
        {
            LigId = id, LigParentId = parent, LigOrdre = ordre, LigTylId = TL.Element, LigQte = 1, LigPv = ht, LigPvFixe = true, LigTvaId = tva, LigTypePrix = "V",
        };
        // Avancement de la période, lu par Acomptes pour répartir la déduction entre les commandes.
        DocumentLigneBtp Avancee(long id, long parent, decimal ht) => new() { LigId = id, LigParentId = parent, LigTylId = TL.Element, LigMontantHt = ht, LigAvtMode = "P" };
        var calcul = new DocumentCompletBtp { Document = new DocumentBtp(), Lignes = [Avancee(1, 10, 1598m), Avancee(2, 10, 359m), Avancee(3, 20, 520m)] };
        var d = new DocumentCompletBtp
        {
            Document = new DocumentBtp(),
            Lignes =
            [
                new() { LigId = 10, LigOrdre = 1, LigTylId = TL.Section, LigTypePrix = "V" },
                Travaux(1, 10, 1, 1598m, 2),
                Travaux(2, 10, 2, 359m, 1),
                new() { LigId = 20, LigOrdre = 2, LigTylId = TL.Section, LigTypePrix = "V" },
                Travaux(3, 20, 1, 520m, 2),
                new() { LigId = 30, LigOrdre = 3, LigTylId = TL.Tva, LigLibelleHtml = "TVA", LigTypePrix = "V" },
            ],
        };
        ResultatCalcul Total(DocumentCompletBtp x) => MoteurDevisBtp.Calculer(new EntreeCalcul
        {
            Document = x.Document,
            Lignes = x.Lignes,
            TauxTva =
            [
                new TauxTva { TtvId = 1, TtvCode = "T20", TtvLibelle = "TVA 20 %", TtvTaux = 20, TtvCategorie = "N" },
                new TauxTva { TtvId = 2, TtvCode = "T10", TtvLibelle = "TVA 10 %", TtvTaux = 10, TtvCategorie = "N" },
            ],
        });
        PostesMarche.Appliquer(d, [], 5m);
        Acomptes.DeductionAPoser[] deductions = [new(5, 1, "TRESORERIE", 415.78m, true)];
        Assert.True(Acomptes.Poser(d, deductions, calcul, 2477m));
        Assert.True(PostesMarche.RetenueAvantAcompte(d, 5m, Total));

        Assert.Equal([TL.Section, TL.Section, TL.PiedTtc], d.Lignes.Where(l => l.LigParentId is null).OrderBy(l => l.LigOrdre).Select(l => l.LigTylId));
        Assert.Equal([TL.Element, TL.Element, TL.PiedHt, TL.Tva], d.Lignes.Where(l => l.LigParentId == 10).OrderBy(l => l.LigOrdre).Select(l => l.LigTylId));
        Assert.Equal([TL.Element, TL.PiedHt, TL.Tva], d.Lignes.Where(l => l.LigParentId == 20).OrderBy(l => l.LigOrdre).Select(l => l.LigTylId));
        var r = Total(d);
        Assert.Empty(r.Erreurs);
        Assert.Equal((2061.22m, 2297.22m, 2159.19m), (r.Document.EntTotalHt, r.Document.EntTotalTtc, r.Document.EntNetAPayer));
        Assert.Equal(-138.03m, Retenue(r));

        // Second passage (enregistrement, validation) : rien ne change, la TVA n'est pas reposée à la racine.
        Assert.False(PostesMarche.Appliquer(d, [], 5m));
        Assert.False(Acomptes.Poser(d, deductions, calcul, 2477m));
        // Brouillon enregistré avant la correction (TVA encore à la racine) : remis en ordre.
        d.Lignes.RemoveAll(l => l.LigTylId == TL.Tva);
        d.Lignes.Add(new() { LigId = 31, LigOrdre = 9, LigTylId = TL.Tva, LigLibelleHtml = "TVA", LigTypePrix = "V" });
        Assert.True(Acomptes.Poser(d, deductions, calcul, 2477m));
        Assert.Empty(Total(d).Erreurs);
    }

    /// <summary>
    /// Révision des prix d'un marché à plusieurs commandes (postes V posés par RevisionPrix dans chaque section, coefficient
    /// sur le HT de la section) : TVA descendue avec eux, sans PIED_GLOBAL, et toute la TVA comptée, même celle d'une commande
    /// sans révision (coefficient 1 ou index inconnu).
    /// </summary>
    [Theory]
    [InlineData(1.05, 1.02, 1560.00, 312.00)]
    [InlineData(1.05, null, 1550.00, 310.00)]
    [InlineData(null, 1.02, 1510.00, 302.00)]
    public void Revision_par_commande_la_tva_descend_dans_les_sections(double? coef1, double? coef2, double ht, double tva)
    {
        List<DocumentLigneBtp> Section(long id, int ordre, decimal montant, double? coef)
        {
            List<DocumentLigneBtp> l =
            [
                new() { LigId = id, LigOrdre = ordre, LigTylId = TL.Section, LigTypePrix = "V" },
                new() { LigId = id + 1, LigParentId = id, LigOrdre = 1, LigTylId = TL.Element, LigQte = 1, LigPv = montant, LigPvFixe = true, LigTvaId = 1, LigTypePrix = "V" },
            ];
            if (coef is double c)
                l.Add(new()
                {
                    LigId = id + 2, LigParentId = id, LigOrdre = 2, LigTylId = TL.PiedHt, LigLibelleHtml = "Révision des prix", LigTypePrix = "V",
                    LigPiedMode = "C", LigPiedBase = "TOTAL_HT", LigPiedSens = 1, LigPiedValeur = (decimal)c,
                });
            return l;
        }
        var d = new DocumentCompletBtp
        {
            Document = new DocumentBtp(),
            Lignes = [.. Section(10, 1, 1000m, coef1), .. Section(20, 2, 500m, coef2), new() { LigId = 30, LigOrdre = 3, LigTylId = TL.Tva, LigLibelleHtml = "TVA", LigTypePrix = "V" }],
        };
        Assert.Contains(Calculer(d).Erreurs, e => e.Code == "PIED_GLOBAL");

        Assert.True(PostesMarche.DescendreTva(d));

        var r = Calculer(d);
        Assert.Empty(r.Erreurs);
        Assert.Equal(((decimal)ht, (decimal)tva, (decimal)(ht + tva)), (r.Document.EntTotalHt, r.Document.EntTotalTva, r.Document.EntTotalTtc));
        Assert.DoesNotContain(d.Lignes, l => l.LigParentId is null && l.LigTylId == TL.Tva);
        Assert.False(PostesMarche.DescendreTva(d));
    }

    /// <summary>B1226B, Q1 : acompte déduit en HT avant la TVA, retenue sur le TTC des travaux avant cette déduction.</summary>
    [Fact]
    public void Retenue_calculee_avant_la_deduction_ht_de_l_acompte()
    {
        var acompte = new DocumentLigneBtp
        {
            LigId = 4, LigOrdre = 2, LigTylId = TL.PiedHt, LigLibelleHtml = "Déduction de l'acompte n° 1", LigPiedMode = "M", LigPiedSens = -1, LigPiedValeur = 1000m, LigTypePrix = "V",
            LigProprietes = System.Text.Json.JsonSerializer.SerializeToDocument(new Dictionary<string, string> { [PostesMarche.Marqueur] = "A12" }),
        };
        var d = Facture(acompte, Tva(3));
        PostesMarche.Appliquer(d, [], 5m);
        Assert.True(PostesMarche.RetenueAvantAcompte(d, 5m, Calculer));
        var r = Calculer(d);
        Assert.Equal(6779.57m, r.Document.EntTotalTtc);
        Assert.Equal(-398.98m, Retenue(r)); // 5 % de 7 979,57
        // Second passage : rien ne change ; déduction retirée : retour au pourcentage.
        Assert.False(PostesMarche.Appliquer(d, [], 5m));
        Assert.False(PostesMarche.RetenueAvantAcompte(d, 5m, Calculer));
        d.Lignes.Remove(acompte);
        PostesMarche.Appliquer(d, [], 5m);
        PostesMarche.RetenueAvantAcompte(d, 5m, Calculer);
        Assert.Equal("P", d.Lignes.Single(l => l.LigPiedRetenue).LigPiedMode);
    }
}
