"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserRoles } from "@/lib/auth/get-role";
import { getSaisonStart } from "@/lib/categorie-fff";

const NOT_ALLOWED = "Action réservée aux administrateurs et gestionnaires.";

function revalidate(playerId: string) {
  revalidatePath("/defraiements");
  revalidatePath("/joueurs");
  revalidatePath("/dashboard");
  revalidatePath(`/joueurs/${playerId}`);
}

/** Note (ou corrige) le coach qui prend en charge la licence de la saison en cours. */
export async function setDefraiement(playerId: string, coach: string) {
  const { canWrite } = await getCurrentUserRoles();
  if (!canWrite) return { error: NOT_ALLOWED };
  const name = coach.trim().replace(/\s+/g, " ");
  if (!name) return { error: "Indique le nom et le prénom du coach." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const saisonStart = getSaisonStart();

  const { data: existing } = await supabase
    .from("defraiements")
    .select("id")
    .eq("player_id", playerId)
    .eq("saison_start", saisonStart)
    .maybeSingle();

  const { error } = existing
    ? await supabase
        .from("defraiements")
        .update({ coach: name })
        .eq("id", existing.id)
    : await supabase.from("defraiements").insert({
        player_id: playerId,
        saison_start: saisonStart,
        coach: name,
        created_by: user?.id,
      });
  if (error) return { error: error.message };

  revalidate(playerId);
  return { success: true };
}

export async function removeDefraiement(defraiementId: string) {
  const { canWrite } = await getCurrentUserRoles();
  if (!canWrite) return { error: NOT_ALLOWED };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("defraiements")
    .delete()
    .eq("id", defraiementId)
    .select("player_id")
    .single();
  if (error) return { error: error.message };

  revalidate(data.player_id);
  return { success: true };
}

/**
 * Comptabilise le montant restant comme déduit du défraiement du coach : il
 * devient un règlement de la licence. Supprimer ce paiement l'annule.
 */
export async function deductDefraiement(defraiementId: string) {
  const { canWrite } = await getCurrentUserRoles();
  if (!canWrite) return { error: NOT_ALLOWED };

  const supabase = await createClient();
  // Relu au moment de déduire : la famille a pu payer entre-temps.
  const { data: etat, error: fetchError } = await supabase
    .from("defraiement_etats")
    .select("player_id, saison_start, coach, reste")
    .eq("id", defraiementId)
    .single();
  if (fetchError || !etat) {
    return { error: fetchError?.message ?? "Défraiement introuvable" };
  }
  const amount = Number(etat.reste);
  if (amount <= 0) {
    return { error: "Plus rien à déduire : la licence est couverte." };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase.from("payments").insert({
    player_id: etat.player_id,
    mode: "defraiement",
    amount,
    note: `Déduit du défraiement de ${etat.coach}`,
    saison_start: etat.saison_start,
    created_by: user?.id,
  });
  if (error) return { error: error.message };

  revalidate(etat.player_id);
  return { success: true, amount };
}
