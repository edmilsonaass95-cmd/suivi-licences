"use client";

import { Combobox } from "@base-ui/react/combobox";
import { CheckIcon, ChevronDownIcon, XIcon } from "lucide-react";

import { normalizeForMatching } from "@/lib/joueurs/name-matching";

type Player = { id: string; nom: string; prenom: string };

// Au-delà, on invite à préciser la recherche plutôt que d'afficher tout le club.
const MAX_SHOWN = 50;

const label = (p: Player) => `${p.nom} ${p.prenom}`;

/** Chaque mot saisi doit figurer dans le nom ou le prénom, sans tenir compte des accents. */
function matches(player: Player, query: string) {
  const name = normalizeForMatching(label(player));
  return normalizeForMatching(query)
    .split(" ")
    .every((word) => name.includes(word));
}

/** Liste de joueurs dans laquelle on écrit pour la réduire. */
export function PlayerCombobox({
  id,
  players,
  value,
  onChange,
}: {
  id: string;
  players: Player[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <Combobox.Root
      items={players}
      value={players.find((p) => p.id === value) ?? null}
      onValueChange={(player: Player | null) => onChange(player?.id ?? "")}
      itemToStringLabel={label}
      isItemEqualToValue={(a: Player, b: Player) => a.id === b.id}
      filter={matches}
      limit={MAX_SHOWN}
      autoHighlight
    >
      <div className="relative">
        <Combobox.Input
          id={id}
          placeholder="Écrivez un nom ou un prénom"
          autoComplete="off"
          className="h-8 w-full min-w-0 rounded-lg border border-input bg-transparent py-1 pr-14 pl-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
        />
        <div className="absolute inset-y-0 right-1 flex items-center">
          {value && (
            <Combobox.Clear
              aria-label="Effacer"
              className="flex size-6 items-center justify-center rounded-md hover:bg-accent"
            >
              <XIcon className="size-4 text-muted-foreground" />
            </Combobox.Clear>
          )}
          <Combobox.Trigger
            aria-label="Afficher la liste"
            className="flex size-6 items-center justify-center rounded-md hover:bg-accent"
          >
            <ChevronDownIcon className="size-4 text-muted-foreground" />
          </Combobox.Trigger>
        </div>
      </div>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} className="isolate z-50">
          <Combobox.Popup className="max-h-[min(15rem,var(--available-height))] w-(--anchor-width) overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10">
            <Combobox.Empty className="px-2 py-1.5 text-sm text-muted-foreground empty:hidden">
              Aucun joueur trouvé
            </Combobox.Empty>
            <Combobox.List>
              {(player: Player) => (
                <Combobox.Item
                  key={player.id}
                  value={player}
                  className="flex cursor-default items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  {label(player)}
                  <Combobox.ItemIndicator>
                    <CheckIcon className="size-4" />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
