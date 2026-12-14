export type Article = {
  id: string;
  nom: string;
  /** Nombre d'unités par pack. */
  quantite: number;
  photoPath: string | null;
  photoUrl: string | null;
};

export type Pack = {
  id: string;
  nom: string;
  tailles: string[];
  articles: Article[];
};

/** Quantités en stock, indexées par stockKey(). */
export type Stock = Record<string, number>;

export function stockKey(
  stock: "articles" | "packs",
  /** Identifiant de l'article (stock « articles ») ou du pack (stock « packs »). */
  id: string,
  taille: string
) {
  return `${stock}|${id}|${taille}`;
}

export type Remise = {
  id: string;
  playerId: string;
  packId: string;
  taille: string;
  complet: boolean;
  articleIds: string[];
  updatedAt: string;
  updatedBy: string | null;
};

export type Commande = {
  id: string;
  nom: string;
  statut: "en_attente" | "recue";
  createdAt: string;
  recueAt: string | null;
  lignes: {
    articleId: string;
    taille: string;
    quantite: number;
    quantiteRecue: number | null;
  }[];
};

export const TAILLES_VETEMENT = [
  "8 ans",
  "10 ans",
  "12 ans",
  "14 ans",
  "S",
  "M",
  "L",
  "XL",
];
export const TAILLES_POINTURE = ["27-30", "31-34", "35-38", "39-42", "43-46"];
