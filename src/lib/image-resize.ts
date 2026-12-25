"use client";
/**
 * Image importée (bandeau, carte des coureurs) : réduite dans le navigateur et intégrée à la page en WebP
 * (JPEG si le navigateur ne sait pas l'écrire) — jamais envoyée à un service tiers, jamais référencée par une adresse externe.
 */
export interface ImageBudget { /** taille visée, en caractères */ target: number; /** taille maximale acceptée */ maxChars: number; widths: number[]; qualities: number[] }
/** Bandeau : photo d'ambiance sous un voile sombre, peu exigeante. */
export const BANNER_BUDGET: Omit<ImageBudget, "maxChars"> = { target: 280_000, widths: [1600, 1400, 1200], qualities: [0.8, 0.7, 0.6] };
/** Carte des coureurs : petits textes à garder lisibles, donc réduction plus prudente et largeur conservée en priorité. */
export const MAP_BUDGET: Omit<ImageBudget, "maxChars"> = { target: 600_000, widths: [2000, 1800, 1600], qualities: [0.85, 0.78, 0.7] };

/** Essaie les réglages du plus fin au plus léger : le premier sous la cible, sinon le plus petit s'il reste acceptable. */
export function pickEncoding(encode: (width: number, quality: number) => string, o: ImageBudget): string {
  let best: string | null = null;
  for (const w of o.widths) for (const q of o.qualities) {
    const data = encode(w, q); if (data.length <= o.target) return data;
    if (!best || data.length < best.length) best = data;
  }
  if (best && best.length <= o.maxChars) return best;
  throw new Error("Image trop détaillée : essayez une image plus petite.");
}

export async function imageToDataUrl(f: File, o: ImageBudget): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(f.type)) throw new Error("Format accepté : JPEG, PNG ou WebP.");
  if (f.size > 20 * 1024 * 1024) throw new Error("Image trop lourde (20 Mo au plus).");
  const url = URL.createObjectURL(f);
  try {
    const img = new Image(); await new Promise<void>((ok, ko) => { img.onload = () => ok(); img.onerror = () => ko(new Error("Image illisible.")); img.src = url; });
    let drawn: HTMLCanvasElement | null = null, drawnW = 0;
    return pickEncoding((w, q) => {
      if (!drawn || drawnW !== w) {
        const k = Math.min(1, w / img.naturalWidth), c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        const g = c.getContext("2d")!; g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, c.width, c.height);
        drawn = c; drawnW = w;
      }
      const webp = drawn.toDataURL("image/webp", q);
      return webp.startsWith("data:image/webp") ? webp : drawn.toDataURL("image/jpeg", q);
    }, o);
  } finally { URL.revokeObjectURL(url); }
}
