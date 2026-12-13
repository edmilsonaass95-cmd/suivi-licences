import {
  CHEQUE_STATUT_LABEL,
  PRELEVEMENT_STATUT_LABEL,
} from "@/lib/joueurs/statut-labels";
import { PAYMENT_MODE_LABELS } from "@/lib/joueurs/schemas";
import { formatDateFr } from "@/lib/date";

/** Ligne de la table payment_events (remplie par la base). */
export type PaymentEvent = {
  id: number;
  entity: "payment" | "cheque" | "prelevement" | "defraiement";
  action: "insert" | "update" | "delete";
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  automatic: boolean;
  changed_by_name: string | null;
  changed_at: string;
};

const eur = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

const dateTime = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

type Row = Record<string, unknown>;

const montant = (value: unknown) => eur.format(Number(value ?? 0));
const date = (value: unknown) => (value ? formatDateFr(String(value)) : "—");
const text = (value: unknown) => String(value ?? "") || "—";
const mode = (value: unknown) =>
  PAYMENT_MODE_LABELS[value as keyof typeof PAYMENT_MODE_LABELS] ?? text(value);

type Field = [key: string, label: string, format: (value: unknown) => string];

const FIELDS: Record<PaymentEvent["entity"], Field[]> = {
  payment: [
    ["mode", "mode", mode],
    ["amount", "montant", montant],
    ["note", "note", text],
  ],
  cheque: [
    [
      "statut",
      "statut",
      (v) => CHEQUE_STATUT_LABEL[v as keyof typeof CHEQUE_STATUT_LABEL] ?? text(v),
    ],
    ["montant", "montant", montant],
    ["date_encaissement", "date d'encaissement", date],
    ["numero_cheque", "n° de chèque", text],
    ["banque", "banque", text],
  ],
  defraiement: [["coach", "coach", text]],
  prelevement: [
    [
      "statut",
      "statut",
      (v) =>
        PRELEVEMENT_STATUT_LABEL[v as keyof typeof PRELEVEMENT_STATUT_LABEL] ??
        text(v),
    ],
    ["montant", "montant", montant],
    ["date_prelevement", "date", date],
  ],
};

function subject(entity: PaymentEvent["entity"], row: Row): string {
  if (entity === "defraiement") return `Défraiement (${text(row.coach)})`;
  if (entity === "payment") return `Paiement ${mode(row.mode)}`;
  if (entity === "cheque") {
    const numero = row.numero_cheque ? `n° ${row.numero_cheque}` : `${row.numero_ordre}`;
    return `Chèque ${numero} de ${montant(row.montant)}`;
  }
  return `Échéance du ${date(row.date_prelevement)} (${montant(row.montant)})`;
}

/**
 * Phrase décrivant un événement, ou null s'il ne change rien de visible
 * (renumérotation interne, par exemple).
 */
export function describePaymentEvent(event: PaymentEvent): string | null {
  const before = event.old_data ?? {};
  const after = event.new_data ?? {};

  if (event.entity === "defraiement" && event.action !== "update") {
    return event.action === "insert"
      ? `Défraiement : pris en charge par ${text(after.coach)}`
      : `Défraiement de ${text(before.coach)} retiré`;
  }

  if (event.action === "insert") {
    if (event.entity === "payment") {
      // Un prélèvement naît à 0 € puis reçoit ses échéances.
      const amount = Number(after.amount) > 0 ? ` de ${montant(after.amount)}` : "";
      return `${subject("payment", after)}${amount} ajouté`;
    }
    return `${subject(event.entity, after)} ajouté${event.entity === "cheque" ? "" : "e"}`;
  }

  if (event.action === "delete") {
    if (event.entity === "payment") {
      return `${subject("payment", before)} de ${montant(before.amount)} supprimé`;
    }
    return `${subject(event.entity, before)} supprimé${event.entity === "cheque" ? "" : "e"}`;
  }

  const changes = FIELDS[event.entity]
    .filter(([key]) => String(before[key] ?? "") !== String(after[key] ?? ""))
    .map(
      ([key, label, format]) =>
        `${label} : ${format(before[key])} → ${format(after[key])}`
    );
  if (changes.length === 0) return null;
  return `${subject(event.entity, after)} — ${changes.join(" ; ")}`;
}

export function eventAuthor(event: PaymentEvent): string {
  if (event.automatic) return "Automatique (date dépassée)";
  return event.changed_by_name ?? "Système";
}

export function eventDate(event: PaymentEvent): string {
  return dateTime.format(new Date(event.changed_at));
}
