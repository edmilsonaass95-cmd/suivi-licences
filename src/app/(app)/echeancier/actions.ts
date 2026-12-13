"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserRoles } from "@/lib/auth/get-role";
import { refreshChequePaymentAmount } from "@/lib/payments/cheque-amount";
import { refreshPlayerPrices } from "@/lib/joueurs/seasons";

const VALID_STATUTS = ["a_encaisser", "encaisse", "impaye"] as const;
type ChequeStatut = (typeof VALID_STATUTS)[number];

export async function updateChequeStatut(
  chequeId: string,
  statut: ChequeStatut
) {
  if (!VALID_STATUTS.includes(statut)) {
    return { error: "Statut invalide" };
  }

  const supabase = await createClient();
  const { data: current } = await supabase
    .from("cheques")
    .select("payment_id, statut, payments(player_id)")
    .eq("id", chequeId)
    .single();

  const { error } = await supabase
    .from("cheques")
    .update({ statut })
    .eq("id", chequeId);

  if (error) return { error: error.message };

  // Un chèque rendu qui revient « à encaisser » recompte dans le paiement.
  if (current?.statut === "rendu") {
    await refreshChequePaymentAmount(supabase, current.payment_id);
  }

  const paymentsRel = current?.payments as
    | { player_id: string }
    | { player_id: string }[]
    | null
    | undefined;
  const playerId = Array.isArray(paymentsRel)
    ? paymentsRel[0]?.player_id
    : paymentsRel?.player_id;

  revalidatePath("/echeancier");
  revalidatePath("/joueurs");
  if (playerId) revalidatePath(`/joueurs/${playerId}`);
  return { success: true };
}

const REPLACEMENT_MODES = ["espece", "cb", "virement", "autre"] as const;
export type ReplacementMode = (typeof REPLACEMENT_MODES)[number];

/**
 * Rend un chèque à la famille. Il reste sur la fiche avec le statut « Rendu »
 * et, si un autre règlement le remplace, ce règlement est ajouté.
 */
export async function returnCheque(
  chequeId: string,
  replacement: { mode: ReplacementMode; amount: number } | null
) {
  const { canWrite } = await getCurrentUserRoles();
  if (!canWrite) {
    return { error: "Action réservée aux administrateurs et gestionnaires." };
  }
  if (
    replacement &&
    (!REPLACEMENT_MODES.includes(replacement.mode) ||
      !Number.isFinite(replacement.amount) ||
      replacement.amount <= 0)
  ) {
    return { error: "Règlement de remplacement invalide." };
  }

  const supabase = await createClient();
  const { data: cheque, error: fetchError } = await supabase
    .from("cheques")
    .select(
      "statut, montant, numero_cheque, numero_ordre, payment_id, payments(player_id, saison_start)"
    )
    .eq("id", chequeId)
    .single();
  if (fetchError || !cheque) {
    return { error: fetchError?.message ?? "Chèque introuvable" };
  }
  if (cheque.statut === "rendu") return { error: "Ce chèque est déjà rendu." };

  const relation = cheque.payments as unknown as
    | { player_id: string; saison_start: number }
    | { player_id: string; saison_start: number }[]
    | null;
  const payment = Array.isArray(relation) ? relation[0] : relation;
  if (!payment) return { error: "Paiement introuvable" };

  const { error: statutError } = await supabase
    .from("cheques")
    .update({ statut: "rendu" })
    .eq("id", chequeId);
  if (statutError) return { error: statutError.message };

  if (replacement) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const numero = cheque.numero_cheque
      ? `n° ${cheque.numero_cheque}`
      : `${cheque.numero_ordre}`;
    const { error: insertError } = await supabase.from("payments").insert({
      player_id: payment.player_id,
      mode: replacement.mode,
      amount: replacement.amount,
      note: `Remplace le chèque ${numero} de ${Number(cheque.montant).toFixed(2).replace(".", ",")} €`,
      saison_start: payment.saison_start,
      created_by: user?.id,
    });
    if (insertError) {
      // Sans le règlement de remplacement, le chèque reste entre nos mains.
      await supabase
        .from("cheques")
        .update({ statut: cheque.statut })
        .eq("id", chequeId);
      return { error: insertError.message };
    }
  }

  await refreshChequePaymentAmount(supabase, cheque.payment_id);
  // Un remplacement par CB ajoute les frais de paiement en ligne.
  await refreshPlayerPrices(supabase, [payment.player_id]);

  revalidatePath("/echeancier");
  revalidatePath("/joueurs");
  revalidatePath(`/joueurs/${payment.player_id}`);
  return { success: true };
}
