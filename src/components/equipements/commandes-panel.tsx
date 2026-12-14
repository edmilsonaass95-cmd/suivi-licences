"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PlusIcon } from "lucide-react";

import {
  createCommande,
  deleteCommande,
  recevoirCommande,
} from "@/app/(app)/equipement/actions";
import type { Commande, Pack } from "@/lib/equipements/types";
import { formatDateFr } from "@/lib/date";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const cell = (articleId: string, taille: string) => `${articleId}|${taille}`;

/** Grille articles × tailles, pour saisir une commande ou une réception. */
function QuantityGrid({
  packs,
  values,
  onChange,
}: {
  packs: Pack[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <div className="space-y-4">
      {packs.map((pack) => (
        <div key={pack.id} className="overflow-x-auto">
          <p className="mb-1 text-sm font-medium">{pack.nom}</p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground">
                <th className="py-1 pr-2 text-left font-normal">Article</th>
                {pack.tailles.map((t) => (
                  <th key={t} className="px-1 font-normal">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pack.articles.map((a) => (
                <tr key={a.id}>
                  <td className="py-1 pr-2">{a.nom}</td>
                  {pack.tailles.map((t) => (
                    <td key={t} className="px-0.5">
                      <Input
                        type="number"
                        min="0"
                        className="min-w-14 px-1 text-right"
                        aria-label={`${a.nom} ${t}`}
                        value={values[cell(a.id, t)] ?? ""}
                        onChange={(e) => onChange(cell(a.id, t), e.target.value)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

const toLignes = (values: Record<string, string>) =>
  Object.entries(values).map(([key, value]) => {
    const [article_id, taille] = key.split("|");
    return { article_id, taille, quantite: Number(value) || 0 };
  });

export function CommandesPanel({
  commandes,
  packs,
  canWrite,
}: {
  commandes: Commande[];
  packs: Pack[];
  canWrite: boolean;
}) {
  // null : fermé · "new" : nouvelle commande · sinon la commande à réceptionner.
  const [open, setOpen] = useState<"new" | Commande | null>(null);
  const [nom, setNom] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  function openNew() {
    setNom(`Commande du ${formatDateFr(new Date())}`);
    setValues({});
    setOpen("new");
  }

  function openReception(commande: Commande) {
    setValues(
      Object.fromEntries(
        commande.lignes.map((l) => [
          cell(l.articleId, l.taille),
          String(l.quantite),
        ])
      )
    );
    setOpen(commande);
  }

  async function handleSave() {
    if (!open) return;
    setSaving(true);
    const result =
      open === "new"
        ? await createCommande(nom, toLignes(values))
        : await recevoirCommande(open.id, toLignes(values));
    setSaving(false);
    if (result.error) {
      toast.error("Enregistrement impossible", { description: result.error });
      return;
    }
    toast.success(open === "new" ? "Commande enregistrée" : "Stock mis à jour");
    setOpen(null);
    router.refresh();
  }

  async function handleDelete(id: string) {
    if (!window.confirm("Supprimer cette commande en attente ?")) return;
    const result = await deleteCommande(id);
    if (result.error) {
      toast.error("Suppression impossible", { description: result.error });
      return;
    }
    router.refresh();
  }

  const total = (c: Commande) =>
    c.lignes.reduce(
      (sum, l) =>
        sum + (c.statut === "recue" ? (l.quantiteRecue ?? 0) : l.quantite),
      0
    );

  return (
    <div className="space-y-3">
      {canWrite && (
        <Button type="button" onClick={openNew} disabled={packs.length === 0}>
          <PlusIcon />
          Nouvelle commande
        </Button>
      )}
      {commandes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune commande.</p>
      ) : (
        <ul className="divide-y rounded-xl bg-card text-sm shadow-sm ring-1 ring-foreground/10">
          {commandes.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            >
              <div>
                <p className="font-medium">{c.nom}</p>
                <p className="text-xs text-muted-foreground">
                  {total(c)} article(s) ·{" "}
                  {c.recueAt
                    ? `reçue le ${formatDateFr(c.recueAt)}`
                    : `passée le ${formatDateFr(c.createdAt)}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={c.statut === "recue" ? "secondary" : "outline"}>
                  {c.statut === "recue" ? "Reçue" : "En attente"}
                </Badge>
                {canWrite && c.statut === "en_attente" && (
                  <>
                    <Button type="button" size="sm" onClick={() => openReception(c)}>
                      Réceptionner
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDelete(c.id)}
                    >
                      Supprimer
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open !== null} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {open === "new" || !open
                ? "Nouvelle commande"
                : `Réception — ${open.nom}`}
            </DialogTitle>
            <DialogDescription>
              {open === "new"
                ? "Indique les quantités commandées. Elles n'entrent dans le stock qu'à la réception."
                : "Corrige les quantités réellement reçues, puis valide."}
            </DialogDescription>
          </DialogHeader>
          {open === "new" && (
            <Input
              aria-label="Nom de la commande"
              value={nom}
              onChange={(e) => setNom(e.target.value)}
            />
          )}
          <QuantityGrid
            packs={packs}
            values={values}
            onChange={(key, value) =>
              setValues((prev) => ({ ...prev, [key]: value }))
            }
          />
          <DialogFooter>
            <Button type="button" disabled={saving} onClick={handleSave}>
              {saving
                ? "Enregistrement..."
                : open === "new"
                  ? "Enregistrer la commande"
                  : "Valider la réception"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
