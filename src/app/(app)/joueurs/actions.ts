"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  paymentSchema,
  playerEditSchema,
  playerSchema,
} from "@/lib/joueurs/schemas";
import { getCategorieFFF, getSaisonStart } from "@/lib/categorie-fff";
import {
  getLicencePrice,
  isHorsSarcelles,
  NATURE_LABELS,
  NIVEAUX,
  resolveRemise,
  type Nature,
  type Niveau,
} from "@/lib/joueurs/pricing";
import { z } from "zod";
import {
  CHEQUE_STATUT_LABEL,
  PRELEVEMENT_STATUT_LABEL,
  type ChequeStatut,
  type PrelevementStatut,
} from "@/lib/joueurs/statut-labels";
import { getCurrentUserRoles } from "@/lib/auth/get-role";
import { sendMail } from "@/lib/email";
import { relanceEmailHtml } from "@/lib/joueurs/relance-email";
import {
  ensurePlayerSeasons,
  findPlayersWithFraisEnLigne,
  getMaxKnownSaisonStart,
  refreshPlayerPrices,
  upsertCurrentPlayerSeason,
} from "@/lib/joueurs/seasons";
import { getSelectedSaisonStart } from "@/lib/saison-selection-cookie";
import { saisonLabel } from "@/lib/saison-selection";
import { formatDateFr, parseDateOnly } from "@/lib/date";
import type { InvoiceData } from "@/lib/export-invoice";
import { chunk } from "@/lib/chunk";

// Au-delà de ce nombre d'identifiants, un filtre .in(...) risque de dépasser
// la limite de longueur d'URL de Supabase/PostgREST ("Bad Request").
const ID_BATCH_SIZE = 150;

const STATUT_JOUEUR_LABEL: Record<string, string> = {
  paye: "Payé",
  partiel: "Partiel",
  impaye: "Impayé",
};

export async function deletePlayers(playerIds: string[]) {
  if (playerIds.length === 0) return { error: "Aucun joueur sélectionné." };

  const supabase = await createClient();
  const idBatches = chunk(playerIds, ID_BATCH_SIZE);

  const filePaths: string[] = [];
  for (const batch of idBatches) {
    const { data: attachments, error } = await supabase
      .from("attachments")
      .select("file_path")
      .in("player_id", batch);
    if (error) return { error: error.message };
    if (attachments) filePaths.push(...attachments.map((a) => a.file_path));
  }

  for (const pathBatch of chunk(filePaths, ID_BATCH_SIZE)) {
    const { error: storageError } = await supabase.storage
      .from("attachments")
      .remove(pathBatch);
    if (storageError) return { error: storageError.message };
  }

  // On compte les lignes réellement supprimées : une règle d'accès peut en
  // écarter certaines sans renvoyer d'erreur.
  let deleted = 0;
  for (const batch of idBatches) {
    const { data, error } = await supabase
      .from("players")
      .delete()
      .in("id", batch)
      .select("id");
    if (error) return { error: error.message, deleted };
    deleted += data?.length ?? 0;
  }

  // Pas de revalidatePath ici : l'appelant supprime par paquets et rafraîchit
  // la page une seule fois à la fin. Revalider à chaque paquet refaisait le
  // calcul complet de la page Joueurs (tous les joueurs) à chaque appel.
  return { success: true, deleted };
}

export async function sendRelances(playerIds: string[]) {
  if (playerIds.length === 0) return { error: "Aucun joueur sélectionné." };

  const { canWrite } = await getCurrentUserRoles();
  if (!canWrite) {
    return { error: "Action réservée aux administrateurs et gestionnaires." };
  }

  const supabase = await createClient();
  const players: {
    id: string;
    nom: string;
    prenom: string;
    email: string | null;
    licence_price: number;
    date_naissance: string;
    sexe: "M" | "F";
  }[] = [];
  const balances: { player_id: string; solde: number }[] = [];
  // Joueurs qui ont encore une échéance de prélèvement planifiée : le solde
  // va se régler tout seul, inutile de les relancer.
  const withPlannedEcheance = new Set<string>();
  // Licence prise en charge par un coach : la famille n'est pas relancée.
  const withDefraiement = new Set<string>();

  for (const batch of chunk(playerIds, ID_BATCH_SIZE)) {
    const [
      { data: playerBatch, error: playersError },
      { data: balanceBatch, error: balancesError },
      { data: plannedBatch, error: plannedError },
      { data: defraiementBatch },
    ] = await Promise.all([
      supabase
        .from("players")
        .select("id, nom, prenom, email, licence_price, date_naissance, sexe")
        .in("id", batch),
      supabase.from("player_balances").select("*").in("player_id", batch),
      supabase
        .from("prelevements")
        .select("payments!inner(player_id)")
        .eq("statut", "prevu")
        .eq("payments.saison_start", getSaisonStart())
        .in("payments.player_id", batch),
      supabase
        .from("defraiements")
        .select("player_id")
        .eq("saison_start", getSaisonStart())
        .in("player_id", batch),
    ]);
    for (const d of defraiementBatch ?? []) withDefraiement.add(d.player_id);
    if (playersError) return { error: playersError.message };
    if (balancesError) return { error: balancesError.message };
    if (plannedError) return { error: plannedError.message };
    if (playerBatch) players.push(...playerBatch);
    if (balanceBatch) balances.push(...balanceBatch);
    for (const row of plannedBatch ?? []) {
      const rel = row.payments as unknown as
        | { player_id: string }
        | { player_id: string }[]
        | null;
      for (const pay of Array.isArray(rel) ? rel : rel ? [rel] : []) {
        withPlannedEcheance.add(pay.player_id);
      }
    }
  }

  const balanceByPlayer = new Map(
    balances.map((b) => [b.player_id, b])
  );

  let sent = 0;
  const failed: { nom: string; prenom: string; reason: string }[] = [];

  for (const p of players ?? []) {
    const balance = balanceByPlayer.get(p.id);
    const solde = Number(balance?.solde ?? p.licence_price);

    if (solde <= 0) {
      failed.push({ nom: p.nom, prenom: p.prenom, reason: "Déjà soldé" });
      continue;
    }
    if (withDefraiement.has(p.id)) {
      failed.push({ nom: p.nom, prenom: p.prenom, reason: "Défraiement" });
      continue;
    }
    if (withPlannedEcheance.has(p.id)) {
      failed.push({
        nom: p.nom,
        prenom: p.prenom,
        reason: "Prélèvement planifié",
      });
      continue;
    }
    if (!p.email) {
      failed.push({ nom: p.nom, prenom: p.prenom, reason: "Pas d'e-mail" });
      continue;
    }

    try {
      await sendMail({
        to: p.email,
        subject: "Rappel : solde de licence à régler",
        html: relanceEmailHtml({
          nom: p.nom,
          prenom: p.prenom,
          categorie: getCategorieFFF(
            parseDateOnly(p.date_naissance),
            p.sexe,
            getSaisonStart()
          ),
          solde,
        }),
      });
      sent++;
    } catch (e) {
      failed.push({
        nom: p.nom,
        prenom: p.prenom,
        reason: e instanceof Error ? e.message : "Erreur d'envoi",
      });
    }
  }

  return { success: true, sent, failed };
}

export async function createPlayer(values: unknown) {
  const parsed = playerSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Données invalides" };
  }
  const v = parsed.data;

  const categorie = getCategorieFFF(
    parseDateOnly(v.date_naissance),
    v.sexe,
    getSaisonStart()
  );
  const horsSarcelles = isHorsSarcelles(v.ville);
  const remise = resolveRemise(v.remise_motif, v.remise);
  const licencePrice = getLicencePrice(
    categorie,
    v.sexe,
    v.nature,
    horsSarcelles,
    remise,
    v.niveau
  );

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("players")
    .insert({
      nom: v.nom,
      prenom: v.prenom,
      date_naissance: v.date_naissance,
      sexe: v.sexe,
      email: v.email || null,
      telephone: v.telephone || null,
      ville: v.ville,
      nature: v.nature,
      niveau: v.niveau,
      hors_sarcelles: horsSarcelles,
      remise,
      remise_motif: v.remise_motif === "aucune" ? null : v.remise_motif,
      remise_lien_joueur_id:
        v.remise_motif === "parente" ? v.remise_lien_joueur_id : null,
      remise_note:
        v.remise_motif === "aucune" ? null : v.remise_note?.trim() || null,
      licence_price: licencePrice,
      notes: v.notes || null,
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return {
        error:
          "Un joueur avec ce nom, prénom et cette date de naissance existe déjà.",
      };
    }
    return { error: error.message };
  }

  await upsertCurrentPlayerSeason(supabase, {
    id: data.id,
    date_naissance: v.date_naissance,
    sexe: v.sexe,
    nature: v.nature,
    niveau: v.niveau,
    hors_sarcelles: horsSarcelles,
    remise,
  });

  revalidatePath("/joueurs");
  return { id: data.id as string };
}

export async function updatePlayer(playerId: string, values: unknown) {
  const parsed = playerEditSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Données invalides" };
  }
  const v = parsed.data;

  if (v.remise_motif === "parente" && v.remise_lien_joueur_id === playerId) {
    return { error: "Un joueur ne peut pas être lié à lui-même." };
  }

  const supabase = await createClient();
  const { data: player, error: fetchError } = await supabase
    .from("players")
    .select("id")
    .eq("id", playerId)
    .single();

  if (fetchError || !player) {
    return { error: fetchError?.message ?? "Joueur introuvable" };
  }

  const categorie = getCategorieFFF(
    parseDateOnly(v.date_naissance),
    v.sexe,
    getSaisonStart()
  );
  const horsSarcelles = isHorsSarcelles(v.ville);
  const remise = resolveRemise(v.remise_motif, v.remise);
  const fraisEnLigne = (
    await findPlayersWithFraisEnLigne(supabase, [playerId], getSaisonStart())
  ).has(playerId);
  const licencePrice = getLicencePrice(
    categorie,
    v.sexe,
    v.nature,
    horsSarcelles,
    remise,
    v.niveau,
    fraisEnLigne
  );

  const { error } = await supabase
    .from("players")
    .update({
      nom: v.nom.trim(),
      prenom: v.prenom.trim(),
      date_naissance: v.date_naissance,
      sexe: v.sexe,
      email: v.email || null,
      telephone: v.telephone || null,
      ville: v.ville,
      nature: v.nature,
      niveau: v.niveau,
      hors_sarcelles: horsSarcelles,
      remise,
      remise_motif: v.remise_motif === "aucune" ? null : v.remise_motif,
      remise_lien_joueur_id:
        v.remise_motif === "parente" ? v.remise_lien_joueur_id : null,
      remise_note:
        v.remise_motif === "aucune" ? null : v.remise_note?.trim() || null,
      licence_price: licencePrice,
    })
    .eq("id", playerId);

  if (error) {
    if (error.code === "23505") {
      return {
        error:
          "Un autre joueur avec ce nom, prénom et cette date de naissance existe déjà.",
      };
    }
    return { error: error.message };
  }

  await upsertCurrentPlayerSeason(supabase, {
    id: playerId,
    date_naissance: v.date_naissance,
    sexe: v.sexe,
    nature: v.nature,
    niveau: v.niveau,
    hors_sarcelles: horsSarcelles,
    remise,
    frais_en_ligne: fraisEnLigne,
  });

  revalidatePath(`/joueurs/${playerId}`);
  revalidatePath("/joueurs");
  return { success: true };
}

/** Modification rapide du niveau depuis la liste des joueurs (sans passer par la fiche). */
export async function updatePlayerNiveau(playerId: string, niveau: unknown) {
  const parsed = z.enum(NIVEAUX).safeParse(niveau);
  if (!parsed.success) {
    return { error: "Niveau invalide" };
  }

  const supabase = await createClient();
  const { data: player, error: fetchError } = await supabase
    .from("players")
    .select("date_naissance, sexe, nature, hors_sarcelles, remise")
    .eq("id", playerId)
    .single();

  if (fetchError || !player) {
    return { error: fetchError?.message ?? "Joueur introuvable" };
  }

  const categorie = getCategorieFFF(
    parseDateOnly(player.date_naissance),
    player.sexe as "M" | "F",
    getSaisonStart()
  );
  const fraisEnLigne = (
    await findPlayersWithFraisEnLigne(supabase, [playerId], getSaisonStart())
  ).has(playerId);
  const licencePrice = getLicencePrice(
    categorie,
    player.sexe as "M" | "F",
    player.nature,
    player.hors_sarcelles,
    Number(player.remise),
    parsed.data,
    fraisEnLigne
  );

  const { error } = await supabase
    .from("players")
    .update({ niveau: parsed.data, licence_price: licencePrice })
    .eq("id", playerId);

  if (error) return { error: error.message };

  await upsertCurrentPlayerSeason(supabase, {
    id: playerId,
    date_naissance: player.date_naissance,
    sexe: player.sexe as "M" | "F",
    nature: player.nature,
    niveau: parsed.data,
    hors_sarcelles: player.hors_sarcelles,
    remise: Number(player.remise),
    frais_en_ligne: fraisEnLigne,
  });

  revalidatePath(`/joueurs/${playerId}`);
  revalidatePath("/joueurs");
  revalidatePath("/dashboard");
  return { success: true };
}

export async function createPayment(playerId: string, values: unknown) {
  const parsed = paymentSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Données invalides" };
  }
  const v = parsed.data;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const amount =
    v.mode === "cheque"
      ? v.cheques.reduce((sum, c) => sum + c.montant, 0)
      : v.mode === "prelevement"
        ? v.echeances.reduce((sum, e) => sum + e.montant, 0)
        : v.amount;

  const { data: payment, error } = await supabase
    .from("payments")
    .insert({
      player_id: playerId,
      mode: v.mode,
      amount,
      note: v.note || null,
      created_by: user?.id,
      saison_start: getSaisonStart(),
    })
    .select("id")
    .single();

  if (error) return { error: error.message };

  if (v.mode === "cheque") {
    const { error: chequesError } = await supabase.from("cheques").insert(
      v.cheques.map((c, i) => ({
        payment_id: payment.id,
        numero_ordre: i + 1,
        montant: c.montant,
        date_encaissement: c.date_encaissement,
        banque: c.banque || null,
        numero_cheque: c.numero_cheque || null,
      }))
    );
    if (chequesError) return { error: chequesError.message };
  }

  if (v.mode === "prelevement") {
    const { error: prelevementsError } = await supabase
      .from("prelevements")
      .insert(
        v.echeances.map((e, i) => ({
          payment_id: payment.id,
          numero_echeance: i + 1,
          montant: e.montant,
          date_prelevement: e.date_prelevement,
        }))
      );
    if (prelevementsError) return { error: prelevementsError.message };
  }

  await refreshPlayerPrices(supabase, [playerId]);

  revalidatePath(`/joueurs/${playerId}`);
  revalidatePath("/joueurs");
  return { id: payment.id as string };
}

export async function updatePayment(paymentId: string, values: unknown) {
  const parsed = paymentSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Données invalides" };
  }
  const v = parsed.data;

  const supabase = await createClient();

  const { data: existing, error: fetchError } = await supabase
    .from("payments")
    .select("id, player_id, mode")
    .eq("id", paymentId)
    .single();

  if (fetchError || !existing) {
    return { error: fetchError?.message ?? "Paiement introuvable" };
  }

  // Un chèque ou un prélèvement porte ses propres lignes (échéances) : changer
  // son mode les ferait disparaître, on le refuse.
  if (
    existing.mode !== v.mode &&
    (existing.mode === "cheque" || existing.mode === "prelevement")
  ) {
    return {
      error:
        "Le mode d'un chèque ou d'un prélèvement ne peut pas être modifié : supprime ce paiement et crée-en un nouveau.",
    };
  }

  // Les chèques rendus restent sur la fiche mais ne comptent pas.
  const returnedChequeIds = new Set<string>();
  if (v.mode === "cheque") {
    const { data: returned } = await supabase
      .from("cheques")
      .select("id")
      .eq("payment_id", paymentId)
      .eq("statut", "rendu");
    for (const c of returned ?? []) returnedChequeIds.add(c.id);
  }

  const amount =
    v.mode === "cheque"
      ? v.cheques
          .filter((c) => !c.id || !returnedChequeIds.has(c.id))
          .reduce((sum, c) => sum + c.montant, 0)
      : v.mode === "prelevement"
        ? v.echeances.reduce((sum, e) => sum + e.montant, 0)
        : v.amount;

  const { error } = await supabase
    .from("payments")
    .update({ mode: v.mode, amount, note: v.note || null })
    .eq("id", paymentId);

  if (error) return { error: error.message };

  if (v.mode === "cheque") {
    const { data: existingCheques } = await supabase
      .from("cheques")
      .select("id")
      .eq("payment_id", paymentId);
    const existingIds = new Set((existingCheques ?? []).map((c) => c.id));
    const keptIds = new Set(v.cheques.map((c) => c.id).filter(Boolean));

    const toDelete = [...existingIds].filter((id) => !keptIds.has(id));
    if (toDelete.length > 0) {
      await supabase.from("cheques").delete().in("id", toDelete);
    }

    for (const [i, c] of v.cheques.entries()) {
      const row = {
        numero_ordre: i + 1,
        montant: c.montant,
        date_encaissement: c.date_encaissement,
        banque: c.banque || null,
        numero_cheque: c.numero_cheque || null,
      };
      if (c.id && existingIds.has(c.id)) {
        await supabase.from("cheques").update(row).eq("id", c.id);
      } else {
        await supabase
          .from("cheques")
          .insert({ ...row, payment_id: paymentId });
      }
    }
  }

  if (v.mode === "prelevement") {
    const { data: existingEcheances } = await supabase
      .from("prelevements")
      .select("id")
      .eq("payment_id", paymentId);
    const existingIds = new Set((existingEcheances ?? []).map((e) => e.id));
    const keptIds = new Set(v.echeances.map((e) => e.id).filter(Boolean));

    const toDelete = [...existingIds].filter((id) => !keptIds.has(id));
    if (toDelete.length > 0) {
      await supabase.from("prelevements").delete().in("id", toDelete);
    }

    for (const [i, e] of v.echeances.entries()) {
      const row = {
        numero_echeance: i + 1,
        montant: e.montant,
        date_prelevement: e.date_prelevement,
      };
      if (e.id && existingIds.has(e.id)) {
        await supabase.from("prelevements").update(row).eq("id", e.id);
      } else {
        await supabase
          .from("prelevements")
          .insert({ ...row, payment_id: paymentId });
      }
    }
  }

  await refreshPlayerPrices(supabase, [existing.player_id]);

  revalidatePath(`/joueurs/${existing.player_id}`);
  revalidatePath("/joueurs");
  revalidatePath("/echeancier");
  revalidatePath("/prelevements");
  return { success: true };
}

export async function deletePayment(paymentId: string) {
  const supabase = await createClient();

  const { data: payment, error: fetchError } = await supabase
    .from("payments")
    .select("player_id")
    .eq("id", paymentId)
    .single();

  if (fetchError || !payment) {
    return { error: fetchError?.message ?? "Paiement introuvable" };
  }

  const { error } = await supabase
    .from("payments")
    .delete()
    .eq("id", paymentId);

  if (error) return { error: error.message };

  await refreshPlayerPrices(supabase, [payment.player_id]);

  revalidatePath(`/joueurs/${payment.player_id}`);
  revalidatePath("/joueurs");
  revalidatePath("/echeancier");
  revalidatePath("/prelevements");
  return { success: true };
}

export async function getPaymentsForExport(filters?: {
  mode?: string;
  categorie?: string;
  genre?: string;
  statutJoueur?: string;
}) {
  const supabase = await createClient();
  let query = supabase
    .from("payments")
    .select(
      "player_id, mode, amount, note, created_at, players(nom, prenom, sexe, date_naissance, licence_price), cheques(statut), prelevements(statut)"
    )
    .order("created_at", { ascending: false });

  if (filters?.mode && filters.mode !== "tous") {
    query = query.eq("mode", filters.mode);
  }

  const { data, error } = await query;

  if (error) return { error: error.message };

  const playerIds = Array.from(
    new Set((data ?? []).map((p) => p.player_id).filter(Boolean))
  );
  const balances: { player_id: string; paid: number }[] = [];
  for (const batch of chunk(playerIds, ID_BATCH_SIZE)) {
    const { data: balanceBatch, error: balancesError } = await supabase
      .from("player_balances")
      .select("player_id, paid")
      .in("player_id", batch);
    if (balancesError) return { error: balancesError.message };
    if (balanceBatch) balances.push(...balanceBatch);
  }
  const paidByPlayer = new Map(
    balances.map((b) => [b.player_id, Number(b.paid)])
  );

  const saisonStart = getSaisonStart();
  let rows = (data ?? []).map((p) => {
    const playersRel = p.players as
      | { nom: string; prenom: string; sexe: "M" | "F"; date_naissance: string; licence_price: number }
      | { nom: string; prenom: string; sexe: "M" | "F"; date_naissance: string; licence_price: number }[]
      | null;
    const player = Array.isArray(playersRel) ? playersRel[0] : playersRel;
    const categorie = player
      ? getCategorieFFF(parseDateOnly(player.date_naissance), player.sexe, saisonStart)
      : null;

    const licencePrice = player ? Number(player.licence_price) : 0;
    const paid = paidByPlayer.get(p.player_id) ?? 0;
    const isSolde = licencePrice > 0 && paid >= licencePrice;
    const statutJoueur = !player
      ? null
      : isSolde
        ? "paye"
        : paid > 0
          ? "partiel"
          : "impaye";

    let statut = "Encaissé";
    if (p.mode === "cheque") {
      const labels = Array.from(
        new Set(
          (p.cheques as { statut: ChequeStatut }[]).map(
            (c) => CHEQUE_STATUT_LABEL[c.statut]
          )
        )
      );
      statut = labels.join(" / ") || "—";
    } else if (p.mode === "prelevement") {
      const labels = Array.from(
        new Set(
          (p.prelevements as { statut: PrelevementStatut }[]).map(
            (e) => PRELEVEMENT_STATUT_LABEL[e.statut]
          )
        )
      );
      statut = labels.join(" / ") || "—";
    }

    return {
      joueur: player ? `${player.nom} ${player.prenom}` : "—",
      sexe: player?.sexe ?? null,
      categorie,
      mode: p.mode,
      amount: Number(p.amount),
      statut,
      statutJoueur,
      statutJoueurLabel: statutJoueur ? STATUT_JOUEUR_LABEL[statutJoueur] : "—",
      note: p.note,
      created_at: p.created_at,
    };
  });

  if (filters?.genre && filters.genre !== "tous") {
    rows = rows.filter((r) => r.sexe === filters.genre);
  }
  if (filters?.categorie && filters.categorie !== "toutes") {
    rows = rows.filter((r) => r.categorie === filters.categorie);
  }
  if (filters?.statutJoueur && filters.statutJoueur !== "tous") {
    rows = rows.filter((r) => {
      if (filters.statutJoueur === "reste_a_payer") {
        return r.statutJoueur === "partiel" || r.statutJoueur === "impaye";
      }
      return r.statutJoueur === filters.statutJoueur;
    });
  }

  return { rows };
}

/**
 * Données de la facture acquittée d'un joueur pour la saison sélectionnée : seuls
 * les règlements réellement encaissés y figurent (chèques encaissés,
 * prélèvements prélevés, paiements simples).
 */
export async function getReceiptData(
  playerId: string
): Promise<{ data: InvoiceData } | { error: string }> {
  const { canWrite } = await getCurrentUserRoles();
  if (!canWrite) {
    return { error: "Action réservée aux administrateurs et gestionnaires." };
  }

  const supabase = await createClient();
  const saison = await getSelectedSaisonStart(
    await getMaxKnownSaisonStart(supabase)
  );

  const [{ data: player }, { data: payments, error: paymentsError }] =
    await Promise.all([
      supabase.from("players").select("*").eq("id", playerId).maybeSingle(),
      supabase
        .from("payments")
        .select("mode, amount, created_at, cheques(*), prelevements(*)")
        .eq("player_id", playerId)
        .eq("saison_start", saison),
    ]);
  if (!player) return { error: "Joueur introuvable." };
  if (paymentsError) return { error: paymentsError.message };

  const snapshot = (
    await ensurePlayerSeasons(
      supabase,
      [
        {
          id: player.id,
          date_naissance: player.date_naissance,
          sexe: player.sexe as "M" | "F",
          nature: player.nature as Nature,
          niveau: player.niveau as Niveau,
          hors_sarcelles: player.hors_sarcelles,
          remise: Number(player.remise),
        },
      ],
      saison,
      { canWrite }
    )
  ).get(player.id);
  if (!snapshot) return { error: "Tarif de la saison introuvable." };

  type Settled = { sortKey: string; date: string; montant: number };
  const settled: Settled[] = [];
  for (const p of payments ?? []) {
    if (p.mode === "cheque") {
      for (const c of p.cheques ?? []) {
        if (c.statut !== "encaisse") continue;
        settled.push({
          sortKey: c.date_encaissement,
          date: formatDateFr(c.date_encaissement),
          montant: Number(c.montant),
        });
      }
    } else if (p.mode === "prelevement") {
      for (const e of p.prelevements ?? []) {
        if (e.statut !== "preleve") continue;
        settled.push({
          sortKey: e.date_prelevement,
          date: formatDateFr(e.date_prelevement),
          montant: Number(e.montant),
        });
      }
    } else {
      settled.push({
        sortKey: p.created_at,
        date: formatDateFr(p.created_at),
        montant: Number(p.amount),
      });
    }
  }
  if (settled.length === 0) {
    return { error: "Aucun règlement encaissé pour cette saison." };
  }
  settled.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  const lastSettled = settled[settled.length - 1];

  const { data: seq, error: seqError } = await supabase.rpc(
    "get_receipt_number",
    { _player_id: playerId, _saison_start: saison }
  );
  if (seqError || typeof seq !== "number") {
    return {
      error: seqError?.message ?? "Impossible d'attribuer un numéro de reçu.",
    };
  }

  return {
    data: {
      numero: `${saison}-${String(seq).padStart(4, "0")}`,
      dateEmission: formatDateFr(new Date()),
      saisonLabel: saisonLabel(saison),
      player: {
        nom: player.nom,
        prenom: player.prenom,
        dateNaissance: formatDateFr(player.date_naissance),
        categorie: snapshot.categorie,
      },
      natureLabel: NATURE_LABELS[snapshot.nature],
      licencePrice: snapshot.licence_price,
      paid: settled.reduce((sum, r) => sum + r.montant, 0),
      dateReglement: lastSettled.date,
    },
  };
}
