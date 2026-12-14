import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import {
  stockKey,
  type Commande,
  type Pack,
  type Remise,
  type Stock,
} from "@/lib/equipements/types";

const PHOTO_URL_SECONDS = 60 * 60;

export async function loadPacks(
  supabase: SupabaseClient
): Promise<{ packs: Pack[]; error: string | null }> {
  const [{ data: packs, error }, { data: articles }] = await Promise.all([
    supabase.from("equip_packs").select("id, nom, tailles").order("created_at"),
    supabase
      .from("equip_articles")
      .select("id, pack_id, nom, quantite, photo_path")
      .order("ordre"),
  ]);
  if (error) return { packs: [], error: error.message };

  const paths = (articles ?? []).flatMap((a) =>
    a.photo_path ? [a.photo_path] : []
  );
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data } = await supabase.storage
      .from("equipements")
      .createSignedUrls(paths, PHOTO_URL_SECONDS);
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
    }
  }

  return {
    error: null,
    packs: (packs ?? []).map((p) => ({
      id: p.id,
      nom: p.nom,
      tailles: p.tailles,
      articles: (articles ?? [])
        .filter((a) => a.pack_id === p.id)
        .map((a) => ({
          id: a.id,
          nom: a.nom,
          quantite: a.quantite,
          photoPath: a.photo_path,
          photoUrl: a.photo_path ? (urls.get(a.photo_path) ?? null) : null,
        })),
    })),
  };
}

export async function loadStock(supabase: SupabaseClient): Promise<Stock> {
  const { data } = await fetchAllRows<{
    stock: "articles" | "packs";
    pack_id: string;
    article_id: string | null;
    taille: string;
    quantite: number;
  }>((from, to) =>
    supabase
      .from("equip_stock")
      .select("*")
      .order("pack_id")
      .order("stock")
      .order("article_id")
      .order("taille")
      .range(from, to)
  );
  return Object.fromEntries(
    data.map((r) => [
      stockKey(
        r.stock,
        r.stock === "packs" ? r.pack_id : r.article_id!,
        r.taille
      ),
      r.quantite,
    ])
  );
}

export async function loadRemises(
  supabase: SupabaseClient,
  saisonStart: number,
  playerId?: string
): Promise<Remise[]> {
  const { data } = await fetchAllRows((from, to) => {
    let query = supabase
      .from("equip_remises")
      .select(
        "id, player_id, pack_id, taille, complet, updated_at, updated_by_name, equip_remise_articles(article_id)"
      )
      .eq("saison_start", saisonStart);
    if (playerId) query = query.eq("player_id", playerId);
    return query.order("id").range(from, to);
  });
  return data.map((r) => ({
    id: r.id,
    playerId: r.player_id,
    packId: r.pack_id,
    taille: r.taille,
    complet: r.complet,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by_name,
    articleIds: (r.equip_remise_articles ?? []).map(
      (a: { article_id: string }) => a.article_id
    ),
  }));
}

export async function loadCommandes(
  supabase: SupabaseClient
): Promise<Commande[]> {
  const { data } = await supabase
    .from("equip_commandes")
    .select(
      "id, nom, statut, created_at, recue_at, equip_commande_lignes(article_id, taille, quantite, quantite_recue)"
    )
    .order("created_at", { ascending: false })
    .limit(50);
  return (data ?? []).map((c) => ({
    id: c.id,
    nom: c.nom,
    statut: c.statut,
    createdAt: c.created_at,
    recueAt: c.recue_at,
    lignes: c.equip_commande_lignes.map((l) => ({
      articleId: l.article_id,
      taille: l.taille,
      quantite: l.quantite,
      quantiteRecue: l.quantite_recue,
    })),
  }));
}
