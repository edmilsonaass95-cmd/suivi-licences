"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDownIcon } from "lucide-react";

import type { Pack, Remise, Stock } from "@/lib/equipements/types";
import {
  ETAT_PAIEMENT_CLASS,
  ETAT_PAIEMENT_LABEL,
  type EtatPaiement,
} from "@/lib/equipements/paiement";
import { normalizeForMatching } from "@/lib/joueurs/name-matching";
import {
  RemiseDialog,
  type RemisePlayer,
} from "@/components/equipements/remise-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export type DistributionPlayer = RemisePlayer & { categorie: string };

type EtatEquipement = "a_remettre" | "partiel" | "complet";

const EQUIPEMENT_LABEL: Record<EtatEquipement, string> = {
  a_remettre: "À remettre",
  partiel: "Partiel",
  complet: "Complet",
};

const MAX_ROWS = 100;

const eur = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

const selectClass = "h-8 rounded-lg border border-input bg-background px-2 text-sm";

export function DistributionList({
  players,
  packs,
  stock,
  remises,
  canWrite,
}: {
  players: DistributionPlayer[];
  packs: Pack[];
  stock: Stock;
  remises: Remise[];
  canWrite: boolean;
}) {
  const [search, setSearch] = useState("");
  // Situations de paiement retenues ; vide = toutes.
  const [paiements, setPaiements] = useState<EtatPaiement[]>([]);
  const [equipement, setEquipement] = useState("tous");
  const [openId, setOpenId] = useState<string | null>(null);

  const byPlayer = new Map<string, Remise[]>();
  for (const r of remises) {
    byPlayer.set(r.playerId, [...(byPlayer.get(r.playerId) ?? []), r]);
  }
  const etatEquipement = (id: string): EtatEquipement => {
    const own = byPlayer.get(id) ?? [];
    if (own.length === 0) return "a_remettre";
    return packs.every((p) => own.some((r) => r.packId === p.id && r.complet))
      ? "complet"
      : "partiel";
  };

  const words = normalizeForMatching(search).split(" ").filter(Boolean);
  const filtered = players.filter((p) => {
    const name = normalizeForMatching(p.nom);
    return (
      words.every((w) => name.includes(w)) &&
      (paiements.length === 0 || paiements.includes(p.etat)) &&
      (equipement === "tous" || etatEquipement(p.id) === equipement)
    );
  });
  const opened = players.find((p) => p.id === openId);

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        <Input
          className="max-w-xs"
          placeholder="Rechercher un joueur..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-8 items-center gap-1.5 rounded-lg border border-input bg-background px-2 text-sm">
            {paiements.length === 0
              ? "Tous les paiements"
              : paiements.length === 1
                ? ETAT_PAIEMENT_LABEL[paiements[0]]
                : `${paiements.length} situations de paiement`}
            <ChevronDownIcon className="size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-60">
            <DropdownMenuCheckboxItem
              checked={paiements.length === 0}
              onCheckedChange={() => setPaiements([])}
            >
              Tous les paiements
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            {(Object.keys(ETAT_PAIEMENT_LABEL) as EtatPaiement[]).map((k) => (
              <DropdownMenuCheckboxItem
                key={k}
                checked={paiements.includes(k)}
                onCheckedChange={(checked) =>
                  setPaiements((prev) =>
                    checked ? [...prev, k] : prev.filter((x) => x !== k)
                  )
                }
              >
                {ETAT_PAIEMENT_LABEL[k]}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <select
          aria-label="Équipement"
          className={selectClass}
          value={equipement}
          onChange={(e) => setEquipement(e.target.value)}
        >
          <option value="tous">Tous les équipements</option>
          {Object.entries(EQUIPEMENT_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {packs.length === 0 && (
        <p className="mb-3 text-sm text-muted-foreground">
          Crée d&apos;abord un pack dans l&apos;onglet « Packs ».
        </p>
      )}
      <p className="mb-2 text-sm text-muted-foreground">
        {filtered.length} joueur(s)
        {filtered.length > MAX_ROWS &&
          ` — les ${MAX_ROWS} premiers sont affichés, précise la recherche`}
      </p>

      <div className="overflow-x-auto rounded-xl ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Joueur</TableHead>
              <TableHead>Paiement</TableHead>
              <TableHead>Équipement</TableHead>
              {canWrite && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.slice(0, MAX_ROWS).map((p) => {
              const etat = etatEquipement(p.id);
              return (
                <TableRow key={p.id}>
                  <TableCell>
                    <Link href={`/joueurs/${p.id}`} className="hover:underline">
                      {p.nom}
                    </Link>
                    <span className="text-muted-foreground"> · {p.categorie}</span>
                  </TableCell>
                  <TableCell>
                    <Badge className={ETAT_PAIEMENT_CLASS[p.etat]}>
                      {ETAT_PAIEMENT_LABEL[p.etat]}
                      {p.reste > 0 && `, reste ${eur.format(p.reste)}`}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={etat === "complet" ? "default" : "outline"}>
                      {EQUIPEMENT_LABEL[etat]}
                    </Badge>
                  </TableCell>
                  {canWrite && (
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={packs.length === 0}
                        onClick={() => setOpenId(p.id)}
                      >
                        {etat === "a_remettre"
                          ? "Remettre"
                          : etat === "partiel"
                            ? "Compléter"
                            : "Modifier"}
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {opened && (
        <RemiseDialog
          key={opened.id}
          player={opened}
          packs={packs}
          stock={stock}
          remises={byPlayer.get(opened.id) ?? []}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}
