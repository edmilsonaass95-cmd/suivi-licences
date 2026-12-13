import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Montant d'un paiement par chèques : la somme des chèques que le club détient
 * ou a encaissés. Un chèque rendu à la famille n'y compte plus.
 */
export async function refreshChequePaymentAmount(
  supabase: SupabaseClient,
  paymentId: string
) {
  const { data, error } = await supabase
    .from("cheques")
    .select("montant, statut")
    .eq("payment_id", paymentId);
  if (error) return error;

  const amount = (data ?? [])
    .filter((c) => c.statut !== "rendu")
    .reduce((sum, c) => sum + Number(c.montant), 0);
  const { error: updateError } = await supabase
    .from("payments")
    .update({ amount })
    .eq("id", paymentId);
  return updateError;
}
