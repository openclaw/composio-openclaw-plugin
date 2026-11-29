import { CATEGORIES } from "../directory.js";

export const CATEGORY_LABELS: ReadonlyMap<string, string> = new Map(CATEGORIES.map((category) => [category.id, category.label]));
