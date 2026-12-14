"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { assembler } from "@/app/(app)/equipement/actions";
import { stockKey, type Pack, type Stock } from "@/lib/equipements/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function PackStock({
  pack,
  stock,
  canWrite,
}: {
  pack: Pack;
  stock: Stock;
  canWrite: boolean;
}) {
  const [taille, setTaille] = useState(pack.tailles[0]);
  const [nombre, setNombre] = useState("");
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  const loose = (articleId: string, t: string) =>
    stock[stockKey("articles", articleId, t)] ?? 0;
  const assembled = (t: string) => stock[stockKey("packs", pack.id, t)] ?? 0;
  const max = pack.articles.length
    ? Math.min(
        ...pack.articles.map((a) => Math.floor(loose(a.id, taille) / a.quantite))
      )
    : 0;

  async function run(sign: 1 | -1) {
    setSaving(true);
    const result = await assembler(pack.id, taille, sign * Number(nombre));
    setSaving(false);
    if (result.error) {
      toast.error(sign > 0 ? "Assemblage impossible" : "Désassemblage impossible", {
        description: result.error,
      });
      return;
    }
    toast.success(sign > 0 ? "Packs assemblés" : "Packs désassemblés");
    setNombre("");
    router.refresh();
  }

  return (
    <section className="space-y-3 rounded-xl bg-card p-4 shadow-sm ring-1 ring-foreground/10">
      <h3 className="font-semibold">{pack.nom}</h3>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Stock</TableHead>
              {pack.tailles.map((t) => (
                <TableHead key={t} className="text-right">
                  {t}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {pack.articles.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="text-muted-foreground">
                  {a.nom} (hors pack)
                </TableCell>
                {pack.tailles.map((t) => (
                  <TableCell key={t} className="text-right">
                    {loose(a.id, t)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            <TableRow>
              <TableCell className="font-medium">Packs assemblés</TableCell>
              {pack.tailles.map((t) => (
                <TableCell key={t} className="text-right font-semibold">
                  {assembled(t)}
                </TableCell>
              ))}
            </TableRow>
          </TableBody>
        </Table>
      </div>
      {canWrite && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select
            aria-label="Taille"
            className="h-8 rounded-lg border border-input bg-background px-2"
            value={taille}
            onChange={(e) => setTaille(e.target.value)}
          >
            {pack.tailles.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <Input
            type="number"
            min="1"
            className="w-24"
            placeholder="Nombre"
            aria-label="Nombre de packs"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            disabled={saving || !(Number(nombre) > 0)}
            onClick={() => run(1)}
          >
            Assembler
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={saving || !(Number(nombre) > 0)}
            onClick={() => run(-1)}
          >
            Désassembler
          </Button>
          <span className="text-muted-foreground">
            Jusqu&apos;à {max} pack(s) à assembler en {taille}
          </span>
        </div>
      )}
    </section>
  );
}

export function StockPanel({
  packs,
  stock,
  canWrite,
}: {
  packs: Pack[];
  stock: Stock;
  canWrite: boolean;
}) {
  if (packs.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Crée d&apos;abord un pack dans l&apos;onglet « Packs ».
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {packs.map((pack) => (
        <PackStock key={pack.id} pack={pack} stock={stock} canWrite={canWrite} />
      ))}
    </div>
  );
}
