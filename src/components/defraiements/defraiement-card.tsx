"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { HandCoinsIcon } from "lucide-react";

import {
  removeDefraiement,
  setDefraiement,
} from "@/app/(app)/defraiements/actions";
import {
  DEFRAIEMENT_STATUT_LABEL,
  defraiementStatut,
  type DefraiementEtat,
} from "@/lib/joueurs/defraiement";
import { DeductButton } from "@/components/defraiements/deduct-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const eur = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

/** Prise en charge de la licence par un coach, sur la fiche d'un joueur. */
export function DefraiementCard({
  playerId,
  etat,
  coaches,
  canWrite,
}: {
  playerId: string;
  etat: DefraiementEtat | null;
  coaches: string[];
  canWrite: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [coach, setCoach] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const result = await setDefraiement(playerId, coach);
    setSubmitting(false);
    if (result.error) {
      toast.error("Impossible d'enregistrer le défraiement", {
        description: result.error,
      });
      return;
    }
    toast.success("Défraiement noté");
    setEditing(false);
    router.refresh();
  }

  async function handleRemove() {
    if (!etat) return;
    const result = await removeDefraiement(etat.id);
    if (result.error) {
      toast.error("Impossible de retirer le défraiement", {
        description: result.error,
      });
      return;
    }
    toast.success("Défraiement retiré");
    router.refresh();
  }

  function openForm() {
    setCoach(etat?.coach ?? "");
    setEditing(true);
  }

  if (!etat && !canWrite) return null;

  const statut = etat ? defraiementStatut(etat) : null;

  return (
    <div className="mb-6">
      {etat ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card p-4 text-sm shadow-sm ring-1 ring-foreground/10">
          <div>
            <p className="flex flex-wrap items-center gap-2 font-medium">
              <HandCoinsIcon className="size-4" />
              Défraiement — {etat.coach}
              <Badge variant={statut === "a_deduire" ? "outline" : "secondary"}>
                {DEFRAIEMENT_STATUT_LABEL[statut!]}
              </Badge>
            </p>
            <p className="mt-1 text-muted-foreground">
              {statut === "a_deduire" &&
                `${eur.format(Number(etat.reste))} à la charge du coach. `}
              {Number(etat.deduit) > 0 &&
                `${eur.format(Number(etat.deduit))} déjà déduit(s).`}
              {statut === "annule" &&
                "La famille a réglé ou prévu la totalité : rien à déduire."}
            </p>
          </div>
          {canWrite && (
            <div className="flex flex-wrap gap-2">
              {statut === "a_deduire" && (
                <DeductButton
                  defraiementId={etat.id}
                  coach={etat.coach}
                  amount={Number(etat.reste)}
                />
              )}
              <Button type="button" variant="outline" size="sm" onClick={openForm}>
                Changer de coach
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={handleRemove}>
                Retirer
              </Button>
            </div>
          )}
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={openForm}>
          <HandCoinsIcon />
          Défraiement : prise en charge par un coach
        </Button>
      )}

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Défraiement</DialogTitle>
            <DialogDescription>
              Le coach prend en charge ce qui reste à payer. Le solde reste dû
              tant que le montant n&apos;est pas comptabilisé comme déduit, et
              aucune relance n&apos;est envoyée.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="coach">Coach (nom et prénom)</Label>
              <Input
                id="coach"
                list="coaches"
                required
                autoComplete="off"
                value={coach}
                onChange={(e) => setCoach(e.target.value)}
              />
              <datalist id="coaches">
                {coaches.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Enregistrement..." : "Enregistrer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
