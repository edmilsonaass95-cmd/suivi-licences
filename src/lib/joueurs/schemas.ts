import { z } from "zod";
import { NATURES, NIVEAUX } from "@/lib/joueurs/pricing";

export const remiseMotifs = ["aucune", "parente", "autre"] as const;
export type RemiseMotif = (typeof remiseMotifs)[number];

export const REMISE_MOTIF_LABELS: Record<RemiseMotif, string> = {
  aucune: "Aucune",
  parente: "Lien de parenté",
  autre: "Autre",
};

const remiseFields = {
  remise_motif: z.enum(remiseMotifs).default("aucune"),
  remise: z.coerce.number().nonnegative("Le montant doit être positif ou nul").default(0),
  remise_lien_joueur_id: z.string().optional(),
  remise_note: z.string().optional(),
};

function checkRemise(
  data: {
    remise_motif: RemiseMotif;
    remise: number;
    remise_lien_joueur_id?: string;
  },
  ctx: z.RefinementCtx
) {
  if (data.remise_motif === "autre" && data.remise <= 0) {
    ctx.addIssue({
      code: "custom",
      path: ["remise"],
      message: "Indique le montant de la remise",
    });
  }
  if (data.remise_motif === "parente" && !data.remise_lien_joueur_id) {
    ctx.addIssue({
      code: "custom",
      path: ["remise_lien_joueur_id"],
      message: "Sélectionne le joueur ou la joueuse concerné(e)",
    });
  }
}

const playerBaseSchema = z.object({
  nom: z.string().min(1, "Le nom est obligatoire"),
  prenom: z.string().min(1, "Le prénom est obligatoire"),
  date_naissance: z.string().min(1, "La date de naissance est obligatoire"),
  sexe: z.enum(["M", "F"]),
  email: z.string().email("E-mail invalide").optional().or(z.literal("")),
  telephone: z.string().optional(),
  ville: z.string().min(1, "La ville est obligatoire"),
  nature: z.enum(NATURES).default("renouvellement"),
  niveau: z.enum(NIVEAUX).default("standard"),
  ...remiseFields,
  notes: z.string().optional(),
});

export const playerSchema = playerBaseSchema.superRefine(checkRemise);

export type PlayerFormValues = z.output<typeof playerSchema>;
export type PlayerFormInput = z.input<typeof playerSchema>;

export const playerEditSchema = z
  .object({
    nom: playerBaseSchema.shape.nom,
    prenom: playerBaseSchema.shape.prenom,
    date_naissance: playerBaseSchema.shape.date_naissance,
    sexe: playerBaseSchema.shape.sexe,
    email: playerBaseSchema.shape.email,
    telephone: playerBaseSchema.shape.telephone,
    ville: playerBaseSchema.shape.ville,
    nature: playerBaseSchema.shape.nature,
    niveau: playerBaseSchema.shape.niveau,
    ...remiseFields,
  })
  .superRefine(checkRemise);

export type PlayerEditFormValues = z.output<typeof playerEditSchema>;
export type PlayerEditFormInput = z.input<typeof playerEditSchema>;

const montantPositif = z.coerce.number().positive("Le montant doit être positif");

export const chequeItemSchema = z.object({
  id: z.string().optional(),
  montant: montantPositif,
  date_encaissement: z.string().min(1, "Date obligatoire"),
  banque: z.string().optional(),
  numero_cheque: z.string().optional(),
});

export const echeanceItemSchema = z.object({
  id: z.string().optional(),
  montant: montantPositif,
  date_prelevement: z.string().min(1, "Date obligatoire"),
});

const simpleModeSchema = z.object({
  amount: montantPositif,
  note: z.string().optional(),
});

export const paymentSchema = z.discriminatedUnion("mode", [
  simpleModeSchema.extend({ mode: z.literal("espece") }),
  simpleModeSchema.extend({ mode: z.literal("virement") }),
  simpleModeSchema.extend({ mode: z.literal("labaz") }),
  simpleModeSchema.extend({ mode: z.literal("pass_aglo") }),
  simpleModeSchema.extend({ mode: z.literal("pass_sport") }),
  simpleModeSchema.extend({ mode: z.literal("cb") }),
  simpleModeSchema.extend({ mode: z.literal("ancv") }),
  simpleModeSchema.extend({ mode: z.literal("autre") }),
  simpleModeSchema.extend({ mode: z.literal("non_renseigne") }),
  z.object({
    mode: z.literal("cheque"),
    note: z.string().optional(),
    cheques: z.array(chequeItemSchema).min(1).max(4),
  }),
  z.object({
    mode: z.literal("prelevement"),
    note: z.string().optional(),
    // 4 échéances au plus à la saisie ; l'import des paiements en ligne peut
    // en porter davantage (échéances annulées et remplacées).
    echeances: z.array(echeanceItemSchema).min(1).max(12),
  }),
]);

export type PaymentFormValues = z.infer<typeof paymentSchema>;

/**
 * « defraiement » n'est pas un mode saisissable : ces paiements sont créés par
 * le bouton « Comptabiliser comme déduit ».
 */
export type PaymentMode = PaymentFormValues["mode"] | "defraiement";

export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  espece: "Espèces",
  virement: "Virement",
  cheque: "Chèque",
  prelevement: "Prélèvement en ligne",
  labaz: "Labaz",
  pass_aglo: "Pass Aglo",
  pass_sport: "Pass Sport",
  cb: "CB",
  ancv: "ANCV",
  defraiement: "Défraiement",
  autre: "Autre",
  non_renseigne: "Non renseigné",
};

export const DEFAULT_AMOUNT_BY_MODE: Partial<
  Record<PaymentFormValues["mode"], number>
> = {
  labaz: 100,
  pass_aglo: 60,
  pass_sport: 50,
};
