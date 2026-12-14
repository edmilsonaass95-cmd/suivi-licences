import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";

import { createClient } from "@/lib/supabase/server";
import { getCurrentUserRoles } from "@/lib/auth/get-role";
import { getCategorieFFF, getSaisonStart } from "@/lib/categorie-fff";
import { formatDateFr, parseDateOnly } from "@/lib/date";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AddPaymentDialog } from "@/components/joueurs/add-payment-dialog";
import { EditPlayerDialog } from "@/components/joueurs/edit-player-dialog";
import { PaymentHistory, type PaymentRow } from "@/components/joueurs/payment-history";
import { PaymentJournal } from "@/components/joueurs/payment-journal";
import { PlayerEquipement } from "@/components/equipements/player-equipement";
import { loadPacks, loadRemises, loadStock } from "@/lib/equipements/data";
import { loadPaiements } from "@/lib/equipements/load-paiements";
import { etatPaiement } from "@/lib/equipements/paiement";
import { DefraiementCard } from "@/components/defraiements/defraiement-card";
import type { DefraiementEtat } from "@/lib/joueurs/defraiement";
import type { PaymentEvent } from "@/lib/joueurs/payment-events";
import { AttachmentsSection } from "@/components/joueurs/attachments-section";
import { ExportPlayerPdfButton } from "@/components/joueurs/export-player-pdf-button";
import { ExportReceiptButton } from "@/components/joueurs/export-receipt-button";
import { REMISE_MOTIF_LABELS } from "@/lib/joueurs/schemas";
import {
  FRAIS_PAIEMENT_EN_LIGNE,
  NATURE_LABELS,
  NIVEAU_LABELS,
  type Nature,
  type Niveau,
} from "@/lib/joueurs/pricing";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

const eur = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

export default async function PlayerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const [
    { data: player },
    { data: balance },
    { data: payments },
    { data: allPlayers },
    { data: attachments },
    { data: events },
    { data: defraiement },
    { data: coachRows },
    { isAdmin, canWrite },
  ] = await Promise.all([
    supabase.from("players").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("player_balances")
      .select("*")
      .eq("player_id", id)
      .maybeSingle(),
    supabase
      .from("payments")
      .select("*, cheques(*), prelevements(*)")
      .eq("player_id", id)
      .order("created_at", { ascending: false }),
    fetchAllRows((from, to) =>
      supabase.from("players").select("id, nom, prenom").order("nom").range(from, to)
    ),
    supabase
      .from("attachments")
      .select("id, filename, file_path, created_at")
      .eq("player_id", id)
      .order("created_at", { ascending: false }),
    supabase
      .from("payment_events")
      .select("*")
      .eq("player_id", id)
      .order("changed_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(200),
    supabase
      .from("defraiement_etats")
      .select("*")
      .eq("player_id", id)
      .eq("saison_start", getSaisonStart())
      .maybeSingle(),
    supabase.from("defraiements").select("coach").limit(1000),
    getCurrentUserRoles(),
  ]);

  if (!player) notFound();

  // Vide tant que la migration des équipements n'est pas passée.
  const [{ packs }, stock, remises, paiements] = await Promise.all([
    loadPacks(supabase),
    loadStock(supabase),
    loadRemises(supabase, getSaisonStart(), id),
    loadPaiements(supabase, getSaisonStart(), id),
  ]);

  const linkedPlayer = player.remise_lien_joueur_id
    ? (allPlayers ?? []).find((p) => p.id === player.remise_lien_joueur_id)
    : null;

  const licencePrice = Number(player.licence_price);
  const saisonStart = getSaisonStart();
  const fraisEnLigne = (payments ?? []).some(
    (p) =>
      p.saison_start === saisonStart &&
      (p.mode === "cb" ||
        (p.mode === "prelevement" &&
          (p.prelevements ?? []).some(
            (e: { statut: string }) => e.statut !== "annule"
          )))
  );
  const paid = Number(balance?.paid ?? 0);
  const solde = Number(balance?.solde ?? licencePrice);
  const categorie = getCategorieFFF(
    parseDateOnly(player.date_naissance),
    player.sexe as "M" | "F",
    getSaisonStart()
  );

  const statutLabel =
    licencePrice > 0 && paid >= licencePrice
      ? "Payé"
      : paid > 0
        ? "Partiel"
        : "Dû";
  const remiseLabel = player.remise_motif
    ? `${eur.format(Number(player.remise))} (${REMISE_MOTIF_LABELS[player.remise_motif as "parente" | "autre"]}${
        linkedPlayer ? ` — ${linkedPlayer.nom} ${linkedPlayer.prenom}` : ""
      })`
    : "Aucune";

  const paymentRows: PaymentRow[] = (payments ?? []).map((p) => ({
    id: p.id,
    mode: p.mode,
    amount: Number(p.amount),
    note: p.note,
    created_at: p.created_at,
    cheques: (p.cheques ?? []).sort(
      (a: { numero_ordre: number }, b: { numero_ordre: number }) =>
        a.numero_ordre - b.numero_ordre
    ),
    prelevements: (p.prelevements ?? []).sort(
      (a: { numero_echeance: number }, b: { numero_echeance: number }) =>
        a.numero_echeance - b.numero_echeance
    ),
  }));

  return (
    <div>
      <Link
        href="/joueurs"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        Retour aux joueurs
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">
            {player.nom} {player.prenom}
          </h1>
          <div className="mt-1 flex items-center gap-2">
            <Badge variant="outline">{categorie}</Badge>
            {licencePrice > 0 && paid >= licencePrice ? (
              <Badge>Payé</Badge>
            ) : paid > 0 ? (
              <Badge className="border-transparent bg-amber-500 text-white">
                Partiel
              </Badge>
            ) : (
              <Badge variant="destructive">Dû</Badge>
            )}
            {Number(defraiement?.reste ?? 0) > 0 && (
              <Badge variant="outline">Défraiement</Badge>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <ExportPlayerPdfButton
            player={{
              nom: player.nom,
              prenom: player.prenom,
              sexe: player.sexe as "M" | "F",
              categorie,
              dateNaissance: formatDateFr(player.date_naissance),
              email: player.email,
              telephone: player.telephone,
              ville: player.ville,
              nature: player.nature as Nature,
              niveau: player.niveau as Niveau,
              remiseLabel,
              notes: player.notes,
              licencePrice,
              paid,
              solde,
              statutLabel,
            }}
            payments={paymentRows}
          />
          {canWrite && <ExportReceiptButton playerId={player.id} />}
          {canWrite && (
            <EditPlayerDialog
              key={`${player.nom}|${player.prenom}|${player.date_naissance}|${player.sexe}|${player.nature}|${player.niveau}|${player.ville}|${player.remise_note ?? ""}`}
              playerId={player.id}
              initial={{
                nom: player.nom,
                prenom: player.prenom,
                date_naissance: player.date_naissance,
                sexe: player.sexe as "M" | "F",
                nature: player.nature as Nature,
                niveau: player.niveau as Niveau,
                email: player.email,
                telephone: player.telephone,
                ville: player.ville,
                remise: Number(player.remise ?? 0),
                remise_motif: player.remise_motif,
                remise_lien_joueur_id: player.remise_lien_joueur_id,
                remise_note: player.remise_note,
              }}
              fraisEnLigne={fraisEnLigne}
              players={(allPlayers ?? []).map((p) => ({
                id: p.id,
                nom: p.nom,
                prenom: p.prenom,
              }))}
            />
          )}
          {canWrite && <AddPaymentDialog playerId={player.id} />}
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card size="sm">
          <CardContent>
            <p className="text-xs text-muted-foreground">Prix licence</p>
            <p className="font-heading text-lg font-semibold">
              {eur.format(licencePrice)}
            </p>
            {fraisEnLigne && (
              <p className="text-xs text-muted-foreground">
                dont {eur.format(FRAIS_PAIEMENT_EN_LIGNE)} de frais de paiement en ligne
              </p>
            )}
          </CardContent>
        </Card>
        <Card size="sm">
          <CardContent>
            <p className="text-xs text-muted-foreground">Payé</p>
            <p className="font-heading text-lg font-semibold">
              {eur.format(paid)}
            </p>
          </CardContent>
        </Card>
        <Card size="sm">
          <CardContent>
            <p className="text-xs text-muted-foreground">Solde</p>
            <p className="font-heading text-lg font-semibold">
              {eur.format(solde)}
            </p>
          </CardContent>
        </Card>
        <Card size="sm">
          <CardContent>
            <p className="text-xs text-muted-foreground">Date de naissance</p>
            <p className="font-heading text-lg font-semibold">
              {formatDateFr(player.date_naissance)}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="mb-6">
        <CardContent className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <p>
            <span className="text-muted-foreground">E-mail : </span>
            {player.email ?? "—"}
          </p>
          <p>
            <span className="text-muted-foreground">Téléphone : </span>
            {player.telephone ?? "—"}
          </p>
          <p>
            <span className="text-muted-foreground">Ville : </span>
            {player.ville ?? "—"}
          </p>
          <p>
            <span className="text-muted-foreground">Nature : </span>
            {NATURE_LABELS[player.nature as Nature]}
          </p>
          <p>
            <span className="text-muted-foreground">Niveau : </span>
            {NIVEAU_LABELS[player.niveau as Niveau]}
          </p>
          <p>
            <span className="text-muted-foreground">Remise : </span>
            {player.remise_motif
              ? `${eur.format(Number(player.remise))} (${REMISE_MOTIF_LABELS[player.remise_motif as "parente" | "autre"]}${
                  linkedPlayer
                    ? ` — ${linkedPlayer.nom} ${linkedPlayer.prenom}`
                    : ""
                })`
              : "Aucune"}
          </p>
          {player.remise_motif && player.remise_note && (
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Note de remise : </span>
              {player.remise_note}
            </p>
          )}
          {player.notes && (
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Notes : </span>
              {player.notes}
            </p>
          )}
        </CardContent>
      </Card>

      <DefraiementCard
        playerId={player.id}
        etat={defraiement as DefraiementEtat | null}
        coaches={[...new Set((coachRows ?? []).map((c) => c.coach))].sort()}
        canWrite={canWrite}
      />

      <PlayerEquipement
        player={{
          id: player.id,
          nom: `${player.nom} ${player.prenom}`,
          ...etatPaiement({
            prix: licencePrice,
            paye: paid,
            chequesAVenir: paiements.chequesAVenir.get(player.id) ?? 0,
            prelevementsPrevus:
              paiements.prelevementsPrevus.get(player.id) ?? 0,
          }),
        }}
        packs={packs}
        stock={stock}
        remises={remises}
        canWrite={canWrite}
      />

      <h2 className="mb-3 text-lg font-semibold">Historique des paiements</h2>
      <PaymentHistory payments={paymentRows} canWrite={canWrite} />

      <PaymentJournal events={(events ?? []) as PaymentEvent[]} />

      <div className="mt-6">
        <AttachmentsSection
          playerId={player.id}
          attachments={attachments ?? []}
          isAdmin={isAdmin}
        />
      </div>
    </div>
  );
}
