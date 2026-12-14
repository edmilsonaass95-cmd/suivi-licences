"use client";

import { useState } from "react";
import { ShirtIcon } from "lucide-react";

import type { Pack, Remise, Stock } from "@/lib/equipements/types";
import { formatDateFr } from "@/lib/date";
import {
  RemiseDialog,
  type RemisePlayer,
} from "@/components/equipements/remise-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/** Équipements d'un licencié, sur sa fiche. */
export function PlayerEquipement({
  player,
  packs,
  stock,
  remises,
  canWrite,
}: {
  player: RemisePlayer;
  packs: Pack[];
  stock: Stock;
  remises: Remise[];
  canWrite: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (packs.length === 0) return null;

  const complete = packs.every((p) =>
    remises.some((r) => r.packId === p.id && r.complet)
  );

  return (
    <div className="mb-6 rounded-xl bg-card p-4 text-sm shadow-sm ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-medium">
          <ShirtIcon className="size-4" />
          Équipement
          <Badge variant={complete ? "default" : "outline"}>
            {remises.length === 0
              ? "À remettre"
              : complete
                ? "Récupéré au complet"
                : "Récupéré partiellement"}
          </Badge>
        </p>
        {canWrite && (
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
            {remises.length === 0 ? "Remettre" : "Modifier la remise"}
          </Button>
        )}
      </div>
      {remises.length > 0 && (
        <ul className="mt-3 space-y-2">
          {packs.map((pack) => {
            const remise = remises.find((r) => r.packId === pack.id);
            const got = pack.articles.filter((a) =>
              remise?.articleIds.includes(a.id)
            );
            const missing = pack.articles.filter(
              (a) => !remise?.articleIds.includes(a.id)
            );
            return (
              <li key={pack.id}>
                <p className="font-medium">
                  {pack.nom}
                  {remise && ` — taille ${remise.taille}`}
                </p>
                {got.length > 0 && (
                  <p className="text-muted-foreground">
                    Reçu : {got.map((a) => a.nom).join(", ")}
                  </p>
                )}
                {missing.length > 0 && (
                  <p>
                    Reste à recevoir :{" "}
                    <strong>{missing.map((a) => a.nom).join(", ")}</strong>
                  </p>
                )}
                {remise && (
                  <p className="text-xs text-muted-foreground">
                    Mis à jour le {formatDateFr(remise.updatedAt)}
                    {remise.updatedBy && ` par ${remise.updatedBy}`}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {open && (
        <RemiseDialog
          player={player}
          packs={packs}
          stock={stock}
          remises={remises}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
