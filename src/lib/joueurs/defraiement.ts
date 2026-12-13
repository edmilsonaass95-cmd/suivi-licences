/** Ligne de la vue defraiement_etats. */
export type DefraiementEtat = {
  id: string;
  player_id: string;
  saison_start: number;
  coach: string;
  prix: number;
  /** Déjà réglé ou prévu par la famille. */
  couvert: number;
  /** Déjà déduit du défraiement du coach. */
  deduit: number;
  /** Encore à la charge du coach. */
  reste: number;
};

export type DefraiementStatut = "a_deduire" | "deduit" | "annule";

export function defraiementStatut(etat: DefraiementEtat): DefraiementStatut {
  if (Number(etat.reste) > 0) return "a_deduire";
  return Number(etat.deduit) > 0 ? "deduit" : "annule";
}

export const DEFRAIEMENT_STATUT_LABEL: Record<DefraiementStatut, string> = {
  a_deduire: "À déduire",
  deduit: "Déduit",
  annule: "Annulé (licence couverte)",
};
