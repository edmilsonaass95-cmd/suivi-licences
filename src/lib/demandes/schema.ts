import { z } from "zod";
import { NATURES } from "@/lib/joueurs/pricing";

/** Moyens de paiement proposés aux familles (ceux de la fiche papier). */
export const FAMILY_MODES = [
  "espece",
  "cb",
  "cheque",
  "pass_aglo",
  "pass_sport",
  "ancv",
] as const;
export type FamilyMode = (typeof FAMILY_MODES)[number];
export type SimpleFamilyMode = Exclude<FamilyMode, "cheque">;

export const MAX_LICENCIES = 4;
export const MAX_CHEQUES = 4;

const montant = z.coerce
  .number()
  .positive("Indiquez un montant")
  .max(5000, "Montant trop élevé");

const chequeSchema = z.object({
  montant,
  numero: z.string().trim().max(30).optional(),
  banque: z.string().trim().max(60).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choisissez une date d'encaissement"),
});

const paiementSchema = z.object({
  mode: z.enum(["espece", "cb", "pass_aglo", "pass_sport", "ancv"]),
  montant,
  reference: z.string().trim().max(40).optional(),
});

const licencieSchema = z
  .object({
    nom: z.string().trim().min(1, "Nom obligatoire").max(60),
    prenom: z.string().trim().min(1, "Prénom obligatoire").max(60),
    annee: z.coerce
      .number()
      .int()
      .min(1930, "Année de naissance invalide")
      .max(2030, "Année de naissance invalide"),
    // Facultatifs à la relecture : les premières demandes ne les avaient pas.
    sexe: z.enum(["M", "F"]).optional(),
    ville: z.string().trim().max(60).optional(),
    nature: z.enum(NATURES).optional(),
    paiements: z.array(paiementSchema).max(6),
    cheques: z.array(chequeSchema).max(MAX_CHEQUES),
  })
  .refine((l) => l.paiements.length + l.cheques.length > 0, {
    message: "Ajoutez au moins un moyen de paiement pour chaque licencié",
  });

export const demandeSchema = z.object({
  payeur: z.object({
    nom: z.string().trim().min(1, "Indiquez votre nom").max(80),
    telephone: z.string().trim().max(30).optional(),
  }),
  licencies: z.array(licencieSchema).min(1).max(MAX_LICENCIES),
});

/** Ce que le formulaire des familles exige en plus à l'envoi. */
export const soumissionSchema = demandeSchema.superRefine((demande, ctx) => {
  if (demande.licencies.some((l) => !l.sexe || !l.ville || !l.nature)) {
    ctx.addIssue({
      code: "custom",
      message:
        "Indiquez le sexe, la ville et la nature de la demande de chaque licencié",
    });
  }
});

export type Demande = z.output<typeof demandeSchema>;
export type DemandeInput = z.input<typeof demandeSchema>;

export function demandeTotal(licencie: Demande["licencies"][number]): number {
  return [...licencie.paiements, ...licencie.cheques].reduce(
    (sum, p) => sum + p.montant,
    0
  );
}

/** Dates d'encaissement proposées : les 5, 15 et 30 des 10 prochains mois. */
export function chequeDateOptions(today: Date = new Date()): string[] {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const options: string[] = [];
  for (let i = 0; i < 10; i++) {
    const year = start.getFullYear();
    const month = start.getMonth() + i;
    const lastDay = new Date(year, month + 1, 0).getDate();
    for (const day of [5, 15, 30]) {
      const date = new Date(year, month, Math.min(day, lastDay));
      if (date < start) continue;
      const mm = String(date.getMonth() + 1).padStart(2, "0");
      const dd = String(date.getDate()).padStart(2, "0");
      options.push(`${date.getFullYear()}-${mm}-${dd}`);
    }
  }
  return options;
}
