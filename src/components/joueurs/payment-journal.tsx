import {
  describePaymentEvent,
  eventAuthor,
  eventDate,
  type PaymentEvent,
} from "@/lib/joueurs/payment-events";

/** Journal des changements de paiements d'un joueur : quoi, qui, quand. */
export function PaymentJournal({ events }: { events: PaymentEvent[] }) {
  const lines = events.flatMap((event) => {
    const description = describePaymentEvent(event);
    return description ? [{ event, description }] : [];
  });
  if (lines.length === 0) return null;

  return (
    <div className="mt-6">
      <h2 className="mb-3 text-lg font-semibold">
        Historique des modifications
      </h2>
      <ul className="max-h-96 divide-y overflow-y-auto rounded-xl bg-card text-sm shadow-sm ring-1 ring-foreground/10">
        {lines.map(({ event, description }) => (
          <li key={event.id} className="px-4 py-2">
            <p>{description}</p>
            <p className="text-xs text-muted-foreground">
              {eventDate(event)} — {eventAuthor(event)}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
