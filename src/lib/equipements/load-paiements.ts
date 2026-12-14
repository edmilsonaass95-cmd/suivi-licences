import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

type Relation = { player_id: string } | { player_id: string }[] | null;

/** Paiements attendus par joueur : chèques à venir et prélèvements planifiés. */
export async function loadPaiements(
  supabase: SupabaseClient,
  saisonStart: number,
  playerId?: string
) {
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: cheques }, { data: prelevements }] = await Promise.all([
    fetchAllRows((from, to) => {
      let query = supabase
        .from("cheques")
        .select("id, montant, payments!inner(player_id, saison_start)")
        .eq("statut", "a_encaisser")
        .gte("date_encaissement", today)
        .eq("payments.saison_start", saisonStart);
      if (playerId) query = query.eq("payments.player_id", playerId);
      return query.order("id").range(from, to);
    }),
    fetchAllRows((from, to) => {
      let query = supabase
        .from("prelevements")
        .select("id, montant, payments!inner(player_id, saison_start)")
        .eq("statut", "prevu")
        .eq("payments.saison_start", saisonStart);
      if (playerId) query = query.eq("payments.player_id", playerId);
      return query.order("id").range(from, to);
    }),
  ]);

  const byPlayer = (rows: { montant: number; payments: unknown }[]) => {
    const totals = new Map<string, number>();
    for (const row of rows) {
      const relation = row.payments as Relation;
      const payment = Array.isArray(relation) ? relation[0] : relation;
      if (!payment) continue;
      totals.set(
        payment.player_id,
        (totals.get(payment.player_id) ?? 0) + Number(row.montant)
      );
    }
    return totals;
  };

  return {
    chequesAVenir: byPlayer(cheques),
    prelevementsPrevus: byPlayer(prelevements),
  };
}
