"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { deductDefraiement } from "@/app/(app)/defraiements/actions";
import { Button } from "@/components/ui/button";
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

export function DeductButton({
  defraiementId,
  coach,
  amount,
}: {
  defraiementId: string;
  coach: string;
  amount: number;
}) {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();

  async function handleDeduct() {
    setSubmitting(true);
    const result = await deductDefraiement(defraiementId);
    setSubmitting(false);
    if (result.error) {
      toast.error("Impossible de comptabiliser la déduction", {
        description: result.error,
      });
      return;
    }
    toast.success("Comptabilisé comme déduit");
    setOpen(false);
    router.refresh();
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button type="button" size="sm" />}>
        Comptabiliser comme déduit
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Déduire {eur.format(amount)} du défraiement de {coach} ?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Ce montant sera enregistré comme un règlement de la licence. En cas
            d&apos;erreur, supprime ce paiement sur la fiche du joueur.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>Annuler</AlertDialogCancel>
          <AlertDialogAction
            disabled={submitting}
            onClick={(e) => {
              e.preventDefault();
              handleDeduct();
            }}
          >
            {submitting ? "Enregistrement..." : "Comptabiliser"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
