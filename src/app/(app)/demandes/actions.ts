"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserRoles } from "@/lib/auth/get-role";
import { createPayment } from "@/app/(app)/joueurs/actions";
import { paymentSchema } from "@/lib/joueurs/schemas";
import { REMISE_PARENTE } from "@/lib/joueurs/pricing";
import { refreshPlayerPrices } from "@/lib/joueurs/seasons";

const NOT_ALLOWED = "Action réservée aux administrateurs et gestionnaires.";

export type ValidationLicencie = {
  playerId: string;
  /** Appliquer la réduction frère ou sœur sur la fiche (2e licencié et suivants). */
  remiseFratrie?: boolean;
  paiements: {
    mode: "espece" | "cb" | "pass_aglo" | "pass_sport" | "ancv";
    montant: number;
    reference?: string;
  }[];
  cheques: {
    montant: number;
    numero?: string;
    banque?: string;
    date: string;
  }[];
};

async function staffIdentity() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, email")
    .eq("id", user?.id ?? "")
    .maybeSingle();
  return {
    supabase,
    userId: user?.id,
    name: profile?.full_name || profile?.email || user?.email || null,
  };
}

/**
 * Ajoute les paiements d'une demande sur les fiches choisies. La demande est
 * d'abord réservée, pour qu'elle ne puisse pas être validée deux fois.
 */
export async function validerDemande(
  demandeId: string,
  payeur: string,
  licencies: ValidationLicencie[]
) {
  const { canWrite } = await getCurrentUserRoles();
  if (!canWrite) return { error: NOT_ALLOWED };

  // Tout est vérifié avant d'écrire quoi que ce soit.
  const note = `Formulaire famille — payé par ${payeur}`;
  const payments: { playerId: string; values: unknown }[] = [];
  for (const licencie of licencies) {
    if (!licencie.playerId) {
      return { error: "Choisis la fiche de chaque licencié." };
    }
    for (const p of licencie.paiements) {
      payments.push({
        playerId: licencie.playerId,
        values: {
          mode: p.mode,
          amount: p.montant,
          note: p.reference ? `N° ${p.reference} — ${note}` : note,
        },
      });
    }
    if (licencie.cheques.length > 0) {
      payments.push({
        playerId: licencie.playerId,
        values: {
          mode: "cheque",
          note,
          cheques: licencie.cheques.map((c) => ({
            montant: c.montant,
            date_encaissement: c.date,
            banque: c.banque || undefined,
            numero_cheque: c.numero || undefined,
          })),
        },
      });
    }
  }
  if (payments.length === 0) return { error: "Aucun paiement à enregistrer." };
  for (const payment of payments) {
    const parsed = paymentSchema.safeParse(payment.values);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Données invalides" };
    }
  }

  const { supabase, userId, name } = await staffIdentity();
  const { data: claimed, error: claimError } = await supabase
    .from("demandes_paiement")
    .update({
      statut: "validee",
      traitee_par: userId,
      traitee_par_nom: name,
      traitee_at: new Date().toISOString(),
    })
    .eq("id", demandeId)
    .eq("statut", "en_attente")
    .select("id");
  if (claimError) return { error: claimError.message };
  if (!claimed?.length) return { error: "Cette demande a déjà été traitée." };

  // Réduction frères et sœurs : posée sur la fiche avant les paiements, pour
  // que le prix corresponde à celui annoncé à la famille. Une remise déjà
  // saisie n'est pas remplacée.
  const siblings = licencies
    .slice(1)
    .filter((l) => l.remiseFratrie && l.playerId !== licencies[0].playerId)
    .map((l) => l.playerId);
  if (siblings.length > 0) {
    const { error: remiseError } = await supabase
      .from("players")
      .update({
        remise: REMISE_PARENTE,
        remise_motif: "parente",
        remise_lien_joueur_id: licencies[0].playerId,
        remise_note: "Formulaire famille",
      })
      .in("id", siblings)
      .is("remise_motif", null);
    if (remiseError) console.error("remise fratrie:", remiseError.message);
    await refreshPlayerPrices(supabase, siblings);
  }

  let created = 0;
  const errors: string[] = [];
  for (const payment of payments) {
    const result = await createPayment(payment.playerId, payment.values);
    if ("error" in result && result.error) errors.push(result.error);
    else created++;
  }

  if (errors.length > 0) {
    const message = `${created} paiement(s) enregistré(s), ${errors.length} en échec : ${errors[0]}`;
    await supabase
      .from("demandes_paiement")
      .update(
        // Rien n'est passé : la demande reste à traiter.
        created === 0
          ? {
              statut: "en_attente",
              traitee_par: null,
              traitee_par_nom: null,
              traitee_at: null,
            }
          : { erreur: message }
      )
      .eq("id", demandeId);
    revalidatePath("/demandes");
    return { error: message };
  }

  revalidatePath("/demandes");
  return { success: true, created };
}

export async function refuserDemande(demandeId: string) {
  const { canWrite } = await getCurrentUserRoles();
  if (!canWrite) return { error: NOT_ALLOWED };

  const { supabase, userId, name } = await staffIdentity();
  const { error } = await supabase
    .from("demandes_paiement")
    .update({
      statut: "refusee",
      traitee_par: userId,
      traitee_par_nom: name,
      traitee_at: new Date().toISOString(),
    })
    .eq("id", demandeId)
    .eq("statut", "en_attente");
  if (error) return { error: error.message };

  revalidatePath("/demandes");
  return { success: true };
}
