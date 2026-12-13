"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  returnCheque,
  type ReplacementMode,
} from "@/app/(app)/echeancier/actions";
import { PAYMENT_MODE_LABELS } from "@/lib/joueurs/schemas";
import { FRAIS_PAIEMENT_EN_LIGNE } from "@/lib/joueurs/pricing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

type Choice = ReplacementMode | "aucun";

const CHOICE_LABELS: Record<Choice, string> = {
  espece: PAYMENT_MODE_LABELS.espece,
  cb: PAYMENT_MODE_LABELS.cb,
  virement: PAYMENT_MODE_LABELS.virement,
  autre: PAYMENT_MODE_LABELS.autre,
  aucun: "Rien pour l'instant (le solde reste dû)",
};

export type ReturnedCheque = {
  id: string;
  numero: string;
  montant: number;
};

/** Rend un chèque à la famille, en enregistrant ce qui le remplace. */
export function ReturnChequeDialog({
  cheque,
  onClose,
}: {
  cheque: ReturnedCheque;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState<Choice>("espece");
  const [amount, setAmount] = useState(String(cheque.montant));
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const result = await returnCheque(
      cheque.id,
      choice === "aucun" ? null : { mode: choice, amount: Number(amount) }
    );
    setSubmitting(false);

    if (result.error) {
      toast.error("Impossible de rendre le chèque", {
        description: result.error,
      });
      return;
    }
    toast.success("Chèque rendu");
    router.refresh();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !submitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rendre le chèque {cheque.numero}</DialogTitle>
          <DialogDescription>
            Chèque de {eur.format(cheque.montant)}. Il reste sur la fiche avec
            le statut « Rendu » : rien n&apos;est effacé.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Remplacé par</Label>
            <Select value={choice} onValueChange={(v) => setChoice(v as Choice)}>
              <SelectTrigger className="w-full">
                <SelectValue>
                  {(v: string) => CHOICE_LABELS[v as Choice]}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {Object.entries(CHOICE_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {choice !== "aucun" && (
            <div className="space-y-1.5">
              <Label htmlFor="replacement-amount">Montant reçu (€)</Label>
              <Input
                id="replacement-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              {choice === "cb" && (
                <p className="text-sm text-muted-foreground">
                  Paiement en ligne : la licence est majorée de{" "}
                  {eur.format(FRAIS_PAIEMENT_EN_LIGNE)}, une seule fois.
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Enregistrement..." : "Rendre le chèque"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
