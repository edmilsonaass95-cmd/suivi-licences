import { FRAIS_PAIEMENT_EN_LIGNE } from "@/lib/joueurs/pricing";

export type EtatPaiement = "regle" | "programme" | "partiel" | "aucun";

export const ETAT_PAIEMENT_LABEL: Record<EtatPaiement, string> = {
  regle: "Réglé",
  programme: "Programmé, couvre tout",
  partiel: "Partiel",
  aucun: "Aucun paiement",
};

export const ETAT_PAIEMENT_CLASS: Record<EtatPaiement, string> = {
  regle: "border-transparent bg-emerald-600 text-white",
  programme: "border-transparent bg-sky-600 text-white",
  partiel: "border-transparent bg-amber-500 text-white",
  aucun: "border-transparent bg-destructive text-white",
};

/**
 * Situation d'un licencié. « programme » regroupe les prélèvements planifiés et
 * les chèques à encaisser : la licence n'est pas encore encaissée, mais tout
 * est prévu pour la couvrir.
 *
 * Pour la remise des équipements seulement, un reste égal ou inférieur aux
 * frais de paiement en ligne (3 €) est considéré comme couvert : les
 * prélèvements de la plateforme ne les comprennent pas toujours.
 */
export function etatPaiement({
  prix,
  paye,
  chequesAVenir,
  prelevementsPrevus,
}: {
  prix: number;
  /** Total compté comme réglé (chèques à venir compris). */
  paye: number;
  chequesAVenir: number;
  prelevementsPrevus: number;
}): { etat: EtatPaiement; reste: number } {
  const cents = (v: number) => Math.round(v * 100);
  const encaisse = cents(paye) - cents(chequesAVenir);
  const programme = cents(chequesAVenir) + cents(prelevementsPrevus);
  const reste = Math.max(0, cents(prix) - encaisse - programme) / 100;
  const aCouvrir = cents(prix) - cents(FRAIS_PAIEMENT_EN_LIGNE);

  // Sans aucun règlement, la tolérance ne s'applique pas.
  if (encaisse + programme <= 0 && cents(prix) > 0) {
    return { etat: "aucun", reste };
  }
  if (encaisse >= aCouvrir) return { etat: "regle", reste: 0 };
  if (encaisse + programme >= aCouvrir) return { etat: "programme", reste: 0 };
  return { etat: "partiel", reste };
}
