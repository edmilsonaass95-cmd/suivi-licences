"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CameraIcon, PlusIcon, Trash2Icon } from "lucide-react";

import { deletePack, savePack } from "@/app/(app)/equipement/actions";
import { createClient } from "@/lib/supabase/client";
import {
  TAILLES_POINTURE,
  TAILLES_VETEMENT,
  type Pack,
} from "@/lib/equipements/types";
import { ArticlePhoto } from "@/components/equipements/article-photo";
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

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

type ArticleDraft = {
  key: number;
  id?: string;
  nom: string;
  quantite: string;
  photoPath: string | null;
  photoUrl: string | null;
};

function PackForm({
  pack,
  onClose,
}: {
  pack: Pack | null;
  onClose: () => void;
}) {
  const lastKey = useRef(pack?.articles.length ?? 1);
  const [nom, setNom] = useState(pack?.nom ?? "");
  const [tailles, setTailles] = useState(
    (pack?.tailles ?? TAILLES_VETEMENT).join(", ")
  );
  const [articles, setArticles] = useState<ArticleDraft[]>(() =>
    pack
      ? pack.articles.map((a, i) => ({
          key: i,
          id: a.id,
          nom: a.nom,
          quantite: String(a.quantite),
          photoPath: a.photoPath,
          photoUrl: a.photoUrl,
        }))
      : [{ key: 0, nom: "", quantite: "1", photoPath: null, photoUrl: null }]
  );
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const router = useRouter();

  const update = (key: number, patch: Partial<ArticleDraft>) =>
    setArticles((prev) =>
      prev.map((a) => (a.key === key ? { ...a, ...patch } : a))
    );

  async function upload(key: number, file: File) {
    if (!file.type.startsWith("image/") || file.size > MAX_PHOTO_BYTES) {
      toast.error("Choisis une image de 5 Mo au plus");
      return;
    }
    setUploading(true);
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
    const path = `${crypto.randomUUID()}.${extension}`;
    const { error } = await createClient()
      .storage.from("equipements")
      .upload(path, file);
    setUploading(false);
    if (error) {
      toast.error("Photo non envoyée", { description: error.message });
      return;
    }
    update(key, { photoPath: path, photoUrl: URL.createObjectURL(file) });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    const result = await savePack(pack?.id ?? null, {
      nom,
      tailles: tailles
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      articles: articles.map((a) => ({
        id: a.id,
        nom: a.nom,
        quantite: a.quantite,
        photoPath: a.photoPath,
      })),
    });
    setSaving(false);
    if (result.error) {
      toast.error("Impossible d'enregistrer le pack", {
        description: result.error,
      });
      return;
    }
    toast.success("Pack enregistré");
    onClose();
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="pack-nom">Nom du pack</Label>
        <Input
          id="pack-nom"
          required
          placeholder="Pack entraînement"
          value={nom}
          onChange={(e) => setNom(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="pack-tailles">Tailles (séparées par des virgules)</Label>
          <div className="flex gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTailles(TAILLES_VETEMENT.join(", "))}
            >
              Vêtements
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTailles(TAILLES_POINTURE.join(", "))}
            >
              Pointures
            </Button>
          </div>
        </div>
        <Input
          id="pack-tailles"
          required
          value={tailles}
          onChange={(e) => setTailles(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Articles du pack</p>
        {articles.map((a) => (
          <div key={a.key} className="flex items-center gap-2">
            <label
              className="relative cursor-pointer"
              title="Ajouter ou changer la photo"
            >
              <ArticlePhoto url={a.photoUrl} alt={a.nom} className="size-14" />
              <CameraIcon className="absolute right-0.5 bottom-0.5 size-4 rounded bg-background/80 p-0.5" />
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label={`Photo de ${a.nom || "l'article"}`}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) upload(a.key, file);
                  e.target.value = "";
                }}
              />
            </label>
            <Input
              required
              className="flex-1"
              placeholder="Nom de l'article"
              aria-label="Nom de l'article"
              value={a.nom}
              onChange={(e) => update(a.key, { nom: e.target.value })}
            />
            <Input
              type="number"
              min="1"
              max="20"
              className="w-16"
              aria-label="Quantité par pack"
              title="Quantité par pack"
              value={a.quantite}
              onChange={(e) => update(a.key, { quantite: e.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Retirer l'article"
              disabled={articles.length === 1}
              onClick={() =>
                setArticles((prev) => prev.filter((x) => x.key !== a.key))
              }
            >
              <Trash2Icon />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            const key = ++lastKey.current;
            setArticles((prev) => [
              ...prev,
              { key, nom: "", quantite: "1", photoPath: null, photoUrl: null },
            ]);
          }}
        >
          <PlusIcon />
          Ajouter un article
        </Button>
      </div>

      <DialogFooter>
        <Button type="submit" disabled={saving || uploading}>
          {uploading
            ? "Envoi de la photo..."
            : saving
              ? "Enregistrement..."
              : "Enregistrer le pack"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function PacksPanel({
  packs,
  canWrite,
}: {
  packs: Pack[];
  canWrite: boolean;
}) {
  // null : fermé · "new" : nouveau pack · sinon le pack modifié.
  const [open, setOpen] = useState<"new" | Pack | null>(null);
  const router = useRouter();

  async function handleDelete(pack: Pack) {
    if (
      !window.confirm(
        `Supprimer « ${pack.nom} » avec son stock et ses commandes ?`
      )
    ) {
      return;
    }
    const result = await deletePack(pack.id);
    if (result.error) {
      toast.error("Suppression impossible", { description: result.error });
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-3">
      {canWrite && (
        <Button type="button" onClick={() => setOpen("new")}>
          <PlusIcon />
          Nouveau pack
        </Button>
      )}
      {packs.map((pack) => (
        <section
          key={pack.id}
          className="rounded-xl bg-card p-4 shadow-sm ring-1 ring-foreground/10"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold">{pack.nom}</h3>
              <p className="text-xs text-muted-foreground">
                Tailles : {pack.tailles.join(", ")}
              </p>
            </div>
            {canWrite && (
              <div className="flex gap-1">
                <Button type="button" variant="outline" size="sm" onClick={() => setOpen(pack)}>
                  Modifier
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => handleDelete(pack)}>
                  Supprimer
                </Button>
              </div>
            )}
          </div>
          <ul className="mt-3 flex flex-wrap gap-3">
            {pack.articles.map((a) => (
              <li key={a.id} className="w-20 text-center text-xs">
                <ArticlePhoto url={a.photoUrl} alt={a.nom} className="size-20" />
                <p className="mt-1">
                  {a.nom}
                  {a.quantite > 1 && ` × ${a.quantite}`}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <Dialog open={open !== null} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {open === "new" || !open ? "Nouveau pack" : "Modifier le pack"}
            </DialogTitle>
            <DialogDescription>
              Un pack correspond à une taille pour tous ses articles.
            </DialogDescription>
          </DialogHeader>
          {open !== null && (
            <PackForm
              key={open === "new" ? "new" : open.id}
              pack={open === "new" ? null : open}
              onClose={() => setOpen(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
