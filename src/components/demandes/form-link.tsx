"use client";

import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { CopyIcon, ExternalLinkIcon, QrCodeIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

const subscribe = () => () => {};

/** Adresse du formulaire à transmettre aux familles. */
export function FormLink() {
  const url = useSyncExternalStore(
    subscribe,
    () => `${window.location.origin}/formulaire`,
    () => "/formulaire"
  );

  async function copy() {
    await navigator.clipboard.writeText(url);
    toast.success("Lien copié");
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Formulaire des familles :</span>
      <code className="rounded bg-muted px-2 py-1">{url}</code>
      <Button type="button" variant="outline" size="sm" onClick={copy}>
        <CopyIcon />
        Copier
      </Button>
      <a
        href="/formulaire"
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
      >
        <ExternalLinkIcon className="size-4" />
        Ouvrir
      </a>
      <a
        href="/affiche"
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
      >
        <QrCodeIcon className="size-4" />
        Affiche avec QR code
      </a>
    </div>
  );
}
