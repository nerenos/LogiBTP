using LogiBTP.Bibliotheque.Web;
using Npgsql;

namespace LogiBTP.Api.Btp;

/// <summary>Bibliothèque du cœur : les ouvrages se recalculent par le moteur de devis BTP (coefficients d'une période modifiés) ; la fusion d'un article provisoire reporte ses références.</summary>
public sealed class SpecialisationBibliothequeBtp : SpecialisationBibliotheque
{
    public override void RecalculerOuvrage(Element ouvrage) => ElementsBibliotheque.RecalculerOuvrage(ouvrage);

    /// <summary>Lignes de pièces : lien <c>lig_art_id</c> et référence de <c>lig_proprietes.element</c> (id, bibliothèque, code) reportés sur la cible.</summary>
    private const string SqlLignes = """
        UPDATE document_ligne SET lig_art_id = @c,
            lig_proprietes = CASE WHEN lig_proprietes #>> '{element,id}' = @st
                THEN jsonb_set(lig_proprietes, '{element}', (lig_proprietes -> 'element') || (SELECT jsonb_build_object('id', e.ele_id, 'bib', b.bib_code, 'code', e.ele_code)
                    FROM element e JOIN bibliotheque b ON b.bib_id = e.ele_bib_id WHERE e.ele_id = @c))
                ELSE lig_proprietes END
        WHERE lig_art_id = @s OR lig_proprietes #>> '{element,id}' = @st
        """;

    /// <summary>Tables du module Stock, de l'équipement installé et du paramétrage SAV : reportées seulement si elles existent (clés étrangères sans suppression en cascade).</summary>
    private static readonly (string Quoi, string Table, string Sql)[] Reports =
    [
        ("mouvements", "stk_mouvement", "UPDATE stk_mouvement SET mvt_ele_id = @c WHERE mvt_ele_id = @s"),
        ("comptages", "stk_comptage", "UPDATE stk_comptage SET cpt_ele_id = @c WHERE cpt_ele_id = @s"),
        ("bordereaux", "stk_bordereau_ligne", "UPDATE stk_bordereau_ligne SET bli_ele_id = @c WHERE bli_ele_id = @s"),
        ("lots", "stk_lot", "UPDATE stk_lot SET lot_ele_id = @c WHERE lot_ele_id = @s"),
        ("equipements", "equipement_installe", "UPDATE equipement_installe SET eqi_ele_id = @c WHERE eqi_ele_id = @s"),
        ("sav", "parametre_sav", "UPDATE parametre_sav SET psa_ele_mo_id = @c WHERE psa_ele_mo_id = @s"),
    ];

    public override async Task<IReadOnlyDictionary<string, int>> ReporterFusionElementAsync(NpgsqlConnection cnx, NpgsqlTransaction tx, long source, long cible, CancellationToken ct)
    {
        async Task<int> Executer(string sql)
        {
            await using var cmd = new NpgsqlCommand(sql, cnx, tx);
            cmd.Parameters.Add(new NpgsqlParameter("s", source));
            cmd.Parameters.Add(new NpgsqlParameter("c", cible));
            cmd.Parameters.Add(new NpgsqlParameter("st", source.ToString(System.Globalization.CultureInfo.InvariantCulture)));
            return await cmd.ExecuteNonQueryAsync(ct);
        }
        async Task<bool> Existe(string table)
        {
            await using var cmd = new NpgsqlCommand("SELECT to_regclass(@t) IS NOT NULL", cnx, tx);
            cmd.Parameters.Add(new NpgsqlParameter("t", table));
            return await cmd.ExecuteScalarAsync(ct) is true;
        }
        var r = new Dictionary<string, int>(StringComparer.Ordinal) { ["lignes"] = await Executer(SqlLignes) };
        foreach (var (quoi, table, sql) in Reports) if (await Existe(table)) r[quoi] = await Executer(sql);
        return r;
    }
}
