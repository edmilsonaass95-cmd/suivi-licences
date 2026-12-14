"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCheckIcon, TriangleAlertIcon } from "lucide-react";

import { remettre } from "@/app/(app)/equipement/actions";
import { stockKey, type Pack, type Remise, type Stock } from "@/lib/equipements/types";
import {
  ETAT_PAIEMENT_CLASS,
  ETAT_PAIEMENT_LABEL,
  type EtatPaiement,
} from "@/lib/equipements/paiement";
import { ArticlePhoto } from "@/components/equipements/article-photo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type RemisePlayer = {
  id: string;
  nom: string;
  etat: EtatPaiement;
  reste: number;
};

const eur = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

function PackBlock({
  playerId,
  pack,
  stock,
  remise,
}: {
  playerId: string;
  pack: Pack;
  stock: Stock;
  remise: Remise | undefined;
}) {
  const [taille, setTaille] = useState(remise?.taille ?? pack.tailles[0]);
  const [checked, setChecked] = useState<string[]>(remise?.articleIds ?? []);
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  const all = pack.articles.every((a) => checked.includes(a.id));
  const missing = pack.articles.filter((a) => !checked.includes(a.id)).length;
  const packsDispo = stock[stockKey("packs", pack.id, taille)] ?? 0;

  async function handleSave() {
    setSaving(true);
    const result = await remettre(playerId, pack.id, taille, checked);
    setSaving(false);
    if (result.error) {
      toast.error("Remise impossible", { description: result.error });
      return;
    }
    toast.success(checked.length === 0 ? "Remise annulée" : "Remise enregistrée");
    router.refresh();
  }

  return (
    <section className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{pack.nom}</h3>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Taille
          <select
            className="h-8 rounded-lg border border-input bg-background px-2 text-foreground"
            value={taille}
            disabled={saving}
            onChange={(e) => setTaille(e.target.value)}
          >
            {pack.tailles.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        {packsDispo} pack(s) assemblé(s) en {taille}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={saving}
        onClick={() => setChecked(all ? [] : pack.articles.map((a) => a.id))}
      >
        <CheckCheckIcon />
        {all ? "Tout décocher" : "Pack complet"}
      </Button>
      <ul className="space-y-1">
        {pack.articles.map((a) => (
          <li key={a.id}>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={checked.includes(a.id)}
                disabled={saving}
                onCheckedChange={(on) =>
                  setChecked((prev) =>
                    on === true
                      ? [...prev, a.id]
                      : prev.filter((x) => x !== a.id)
                  )
                }
              />
              <ArticlePhoto url={a.photoUrl} alt={a.nom} className="size-9" />
              <span>
                {a.nom}
                {a.quantite > 1 && ` × ${a.quantite}`}
              </span>
              <span className="ml-auto text-xs text-muted-foreground">
                {stock[stockKey("articles", a.id, taille)] ?? 0} hors pack
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-sm">
          {checked.length === 0
            ? "Rien de remis"
            : all
              ? "Remise complète"
              : `Remise partielle : ${missing} article(s) à recevoir`}
        </span>
        <Button
          type="button"
          size="sm"
          disabled={saving || (checked.length === 0 && !remise)}
          onClick={handleSave}
        >
          {saving ? "Enregistrement..." : "Enregistrer"}
        </Button>
      </div>
    </section>
  );
}

/** Remise des équipements à un licencié, pack par pack. */
export function RemiseDialog({
  player,
  packs,
  stock,
  remises,
  onClose,
}: {
  player: RemisePlayer;
  packs: Pack[];
  stock: Stock;
  remises: Remise[];
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Équipement de {player.nom}</DialogTitle>
          <DialogDescription>
            Coche les articles que le licencié a reçus.
          </DialogDescription>
        </DialogHeader>
        <div>
          <Badge className={ETAT_PAIEMENT_CLASS[player.etat]}>
            {ETAT_PAIEMENT_LABEL[player.etat]}
            {player.reste > 0 && `, reste ${eur.format(player.reste)}`}
          </Badge>
        </div>
        {player.etat === "aucun" && (
          <p className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">
            <TriangleAlertIcon className="size-4 shrink-0" />
            Aucun paiement enregistré ni programmé pour ce licencié.
          </p>
        )}
        {packs.map((pack) => (
          <PackBlock
            key={pack.id}
            playerId={player.id}
            pack={pack}
            stock={stock}
            remise={remises.find((r) => r.packId === pack.id)}
          />
        ))}
      </DialogContent>
    </Dialog>
  );
}
