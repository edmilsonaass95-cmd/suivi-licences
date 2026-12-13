"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ChevronDownIcon,
  DownloadIcon,
  Trash2Icon,
  MailWarningIcon,
} from "lucide-react";
import {
  deletePlayers,
  sendRelances,
  updatePlayerNiveau,
} from "@/app/(app)/joueurs/actions";
import { PAYMENT_MODE_LABELS } from "@/lib/joueurs/schemas";
import {
  NATURE_LABELS,
  NATURES,
  NIVEAU_LABELS,
  NIVEAUX,
  type Nature,
  type Niveau,
} from "@/lib/joueurs/pricing";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { exportToExcel, todayStamp } from "@/lib/export-xlsx";
import { chunk } from "@/lib/chunk";
import { PLAYER_STATUT_LABEL } from "@/lib/joueurs/statut-labels";

const DELETE_BATCH_SIZE = 150;

// Les filtres sont gardés le temps de la session : en revenant d'une fiche
// joueur, la liste retrouve les filtres qui étaient posés.
const FILTERS_STORAGE_KEY = "joueurs-filtres";

type Filters = {
  search: string;
  /** Catégories retenues ; vide = toutes. */
  categorie: string[];
  genre: string;
  statut: string;
  niveau: string;
  nature: string;
  paiement: string;
};

const DEFAULT_FILTERS: Filters = {
  search: "",
  categorie: [],
  genre: "tous",
  statut: "tous",
  niveau: "tous",
  nature: "toutes",
  paiement: "tous",
};

const filterListeners = new Set<() => void>();
// Copie en mémoire, au cas où sessionStorage serait indisponible.
let filtersRaw = "";

function subscribeFilters(listener: () => void) {
  filterListeners.add(listener);
  return () => {
    filterListeners.delete(listener);
  };
}

function getFiltersSnapshot() {
  try {
    return sessionStorage.getItem(FILTERS_STORAGE_KEY) ?? filtersRaw;
  } catch {
    return filtersRaw;
  }
}

function getFiltersServerSnapshot() {
  return "";
}

function writeFilters(filters: Filters) {
  filtersRaw = JSON.stringify(filters);
  try {
    sessionStorage.setItem(FILTERS_STORAGE_KEY, filtersRaw);
  } catch {
    // stockage indisponible : les filtres restent juste en mémoire
  }
  filterListeners.forEach((listener) => listener());
}

function usePersistedFilters() {
  const raw = useSyncExternalStore(
    subscribeFilters,
    getFiltersSnapshot,
    getFiltersServerSnapshot
  );
  const filters = useMemo<Filters>(() => {
    try {
      const parsed = { ...DEFAULT_FILTERS, ...(raw ? JSON.parse(raw) : {}) };
      // Ancien format : une seule catégorie sous forme de texte.
      if (!Array.isArray(parsed.categorie)) {
        parsed.categorie =
          typeof parsed.categorie === "string" && parsed.categorie !== "toutes"
            ? [parsed.categorie]
            : [];
      }
      return parsed as Filters;
    } catch {
      return DEFAULT_FILTERS;
    }
  }, [raw]);
  const setFilter = (key: keyof Filters, value: string | string[]) =>
    writeFilters({ ...filters, [key]: value });
  return { filters, setFilter };
}

function statutLabel(paid: number, expected: number) {
  if (expected > 0 && paid >= expected) return "Payé";
  if (paid > 0) return "Partiel";
  return "Dû";
}

export type PlayerRow = {
  id: string;
  nom: string;
  prenom: string;
  sexe: "M" | "F";
  categorie: string;
  niveau: Niveau;
  nature: Nature;
  licencePrice: number;
  paid: number;
  solde: number;
  previousSolde?: number;
  /** Coach qui a encore un montant à prendre en charge (défraiement). */
  defraiement: string | null;
  /** Modes de paiement enregistrés pour la saison. */
  modes: string[];
};

const eur = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

function StatusBadge({ paid, expected }: { paid: number; expected: number }) {
  const label = statutLabel(paid, expected);
  if (label === "Payé") return <Badge>Payé</Badge>;
  if (label === "Partiel") {
    return (
      <Badge className="border-transparent bg-amber-500 text-white">
        Partiel
      </Badge>
    );
  }
  return <Badge variant="destructive">Dû</Badge>;
}

export function PlayersTable({
  rows,
  isAdmin,
  canWrite,
  soldeLabel = "Solde",
  previousSoldeLabel,
}: {
  rows: PlayerRow[];
  isAdmin: boolean;
  canWrite: boolean;
  soldeLabel?: string;
  previousSoldeLabel?: string;
}) {
  const router = useRouter();
  const { filters, setFilter } = usePersistedFilters();
  const { search, categorie, genre, statut, niveau, nature, paiement } = filters;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState<string | null>(null);
  const [relancing, setRelancing] = useState(false);
  const [savingNiveauId, setSavingNiveauId] = useState<string | null>(null);

  const categories = useMemo(
    () => Array.from(new Set(rows.map((r) => r.categorie))).sort(),
    [rows]
  );

  const filtered = rows.filter((r) => {
    const matchesSearch = `${r.nom} ${r.prenom}`
      .toLowerCase()
      .includes(search.toLowerCase());
    const matchesCategorie =
      categorie.length === 0 || categorie.includes(r.categorie);
    const matchesGenre = genre === "tous" || r.sexe === genre;
    const matchesNiveau = niveau === "tous" || r.niveau === niveau;
    const matchesNature = nature === "toutes" || r.nature === nature;
    const matchesPaiement =
      paiement === "tous" ||
      (paiement === "aucun"
        ? r.modes.length === 0
        : paiement === "defraiement_attente"
          ? r.defraiement !== null
          : r.modes.includes(paiement));
    const isSolde = r.licencePrice > 0 && r.paid >= r.licencePrice;
    const matchesStatut =
      statut === "tous" ||
      (statut === "paye" && isSolde) ||
      (statut === "partiel" && r.paid > 0 && !isSolde) ||
      (statut === "impaye" && r.paid === 0) ||
      (statut === "reste_a_payer" && !isSolde);
    return (
      matchesSearch &&
      matchesCategorie &&
      matchesGenre &&
      matchesNiveau &&
      matchesNature &&
      matchesPaiement &&
      matchesStatut
    );
  });

  function handleExport() {
    const exportRows = filtered.map((r) => ({
      Nom: r.nom,
      Prénom: r.prenom,
      Genre: r.sexe,
      Catégorie: r.categorie,
      "Prix licence (€)": r.licencePrice,
      "Payé (€)": r.paid,
      [`${soldeLabel} (€)`]: r.solde,
      ...(previousSoldeLabel
        ? { [`${previousSoldeLabel} (€)`]: r.previousSolde ?? 0 }
        : {}),
      Statut: statutLabel(r.paid, r.licencePrice),
      Défraiement: r.defraiement ?? "",
    }));
    exportToExcel(`joueurs-${todayStamp()}.xlsx`, "Joueurs", exportRows);
  }

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((r) => selected.has(r.id));

  function toggleRow(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleAll(checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const r of filtered) {
        if (checked) next.add(r.id);
        else next.delete(r.id);
      }
      return next;
    });
  }

  async function handleDelete() {
    setDeleting(true);
    const ids = Array.from(selected);
    let done = 0;
    let processed = 0;
    let failure: string | null = null;

    // Par petits paquets : supprimer un millier de joueurs (avec leurs
    // paiements en cascade) en une seule requête dépasse la durée maximale.
    for (const batch of chunk(ids, DELETE_BATCH_SIZE)) {
      setDeleteProgress(`${done} / ${ids.length}`);
      toast.loading(`Suppression en cours... ${done} / ${ids.length}`, {
        id: "delete-progress",
      });
      let result;
      try {
        result = await deletePlayers(batch);
      } catch {
        failure = "Connexion interrompue.";
        break;
      }
      done += result.deleted ?? 0;
      if (result.error) {
        failure = result.error;
        break;
      }
      processed += batch.length;
    }

    setDeleting(false);
    setDeleteProgress(null);

    toast.dismiss("delete-progress");
    if (failure) {
      toast.error("Suppression interrompue", {
        description: `${done} joueur(s) supprimé(s) sur ${ids.length}. ${failure}`,
      });
      setSelected(new Set(ids.slice(processed)));
    } else if (done < ids.length) {
      toast.error("Certains joueurs n'ont pas été supprimés", {
        description: `${done} joueur(s) supprimé(s) sur ${ids.length}. Les autres sont refusés par la base de données (droits insuffisants ?).`,
      });
      setSelected(new Set());
    } else {
      toast.success(done > 1 ? `${done} joueurs supprimés` : "Joueur supprimé");
      setSelected(new Set());
    }
    router.refresh();
  }

  async function handleRelance() {
    setRelancing(true);
    const result = await sendRelances(Array.from(selected));
    setRelancing(false);

    if ("error" in result) {
      toast.error("Impossible d'envoyer les relances", {
        description: result.error,
      });
      return;
    }

    const { sent, failed } = result;
    if (sent > 0) {
      toast.success(
        sent > 1 ? `${sent} relances envoyées` : "Relance envoyée"
      );
    }
    if (failed.length > 0) {
      toast.error(
        `${failed.length} relance(s) non envoyée(s)`,
        {
          description: failed
            .map((f) => `${f.nom} ${f.prenom} : ${f.reason}`)
            .join(", "),
        }
      );
    }
    setSelected(new Set());
    router.refresh();
  }

  async function handleNiveauChange(playerId: string, next: Niveau) {
    setSavingNiveauId(playerId);
    const result = await updatePlayerNiveau(playerId, next);
    setSavingNiveauId(null);

    if (result.error) {
      toast.error("Impossible de modifier le niveau", {
        description: result.error,
      });
      return;
    }
    toast.success("Niveau mis à jour");
    router.refresh();
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          placeholder="Rechercher un joueur..."
          value={search}
          onChange={(e) => setFilter("search", e.target.value)}
          className="max-w-xs"
        />
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-8 w-fit items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50">
            {categorie.length === 0
              ? "Toutes catégories"
              : categorie.length === 1
                ? categorie[0]
                : `${categorie.length} catégories`}
            <ChevronDownIcon className="size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-80 min-w-48">
            <DropdownMenuCheckboxItem
              checked={categorie.length === 0}
              onCheckedChange={() => setFilter("categorie", [])}
            >
              Toutes catégories
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            {categories.map((c) => (
              <DropdownMenuCheckboxItem
                key={c}
                checked={categorie.includes(c)}
                onCheckedChange={(checked) =>
                  setFilter(
                    "categorie",
                    checked
                      ? [...categorie, c]
                      : categorie.filter((x) => x !== c)
                  )
                }
              >
                {c}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Select value={genre} onValueChange={(v) => setFilter("genre", v ?? "tous")}>
          <SelectTrigger>
            <SelectValue>
              {(v: string) =>
                v === "tous" ? "Tous genres" : v === "M" ? "Masculin" : "Féminin"
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="tous">Tous genres</SelectItem>
            <SelectItem value="M">Masculin</SelectItem>
            <SelectItem value="F">Féminin</SelectItem>
          </SelectContent>
        </Select>
        <Select value={niveau} onValueChange={(v) => setFilter("niveau", v ?? "tous")}>
          <SelectTrigger>
            <SelectValue>
              {(v: string) =>
                v === "tous" ? "Tous niveaux" : NIVEAU_LABELS[v as Niveau]
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="tous">Tous niveaux</SelectItem>
            {NIVEAUX.map((n) => (
              <SelectItem key={n} value={n}>
                {NIVEAU_LABELS[n]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={nature} onValueChange={(v) => setFilter("nature", v ?? "toutes")}>
          <SelectTrigger>
            <SelectValue>
              {(v: string) =>
                v === "toutes" ? "Toutes natures" : NATURE_LABELS[v as Nature]
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="toutes">Toutes natures</SelectItem>
            {NATURES.map((n) => (
              <SelectItem key={n} value={n}>
                {NATURE_LABELS[n]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={paiement} onValueChange={(v) => setFilter("paiement", v ?? "tous")}>
          <SelectTrigger>
            <SelectValue>
              {(v: string) =>
                v === "tous"
                  ? "Tous types de paiement"
                  : v === "aucun"
                    ? "Aucun paiement"
                    : v === "defraiement_attente"
                      ? "Défraiement à déduire"
                    : PAYMENT_MODE_LABELS[v as keyof typeof PAYMENT_MODE_LABELS]
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="tous">Tous types de paiement</SelectItem>
            <SelectItem value="aucun">Aucun paiement</SelectItem>
            <SelectItem value="defraiement_attente">
              Défraiement à déduire
            </SelectItem>
            {Object.entries(PAYMENT_MODE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statut} onValueChange={(v) => setFilter("statut", v ?? "tous")}>
          <SelectTrigger>
            <SelectValue>
              {(v: string) => PLAYER_STATUT_LABEL[v] ?? PLAYER_STATUT_LABEL.tous}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Object.entries(PLAYER_STATUT_LABEL).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          className="ml-auto"
          onClick={handleExport}
        >
          <DownloadIcon />
          Exporter ({filtered.length})
        </Button>
        {canWrite && selected.size > 0 && (
          <AlertDialog>
            <AlertDialogTrigger
              render={<Button type="button" variant="outline" disabled={relancing} />}
            >
              <MailWarningIcon />
              {relancing ? "Envoi..." : `Relancer (${selected.size})`}
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Envoyer une relance {selected.size > 1
                    ? `à ces ${selected.size} joueurs`
                    : "à ce joueur"}{" "}
                  ?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Un e-mail rappelant leur solde à régler sera envoyé à
                  l&apos;adresse enregistrée de chaque joueur sélectionné.
                  Les joueurs déjà soldés, sans e-mail, en défraiement ou qui
                  ont encore une échéance de prélèvement planifiée seront
                  ignorés.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annuler</AlertDialogCancel>
                <AlertDialogAction disabled={relancing} onClick={handleRelance}>
                  {relancing ? "Envoi..." : "Envoyer"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
        {isAdmin && selected.size > 0 && (
          <AlertDialog>
            <AlertDialogTrigger
              render={<Button type="button" variant="destructive" />}
            >
              <Trash2Icon />
              Supprimer ({selected.size})
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Supprimer {selected.size > 1
                    ? `ces ${selected.size} joueurs`
                    : "ce joueur"}{" "}
                  ?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Cette action est définitive : les joueurs, leurs paiements,
                  chèques, prélèvements et pièces jointes seront supprimés
                  sans possibilité de retour.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annuler</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  disabled={deleting}
                  onClick={handleDelete}
                >
                  {deleting ? `Suppression... ${deleteProgress ?? ""}` : "Supprimer"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {canWrite && (
                <TableHead className="w-10">
                  <Checkbox
                    checked={allFilteredSelected}
                    onCheckedChange={(checked) =>
                      toggleAll(checked === true)
                    }
                    aria-label="Tout sélectionner"
                  />
                </TableHead>
              )}
              <TableHead>Nom</TableHead>
              <TableHead>Catégorie</TableHead>
              <TableHead>Niveau</TableHead>
              <TableHead className="text-right">Prix licence</TableHead>
              <TableHead className="text-right">Payé</TableHead>
              <TableHead className="text-right">{soldeLabel}</TableHead>
              {previousSoldeLabel && (
                <TableHead className="text-right">
                  {previousSoldeLabel}
                </TableHead>
              )}
              <TableHead>Statut</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={
                    (canWrite ? 8 : 7) + (previousSoldeLabel ? 1 : 0)
                  }
                  className="text-center text-muted-foreground"
                >
                  Aucun joueur trouvé.
                </TableCell>
              </TableRow>
            )}
            {filtered.map((r) => (
              <TableRow key={r.id} className="cursor-pointer">
                {canWrite && (
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selected.has(r.id)}
                      onCheckedChange={(checked) =>
                        toggleRow(r.id, checked === true)
                      }
                      aria-label={`Sélectionner ${r.nom} ${r.prenom}`}
                    />
                  </TableCell>
                )}
                <TableCell>
                  <Link
                    href={`/joueurs/${r.id}`}
                    className="block hover:underline"
                  >
                    {r.nom} {r.prenom}
                  </Link>
                </TableCell>
                <TableCell>{r.categorie}</TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  {canWrite ? (
                    <Select
                      value={r.niveau}
                      onValueChange={(v) =>
                        v && handleNiveauChange(r.id, v as Niveau)
                      }
                    >
                      <SelectTrigger
                        size="sm"
                        disabled={savingNiveauId === r.id}
                      >
                        <SelectValue>
                          {(v: string) => NIVEAU_LABELS[v as Niveau]}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {NIVEAUX.map((n) => (
                          <SelectItem key={n} value={n}>
                            {NIVEAU_LABELS[n]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    NIVEAU_LABELS[r.niveau]
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {eur.format(r.licencePrice)}
                </TableCell>
                <TableCell className="text-right">
                  {eur.format(r.paid)}
                </TableCell>
                <TableCell className="text-right">
                  {eur.format(r.solde)}
                </TableCell>
                {previousSoldeLabel && (
                  <TableCell className="text-right">
                    {eur.format(r.previousSolde ?? 0)}
                  </TableCell>
                )}
                <TableCell>
                  <StatusBadge paid={r.paid} expected={r.licencePrice} />
                  {r.defraiement && (
                    <Badge
                      variant="outline"
                      className="ml-1"
                      title={`Pris en charge par ${r.defraiement}`}
                    >
                      Défraiement
                    </Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
