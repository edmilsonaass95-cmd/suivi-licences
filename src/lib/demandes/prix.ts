import { getCategorieFFF, getSaisonStart, type Sexe } from "@/lib/categorie-fff";
import {
  FRAIS_PAIEMENT_EN_LIGNE,
  getLicencePrice,
  getSupplementHorsSarcelles,
  isHorsSarcelles,
  LICENCE_PRICING,
  type Nature,
} from "@/lib/joueurs/pricing";

export type PrixEstime = {
  categorie: string;
  total: number;
  base: number;
  mutation: number;
  horsSarcelles: number;
  fraisCb: number;
};

/**
 * Prix indicatif présenté à une famille, calculé à partir de ce qu'elle
 * saisit (aucune donnée du club n'est lue). Il ne tient compte ni des niveaux
 * particuliers ni des remises, que le bureau applique sur la fiche.
 * Renvoie null quand le prix ne peut pas être déterminé avec certitude.
 */
export function estimerPrix(
  {
    annee,
    sexe,
    ville,
    nature,
    cb,
  }: {
    annee: number;
    sexe: Sexe;
    ville: string;
    nature: Nature;
    cb: boolean;
  },
  saisonStart: number = getSaisonStart()
): PrixEstime | null {
  if (!Number.isInteger(annee) || annee < 1930 || annee > saisonStart) {
    return null;
  }
  // L'année de la bascule Sénior / Vétéran dépend du jour de naissance.
  if (annee === saisonStart - 35) return null;

  const categorie = getCategorieFFF(new Date(annee, 0, 1), sexe, saisonStart);
  const pricing = LICENCE_PRICING[categorie];
  if (!pricing) return null;

  const hors = isHorsSarcelles(ville);
  return {
    categorie,
    total: getLicencePrice(categorie, sexe, nature, hors, 0, "standard", cb),
    base: pricing.base,
    mutation: nature === "changement_club" ? pricing.mutation : 0,
    horsSarcelles: getSupplementHorsSarcelles(categorie, sexe, hors),
    fraisCb: cb ? FRAIS_PAIEMENT_EN_LIGNE : 0,
  };
}
