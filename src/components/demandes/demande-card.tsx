"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2Icon, UserPlusIcon } from "lucide-react";

import {
  refuserDemande,
  validerDemande,
  type ValidationLicencie,
} from "@/app/(app)/demandes/actions";
import type { Demande } from "@/lib/demandes/schema";
import { PAYMENT_MODE_LABELS } from "@/lib/joueurs/schemas";
import { NATURE_LABELS, REMISE_PARENTE } from "@/lib/joueurs/pricing";
import { matchPlayersForFilename } from "@/lib/joueurs/name-matching";
import { formatDateFr } from "@/lib/date";
import {
  CreatePlayerDialog,
  type CreatedPlayer,
} from "@/components/prelevements/create-player-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

const eur = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

type Player = {
  id: string;
  nom: string;
  prenom: string;
  date_naissance?: string;
  remise_motif?: string | null;
};

const birthYear = (p: Player) => p.date_naissance?.slice(0, 4) ?? "";

/** Une ligne modifiable : paiement simple ou chèque. */
type Line = {
  key: string;
  label: string;
  detail: string;
  amount: string;
  removed: boolean;
};

function initialLines(licencie: Demande["licencies"][number]): Line[] {
  return [
    ...licencie.paiements.map((p, i) => ({
      key: `p${i}`,
      label: PAYMENT_MODE_LABELS[p.mode],
      detail: p.reference ? `N° ${p.reference}` : "",
      amount: String(p.montant),
      removed: false,
    })),
    ...licencie.cheques.map((c, i) => ({
      key: `c${i}`,
      label: "Chèque",
      detail: [
        c.numero && `n° ${c.numero}`,
        c.banque,
        `encaissé le ${formatDateFr(c.date)}`,
      ]
        .filter(Boolean)
        .join(" · "),
      amount: String(c.montant),
      removed: false,
    })),
  ];
}

function candidatesFor(
  licencie: Demande["licencies"][number],
  players: Player[]
) {
  const byName = matchPlayersForFilename(
    `${licencie.nom} ${licencie.prenom}`,
    players
  );
  const sameYear = byName.filter(
    (p) => birthYear(p) === String(licencie.annee)
  );
  // Choisi d'office seulement si le nom ET l'année désignent une seule fiche.
  return { byName, preselected: sameYear.length === 1 ? sameYear[0].id : "" };
}

export function DemandeCard({
  id,
  recue,
  demande,
  players: serverPlayers,
  canWrite,
}: {
  id: string;
  recue: string;
  demande: Demande | null;
  players: Player[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [created, setCreated] = useState<CreatedPlayer[]>([]);
  const players: Player[] = [
    ...serverPlayers,
    ...created.filter((c) => !serverPlayers.some((p) => p.id === c.id)),
  ];
  const [chosen, setChosen] = useState<string[]>(
    () =>
      demande?.licencies.map((l) => candidatesFor(l, serverPlayers).preselected) ??
      []
  );
  const [lines, setLines] = useState<Line[][]>(
    () => demande?.licencies.map(initialLines) ?? []
  );
  const [creatingFor, setCreatingFor] = useState<number | null>(null);
  // Réduction frères et sœurs, proposée dès le deuxième licencié.
  const [sansRemise, setSansRemise] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);

  async function handleRefuse() {
    const result = await refuserDemande(id);
    if (result.error) {
      toast.error("Impossible de refuser", { description: result.error });
      return;
    }
    toast.success("Demande refusée");
    router.refresh();
  }

  async function handleValidate() {
    if (!demande) return;
    const licencies: ValidationLicencie[] = demande.licencies.map((l, i) => {
      const amountOf = (key: string) => {
        const line = lines[i].find((x) => x.key === key)!;
        return line.removed ? null : Number(line.amount.replace(",", "."));
      };
      return {
        playerId: chosen[i],
        remiseFratrie: i > 0 && !sansRemise.includes(i),
        paiements: l.paiements.flatMap((p, j) => {
          const montant = amountOf(`p${j}`);
          return montant === null ? [] : [{ ...p, montant }];
        }),
        cheques: l.cheques.flatMap((c, j) => {
          const montant = amountOf(`c${j}`);
          return montant === null ? [] : [{ ...c, montant }];
        }),
      };
    });

    setSubmitting(true);
    const result = await validerDemande(id, demande.payeur.nom, licencies);
    setSubmitting(false);
    if (result.error) {
      toast.error("Validation impossible", { description: result.error });
    } else {
      toast.success("Paiements ajoutés sur les fiches");
    }
    router.refresh();
  }

  function setLine(i: number, key: string, patch: Partial<Line>) {
    setLines((prev) =>
      prev.map((list, j) =>
        j === i
          ? list.map((x) => (x.key === key ? { ...x, ...patch } : x))
          : list
      )
    );
  }

  const refuseButton = canWrite && (
    <AlertDialog>
      <AlertDialogTrigger
        render={<Button type="button" variant="ghost" size="sm" />}
      >
        Refuser
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Refuser cette demande ?</AlertDialogTitle>
          <AlertDialogDescription>
            Aucun paiement ne sera enregistré.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={handleRefuse}>
            Refuser
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  if (!demande) {
    return (
      <div className="flex items-center justify-between rounded-xl bg-card p-4 text-sm shadow-sm ring-1 ring-foreground/10">
        <span>Demande illisible reçue le {recue}.</span>
        {refuseButton}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl bg-card p-4 shadow-sm ring-1 ring-foreground/10">
      <p className="text-sm">
        <strong>{demande.payeur.nom}</strong>
        {demande.payeur.telephone && ` · ${demande.payeur.telephone}`}
        <span className="text-muted-foreground"> — reçue le {recue}</span>
      </p>

      {demande.licencies.map((l, i) => {
        const { byName } = candidatesFor(l, players);
        const selected = players.find((p) => p.id === chosen[i]);
        const total = lines[i]
          .filter((x) => !x.removed)
          .reduce((sum, x) => sum + (Number(x.amount.replace(",", ".")) || 0), 0);
        return (
          <div key={i} className="space-y-2 rounded-lg border p-3">
            <p className="font-medium">
              {l.nom} {l.prenom}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                {[
                  `né(e) en ${l.annee}`,
                  l.sexe && (l.sexe === "F" ? "Féminin" : "Masculin"),
                  l.ville,
                  l.nature && NATURE_LABELS[l.nature],
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <select
                aria-label={`Fiche de ${l.nom} ${l.prenom}`}
                className="h-8 max-w-full rounded-lg border border-input bg-background px-2"
                disabled={!canWrite || submitting}
                value={chosen[i]}
                onChange={(e) =>
                  setChosen((prev) =>
                    prev.map((v, j) => (j === i ? e.target.value : v))
                  )
                }
              >
                <option value="">Choisir la fiche…</option>
                {byName.length > 0 && (
                  <optgroup label="Même nom">
                    {byName.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nom} {p.prenom} {birthYear(p)}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Tous les joueurs">
                  {players.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nom} {p.prenom} {birthYear(p)}
                    </option>
                  ))}
                </optgroup>
              </select>
              {selected ? (
                <Link
                  href={`/joueurs/${selected.id}`}
                  target="_blank"
                  className="underline-offset-4 hover:underline"
                >
                  Voir la fiche
                </Link>
              ) : (
                canWrite && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCreatingFor(i)}
                  >
                    <UserPlusIcon />
                    Créer le joueur
                  </Button>
                )
              )}
            </div>
            {selected &&
              birthYear(selected) &&
              birthYear(selected) !== String(l.annee) && (
                <p className="text-xs text-destructive">
                  Attention : la fiche indique {birthYear(selected)}, la
                  famille {l.annee}.
                </p>
              )}
            <ul className="space-y-1.5">
              {lines[i].map((line) => (
                <li
                  key={line.key}
                  className="flex flex-wrap items-center gap-2 text-sm"
                >
                  <span className={line.removed ? "line-through" : undefined}>
                    {line.label}
                    {line.detail && (
                      <span className="text-muted-foreground">
                        {" "}
                        · {line.detail}
                      </span>
                    )}
                  </span>
                  <Input
                    className="ml-auto w-24 text-right"
                    inputMode="decimal"
                    aria-label={`Montant ${line.label}`}
                    disabled={!canWrite || line.removed || submitting}
                    value={line.amount}
                    onChange={(e) =>
                      setLine(i, line.key, { amount: e.target.value })
                    }
                  />
                  {canWrite && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={
                        line.removed ? "Remettre la ligne" : "Retirer la ligne"
                      }
                      onClick={() =>
                        setLine(i, line.key, { removed: !line.removed })
                      }
                    >
                      <Trash2Icon />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {i > 0 &&
              (selected?.remise_motif ? (
                <p className="text-xs text-muted-foreground">
                  Une remise est déjà enregistrée sur cette fiche : elle est
                  conservée.
                </p>
              ) : (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={!sansRemise.includes(i)}
                    disabled={!canWrite || submitting}
                    onCheckedChange={(checked) =>
                      setSansRemise((prev) =>
                        checked === true
                          ? prev.filter((x) => x !== i)
                          : [...prev, i]
                      )
                    }
                  />
                  Appliquer la réduction frère ou sœur (−{" "}
                  {eur.format(REMISE_PARENTE)})
                </label>
              ))}
            <p className="text-right text-sm">
              Total : <strong>{eur.format(total)}</strong>
            </p>
          </div>
        );
      })}

      {canWrite && (
        <div className="flex justify-end gap-2">
          {refuseButton}
          <Button
            type="button"
            size="sm"
            disabled={submitting || chosen.some((v) => !v)}
            onClick={handleValidate}
          >
            {submitting ? "Enregistrement..." : "Valider"}
          </Button>
        </div>
      )}

      {creatingFor !== null && (
        <CreatePlayerDialog
          key={creatingFor}
          nomPrenom={`${demande.licencies[creatingFor].nom} ${demande.licencies[creatingFor].prenom}`}
          initial={{
            nom: demande.licencies[creatingFor].nom.toUpperCase(),
            prenom: demande.licencies[creatingFor].prenom,
            sexe: demande.licencies[creatingFor].sexe,
            ville: demande.licencies[creatingFor].ville,
            nature: demande.licencies[creatingFor].nature,
          }}
          open
          onOpenChange={(next) => {
            if (!next) setCreatingFor(null);
          }}
          onCreated={(player) => {
            setCreated((prev) => [...prev, player]);
            setChosen((prev) =>
              prev.map((v, j) => (j === creatingFor ? player.id : v))
            );
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
