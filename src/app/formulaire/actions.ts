"use server";

import { createClient } from "@/lib/supabase/server";
import { soumissionSchema } from "@/lib/demandes/schema";

/** Dépose la demande d'une famille. Ne renvoie aucune donnée du club. */
export async function soumettreDemande(values: unknown, piege: string) {
  // Champ invisible : seuls les robots le remplissent.
  if (piege) return { success: true };

  const parsed = soumissionSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Données invalides" };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("soumettre_demande", {
    _payload: parsed.data,
  });
  if (error) {
    console.error("soumettre_demande:", error.message);
    return {
      error: error.message.includes("TROP_DE_DEMANDES")
        ? "Beaucoup de demandes arrivent en même temps : réessayez dans quelques minutes."
        : "L'envoi a échoué. Réessayez, ou adressez-vous au bureau.",
    };
  }
  return { success: true };
}
