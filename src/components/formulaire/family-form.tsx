"use client";

import { useRef, useState, type FormEvent } from "react";
import { CheckCircle2Icon, PlusIcon, Trash2Icon } from "lucide-react";

import { soumettreDemande } from "@/app/formulaire/actions";
import {
  chequeDateOptions,
  MAX_CHEQUES,
  MAX_LICENCIES,
  type SimpleFamilyMode,
} from "@/lib/demandes/schema";
import { PAYMENT_MODE_LABELS } from "@/lib/joueurs/schemas";
import { formatDateFr } from "@/lib/date";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const eur = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

const SIMPLE_MODES: SimpleFamilyMode[] = [
  "espece",
  "cb",
  "ancv",
  "pass_aglo",
  "pass_sport",
];

const DEFAULT_AMOUNT: Partial<Record<SimpleFamilyMode, string>> = {
  pass_aglo: "60",
  pass_sport: "50",
};

const WITH_REFERENCE: SimpleFamilyMode[] = ["pass_aglo", "pass_sport"];

type Cheque = {
  key: number;
  montant: string;
  numero: string;
  banque: string;
  date: string;
};

type Licencie = {
  key: number;
  nom: string;
  prenom: string;
  annee: string;
  modes: Partial<
    Record<SimpleFamilyMode, { montant: string; reference: string }>
  >;
  cheques: Cheque[];
};

function newLicencie(key: number, nom = ""): Licencie {
  return { key, nom, prenom: "", annee: "", modes: {}, cheques: [] };
}

const toNumber = (value: string) => Number(value.replace(",", ".")) || 0;

function total(licencie: Licencie) {
  return [
    ...Object.values(licencie.modes).map((m) => m.montant),
    ...licencie.cheques.map((c) => c.montant),
  ].reduce((sum, value) => sum + toNumber(value), 0);
}

export function FamilyForm() {
  const [payeur, setPayeur] = useState({ nom: "", telephone: "" });
  // Numéros des blocs et des chèques : identiques au serveur et sur le
  // téléphone au premier affichage, puis incrémentés à chaque ajout.
  const lastKey = useRef(0);
  const nextKey = () => ++lastKey.current;
  const [licencies, setLicencies] = useState<Licencie[]>(() => [newLicencie(0)]);
  const [piege, setPiege] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  function update(key: number, patch: Partial<Licencie>) {
    setLicencies((prev) =>
      prev.map((l) => (l.key === key ? { ...l, ...patch } : l))
    );
  }

  function toggleMode(
    licencie: Licencie,
    mode: SimpleFamilyMode,
    on: boolean
  ) {
    const modes = { ...licencie.modes };
    if (on) modes[mode] = { montant: DEFAULT_AMOUNT[mode] ?? "", reference: "" };
    else delete modes[mode];
    update(licencie.key, { modes });
  }

  function updateCheque(
    licencie: Licencie,
    key: number,
    patch: Partial<Cheque>
  ) {
    update(licencie.key, {
      cheques: licencie.cheques.map((c) =>
        c.key === key ? { ...c, ...patch } : c
      ),
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const result = await soumettreDemande(
        {
          payeur,
          licencies: licencies.map((l) => ({
            nom: l.nom,
            prenom: l.prenom,
            annee: l.annee,
            paiements: Object.entries(l.modes).map(([mode, value]) => ({
              mode,
              montant: toNumber(value.montant),
              reference: value.reference || undefined,
            })),
            cheques: l.cheques.map((c) => ({
              montant: toNumber(c.montant),
              numero: c.numero || undefined,
              banque: c.banque || undefined,
              date: c.date,
            })),
          })),
        },
        piege
      );
      if (result.error) setError(result.error);
      else setSent(true);
    } catch {
      setError("L'envoi a échoué. Vérifiez votre connexion et réessayez.");
    }
    setSubmitting(false);
  }

  if (sent) {
    return (
      <div className="rounded-xl bg-card p-6 text-center shadow-sm ring-1 ring-foreground/10">
        <CheckCircle2Icon className="mx-auto size-10 text-primary" />
        <h2 className="mt-3 text-lg font-semibold">Demande envoyée</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Présentez-vous au bureau avec votre règlement. Le paiement sera
          enregistré après vérification.
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-4"
          onClick={() => window.location.reload()}
        >
          Nouvelle demande
        </Button>
      </div>
    );
  }

  const dates = chequeDateOptions();
  const grandTotal = licencies.reduce((sum, l) => sum + total(l), 0);

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <section className="space-y-3 rounded-xl bg-card p-4 shadow-sm ring-1 ring-foreground/10">
        <h2 className="font-semibold">La personne qui paie</h2>
        <div className="space-y-1.5">
          <Label htmlFor="payeur-nom">Nom et prénom</Label>
          <Input
            id="payeur-nom"
            required
            maxLength={80}
            autoComplete="name"
            value={payeur.nom}
            onChange={(e) => setPayeur({ ...payeur, nom: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="payeur-tel">Téléphone (facultatif)</Label>
          <Input
            id="payeur-tel"
            type="tel"
            maxLength={30}
            autoComplete="tel"
            value={payeur.telephone}
            onChange={(e) =>
              setPayeur({ ...payeur, telephone: e.target.value })
            }
          />
        </div>
      </section>

      {licencies.map((l, index) => (
        <section
          key={l.key}
          className="space-y-3 rounded-xl bg-card p-4 shadow-sm ring-1 ring-foreground/10"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Licencié {index + 1}</h2>
            {licencies.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Retirer le licencié ${index + 1}`}
                onClick={() =>
                  setLicencies((prev) => prev.filter((x) => x.key !== l.key))
                }
              >
                <Trash2Icon />
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor={`nom-${l.key}`}>Nom</Label>
              <Input
                id={`nom-${l.key}`}
                required
                maxLength={60}
                value={l.nom}
                onChange={(e) => update(l.key, { nom: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`prenom-${l.key}`}>Prénom</Label>
              <Input
                id={`prenom-${l.key}`}
                required
                maxLength={60}
                value={l.prenom}
                onChange={(e) => update(l.key, { prenom: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`annee-${l.key}`}>Année de naissance</Label>
            <Input
              id={`annee-${l.key}`}
              required
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              placeholder="2014"
              value={l.annee}
              onChange={(e) => update(l.key, { annee: e.target.value })}
            />
          </div>

          <p className="pt-1 text-sm font-medium">Moyens de paiement</p>
          {SIMPLE_MODES.map((mode) => {
            const value = l.modes[mode];
            const id = `${mode}-${l.key}`;
            return (
              <div key={mode} className="space-y-2">
                <label htmlFor={id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    id={id}
                    checked={value !== undefined}
                    onCheckedChange={(checked) =>
                      toggleMode(l, mode, checked === true)
                    }
                  />
                  {PAYMENT_MODE_LABELS[mode]}
                </label>
                {value && (
                  <div className="grid grid-cols-2 gap-3 pl-6">
                    <Input
                      required
                      inputMode="decimal"
                      placeholder="Montant (€)"
                      aria-label={`Montant ${PAYMENT_MODE_LABELS[mode]}`}
                      value={value.montant}
                      onChange={(e) =>
                        update(l.key, {
                          modes: {
                            ...l.modes,
                            [mode]: { ...value, montant: e.target.value },
                          },
                        })
                      }
                    />
                    {WITH_REFERENCE.includes(mode) && (
                      <Input
                        placeholder="Numéro"
                        maxLength={40}
                        aria-label={`Numéro ${PAYMENT_MODE_LABELS[mode]}`}
                        value={value.reference}
                        onChange={(e) =>
                          update(l.key, {
                            modes: {
                              ...l.modes,
                              [mode]: { ...value, reference: e.target.value },
                            },
                          })
                        }
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {l.cheques.map((c, i) => (
            <div key={c.key} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between text-sm font-medium">
                Chèque {i + 1}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Retirer le chèque ${i + 1}`}
                  onClick={() =>
                    update(l.key, {
                      cheques: l.cheques.filter((x) => x.key !== c.key),
                    })
                  }
                >
                  <Trash2Icon />
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  required
                  inputMode="decimal"
                  placeholder="Montant (€)"
                  aria-label={`Montant du chèque ${i + 1}`}
                  value={c.montant}
                  onChange={(e) =>
                    updateCheque(l, c.key, { montant: e.target.value })
                  }
                />
                <Input
                  inputMode="numeric"
                  placeholder="N° du chèque"
                  maxLength={30}
                  aria-label={`Numéro du chèque ${i + 1}`}
                  value={c.numero}
                  onChange={(e) =>
                    updateCheque(l, c.key, { numero: e.target.value })
                  }
                />
                <Input
                  placeholder="Banque"
                  maxLength={60}
                  aria-label={`Banque du chèque ${i + 1}`}
                  value={c.banque}
                  onChange={(e) =>
                    updateCheque(l, c.key, { banque: e.target.value })
                  }
                />
                <select
                  required
                  aria-label={`Date d'encaissement du chèque ${i + 1}`}
                  className="h-8 w-full rounded-lg border border-input bg-background px-2 text-base md:text-sm"
                  value={c.date}
                  onChange={(e) =>
                    updateCheque(l, c.key, { date: e.target.value })
                  }
                >
                  <option value="">Encaissé le…</option>
                  {dates.map((d) => (
                    <option key={d} value={d}>
                      {formatDateFr(d)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
          {l.cheques.length < MAX_CHEQUES && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                update(l.key, {
                  cheques: [
                    ...l.cheques,
                    {
                      key: nextKey(),
                      montant: "",
                      numero: "",
                      banque: "",
                      date: "",
                    },
                  ],
                })
              }
            >
              <PlusIcon />
              Ajouter un chèque
            </Button>
          )}

          <p className="text-right text-sm">
            Total : <strong>{eur.format(total(l))}</strong>
          </p>
        </section>
      ))}

      {licencies.length < MAX_LICENCIES && (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={() => {
            const key = nextKey();
            setLicencies((prev) => [...prev, newLicencie(key, prev[0]?.nom)]);
          }}
        >
          <PlusIcon />
          Ajouter un autre licencié
        </Button>
      )}

      {/* Champ piège, invisible pour les personnes. */}
      <input
        type="text"
        name="site_web"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="absolute -left-[9999px]"
        value={piege}
        onChange={(e) => setPiege(e.target.value)}
      />

      <p className="text-right">
        Total à régler : <strong>{eur.format(grandTotal)}</strong>
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? "Envoi..." : "Envoyer au bureau"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Ces informations servent uniquement à l&apos;enregistrement de votre
        paiement par le club.
      </p>
    </form>
  );
}
