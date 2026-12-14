"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserRoles } from "@/lib/auth/get-role";
import { getSaisonStart } from "@/lib/categorie-fff";

const NOT_ALLOWED = "Action réservée aux administrateurs et gestionnaires.";

function message(error: { message: string; code?: string }) {
  if (error.message.startsWith("STOCK|")) {
    return `Stock insuffisant : ${error.message.slice(6)}.`;
  }
  if (error.message.includes("DEJA_RECUE")) {
    return "Cette commande est déjà réceptionnée.";
  }
  if (error.code === "23503") {
    return "Impossible : ce pack a déjà été distribué.";
  }
  return error.message;
}

async function writer() {
  const { canWrite } = await getCurrentUserRoles();
  return canWrite ? await createClient() : null;
}

function revalidate(playerId?: string) {
  revalidatePath("/equipement");
  if (playerId) revalidatePath(`/joueurs/${playerId}`);
}

const packSchema = z.object({
  nom: z.string().trim().min(1, "Donne un nom au pack"),
  tailles: z.array(z.string().trim().min(1)).min(1, "Indique au moins une taille"),
  articles: z
    .array(
      z.object({
        id: z.string().optional(),
        nom: z.string().trim().min(1, "Chaque article doit avoir un nom"),
        quantite: z.coerce.number().int().min(1).max(20),
        photoPath: z.string().nullable(),
      })
    )
    .min(1, "Ajoute au moins un article"),
});

/** Crée ou modifie un pack et sa composition. */
export async function savePack(packId: string | null, values: unknown) {
  const supabase = await writer();
  if (!supabase) return { error: NOT_ALLOWED };
  const parsed = packSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Données invalides" };
  }
  const v = parsed.data;

  let id = packId;
  if (id) {
    // Un article qui a déjà du stock ne peut pas être retiré : son historique
    // serait perdu.
    const kept = new Set(v.articles.flatMap((a) => (a.id ? [a.id] : [])));
    const { data: existing } = await supabase
      .from("equip_articles")
      .select("id, nom")
      .eq("pack_id", id);
    for (const article of (existing ?? []).filter((a) => !kept.has(a.id))) {
      const { count } = await supabase
        .from("equip_mouvements")
        .select("id", { count: "exact", head: true })
        .eq("article_id", article.id);
      if (count) {
        return {
          error: `« ${article.nom} » a déjà du stock : il ne peut plus être retiré.`,
        };
      }
      const { error } = await supabase
        .from("equip_articles")
        .delete()
        .eq("id", article.id);
      if (error) return { error: message(error) };
    }
    const { error } = await supabase
      .from("equip_packs")
      .update({ nom: v.nom, tailles: v.tailles })
      .eq("id", id);
    if (error) return { error: message(error) };
  } else {
    const { data, error } = await supabase
      .from("equip_packs")
      .insert({ nom: v.nom, tailles: v.tailles })
      .select("id")
      .single();
    if (error) return { error: message(error) };
    id = data.id as string;
  }

  for (const [ordre, article] of v.articles.entries()) {
    const row = {
      pack_id: id,
      nom: article.nom,
      quantite: article.quantite,
      photo_path: article.photoPath,
      ordre,
    };
    const { error } = article.id
      ? await supabase.from("equip_articles").update(row).eq("id", article.id)
      : await supabase.from("equip_articles").insert(row);
    if (error) return { error: message(error) };
  }

  revalidate();
  return { success: true };
}

export async function deletePack(packId: string) {
  const supabase = await writer();
  if (!supabase) return { error: NOT_ALLOWED };
  const { error } = await supabase.from("equip_packs").delete().eq("id", packId);
  if (error) return { error: message(error) };
  revalidate();
  return { success: true };
}

const lignesSchema = z.array(
  z.object({
    article_id: z.string(),
    taille: z.string(),
    quantite: z.coerce.number().int().min(0).max(10000),
  })
);

export async function createCommande(nom: string, lignes: unknown) {
  const supabase = await writer();
  if (!supabase) return { error: NOT_ALLOWED };
  const parsed = lignesSchema.safeParse(lignes);
  const rows = parsed.success ? parsed.data.filter((l) => l.quantite > 0) : [];
  if (!nom.trim()) return { error: "Donne un nom à la commande." };
  if (rows.length === 0) return { error: "Indique au moins une quantité." };

  const { data, error } = await supabase
    .from("equip_commandes")
    .insert({ nom: nom.trim() })
    .select("id")
    .single();
  if (error) return { error: message(error) };
  const { error: lineError } = await supabase
    .from("equip_commande_lignes")
    .insert(rows.map((l) => ({ ...l, commande_id: data.id })));
  if (lineError) return { error: message(lineError) };

  revalidate();
  return { success: true };
}

export async function recevoirCommande(commandeId: string, lignes: unknown) {
  const supabase = await writer();
  if (!supabase) return { error: NOT_ALLOWED };
  const parsed = lignesSchema.safeParse(lignes);
  if (!parsed.success) return { error: "Quantités invalides." };

  const { error } = await supabase.rpc("equip_recevoir_commande", {
    _commande: commandeId,
    _lignes: parsed.data,
  });
  if (error) return { error: message(error) };
  revalidate();
  return { success: true };
}

/** Supprime une commande qui n'est pas encore arrivée. */
export async function deleteCommande(commandeId: string) {
  const supabase = await writer();
  if (!supabase) return { error: NOT_ALLOWED };
  const { error } = await supabase
    .from("equip_commandes")
    .delete()
    .eq("id", commandeId)
    .eq("statut", "en_attente");
  if (error) return { error: message(error) };
  revalidate();
  return { success: true };
}

/** Assemble (nombre positif) ou désassemble (négatif) des packs. */
export async function assembler(packId: string, taille: string, nombre: number) {
  const supabase = await writer();
  if (!supabase) return { error: NOT_ALLOWED };
  if (!Number.isInteger(nombre) || nombre === 0) {
    return { error: "Indique un nombre de packs." };
  }
  const { error } = await supabase.rpc("equip_assembler", {
    _pack: packId,
    _taille: taille,
    _nombre: nombre,
  });
  if (error) return { error: message(error) };
  revalidate();
  return { success: true };
}

/** Enregistre les articles d'un pack que le licencié a en sa possession. */
export async function remettre(
  playerId: string,
  packId: string,
  taille: string,
  articleIds: string[]
) {
  const supabase = await writer();
  if (!supabase) return { error: NOT_ALLOWED };
  const { error } = await supabase.rpc("equip_remettre", {
    _player: playerId,
    _saison: getSaisonStart(),
    _pack: packId,
    _taille: taille,
    _articles: articleIds,
  });
  if (error) return { error: message(error) };
  revalidate(playerId);
  return { success: true };
}
