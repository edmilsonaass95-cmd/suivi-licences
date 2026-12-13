import { createClient } from "@/lib/supabase/server";
import { getCurrentUserRoles } from "@/lib/auth/get-role";
import {
  ensurePlayerSeasons,
  getMaxKnownSaisonStart,
} from "@/lib/joueurs/seasons";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { fetchSaisonPaidTotals } from "@/lib/joueurs/paid-totals";
import {
  FIRST_SAISON_START,
  saisonLabel,
  saisonShortLabel,
} from "@/lib/saison-selection";
import { getSelectedSaisonStart } from "@/lib/saison-selection-cookie";
import { AddPlayerDialog } from "@/components/joueurs/add-player-dialog";
import { BulkAttachmentsDialog } from "@/components/joueurs/bulk-attachments-dialog";
import {
  PlayersTable,
  type PlayerRow,
} from "@/components/joueurs/players-table";
import { ExportPaymentsDialog } from "@/components/joueurs/export-payments-dialog";

export default async function JoueursPage() {
  const supabase = await createClient();
  const { canWrite, isAdmin } = await getCurrentUserRoles();
  const maxSaisonStart = await getMaxKnownSaisonStart(supabase);
  const selectedSaison = await getSelectedSaisonStart(maxSaisonStart);
  const previousSaison =
    selectedSaison > FIRST_SAISON_START ? selectedSaison - 1 : null;
  const [
    { data: players },
    { data: existingAttachments },
    { data: seasonPayments },
  ] = await Promise.all([
    fetchAllRows((from, to) =>
      supabase.from("players").select("*").order("nom").range(from, to),
    ),
    canWrite
      ? fetchAllRows((from, to) =>
          supabase
            .from("attachments")
            .select("player_id, filename")
            .range(from, to),
        )
      : Promise.resolve({
          data: [] as { player_id: string; filename: string }[],
          error: null,
        }),
    fetchAllRows((from, to) =>
      supabase
        .from("payments")
        .select("id, player_id, mode")
        .eq("saison_start", selectedSaison)
        .order("id")
        .range(from, to),
    ),
  ]);

  // Vide tant que la migration des défraiements n'est pas passée.
  const { data: defraiements } = await fetchAllRows((from, to) =>
    supabase
      .from("defraiement_etats")
      .select("id, player_id, coach, reste")
      .eq("saison_start", selectedSaison)
      .gt("reste", 0)
      .order("id")
      .range(from, to)
  );
  const coachByPlayer = new Map<string, string>(
    (defraiements ?? []).map((d) => [d.player_id, d.coach])
  );

  const modesByPlayer = new Map<string, Set<string>>();
  for (const pay of seasonPayments ?? []) {
    const modes = modesByPlayer.get(pay.player_id) ?? new Set<string>();
    modes.add(pay.mode);
    modesByPlayer.set(pay.player_id, modes);
  }

  const existingFilenamesByPlayer: Record<string, string[]> = {};
  for (const a of existingAttachments ?? []) {
    if (!a.player_id) continue;
    (existingFilenamesByPlayer[a.player_id] ??= []).push(a.filename);
  }

  const playerAttributes = (players ?? []).map((p) => ({
    id: p.id,
    date_naissance: p.date_naissance,
    sexe: p.sexe as "M" | "F",
    nature: p.nature,
    niveau: p.niveau,
    hors_sarcelles: p.hors_sarcelles,
    remise: Number(p.remise),
    licence_price: Number(p.licence_price),
  }));

  const [snapshotByPlayer, paidByPlayer, previousData] =
    await Promise.all([
      ensurePlayerSeasons(supabase, playerAttributes, selectedSaison, {
        canWrite,
      }),
      fetchSaisonPaidTotals(supabase, selectedSaison),
      previousSaison !== null
        ? Promise.all([
            ensurePlayerSeasons(supabase, playerAttributes, previousSaison, {
              canWrite,
            }),
            fetchSaisonPaidTotals(supabase, previousSaison),
          ])
        : Promise.resolve(null),
    ]);

  let previousSoldeByPlayer: Map<string, number> | null = null;
  if (previousData) {
    const [previousSnapshotByPlayer, previousPaidByPlayer] = previousData;
    previousSoldeByPlayer = new Map(
      playerAttributes.map((p) => {
        const snapshot = previousSnapshotByPlayer.get(p.id);
        const licencePrice = snapshot?.licence_price ?? 0;
        const paid = previousPaidByPlayer.get(p.id) ?? 0;
        return [p.id, licencePrice - paid];
      }),
    );
  }

  const rows: PlayerRow[] = (players ?? []).map((p) => {
    const snapshot = snapshotByPlayer.get(p.id);
    const licencePrice = snapshot?.licence_price ?? 0;
    const paid = paidByPlayer.get(p.id) ?? 0;
    const solde = licencePrice - paid;
    return {
      id: p.id,
      nom: p.nom,
      prenom: p.prenom,
      sexe: p.sexe as "M" | "F",
      categorie: snapshot?.categorie ?? "—",
      niveau: snapshot?.niveau ?? p.niveau,
      nature: snapshot?.nature ?? p.nature,
      licencePrice,
      paid,
      solde,
      previousSolde: previousSoldeByPlayer?.get(p.id),
      modes: [...(modesByPlayer.get(p.id) ?? [])],
      defraiement: coachByPlayer.get(p.id) ?? null,
    };
  });

  const categories = Array.from(new Set(rows.map((r) => r.categorie))).sort();

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Joueurs</h1>
          <p className="text-muted-foreground">
            {rows.length} joueur(s) — saison {saisonLabel(selectedSaison)}
          </p>
        </div>
        <div className="flex gap-2">
          <ExportPaymentsDialog categories={categories} />
          {canWrite && (
            <BulkAttachmentsDialog
              players={(players ?? []).map((p) => ({
                id: p.id,
                nom: p.nom,
                prenom: p.prenom,
              }))}
              existingFilenamesByPlayer={existingFilenamesByPlayer}
            />
          )}
          {canWrite && (
            <AddPlayerDialog
              players={(players ?? []).map((p) => ({
                id: p.id,
                nom: p.nom,
                prenom: p.prenom,
              }))}
            />
          )}
        </div>
      </div>
      <PlayersTable
        rows={rows}
        isAdmin={isAdmin}
        canWrite={canWrite}
        soldeLabel={`Solde ${saisonShortLabel(selectedSaison)}`}
        previousSoldeLabel={
          previousSaison !== null
            ? `Solde ${saisonShortLabel(previousSaison)}`
            : undefined
        }
      />
    </div>
  );
}
