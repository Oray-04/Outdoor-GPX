"use client";
import { cloud } from "./cloud";
import { useAuth } from "./auth";
import { readStore, useStore, writeStore } from "./store";

/** Statut de publication, décidé par la base (migration content_status) : le site l'affiche, il ne le choisit jamais. */
export type ContentStatus = "published" | "pending" | "hidden" | "removed";
export type ContentKind = "route" | "event" | "collection";
export interface ModerationItem { kind: ContentKind; content_id: string; status: ContentStatus; reason: string | null; message: string; decided_at: string; purge_at: string | null; contested: boolean }

export const STATUS_LABEL: Record<ContentStatus, string> = { published: "Publié", pending: "En attente de validation", hidden: "Masqué", removed: "Retiré" };
/** Motifs types (mêmes valeurs que la base) ; toujours complétés par une phrase propre au contenu. */
export const REASONS: Record<string, string> = {
  lien_frauduleux: "Lien frauduleux ou trompeur",
  contenu_inapproprie: "Contenu inapproprié",
  trace_inapproprie: "Tracé inapproprié",
  donnees_personnelles: "Données personnelles d'une autre personne",
  droits_tiers: "Atteinte aux droits d'un tiers",
  information_trompeuse: "Information trompeuse ou événement fictif",
  autre: "Autre motif",
};

const KEY = "moderation";
interface Saved { uid: string; items: ModerationItem[] }
const EMPTY: Saved = { uid: "", items: [] };
const isItem = (x: Partial<ModerationItem> | null): x is ModerationItem => !!x && typeof x.content_id === "string" && ["route", "event", "collection"].includes(x.kind ?? "") && ["pending", "hidden", "removed"].includes(x.status ?? "");

/** La fonction demandée n'existe pas encore dans la base (site mis en ligne avant la migration). */
export const missingInDb = (e: { code?: string } | null) => e?.code === "PGRST202" || e?.code === "42883" || e?.code === "42703";
/** Refus de la base parce que le contenu a été retiré : ne concerne que ce contenu, pas toute la synchronisation. */
export const isModerationError = (message: string) => /^MODERATION/.test(message);
/** Lien refusé par la base (liste de raccourcisseurs plus récente que celle du site) : ne concerne que cet événement. */
export const isLinkError = (message: string) => /^LIEN/.test(message);
/** Compte suspendu : la base refuse tout enregistrement. */
export const isSuspendedError = (message: string) => /^COMPTE SUSPENDU/.test(message);
/** Seuls les contenus publiés figurent dans les listes (statut absent : base d'avant la migration). */
export const isPublished = (r: { status?: string }) => !r.status || r.status === "published";

/** Décisions concernant les contenus du compte connecté ; en cas d'échec, les dernières connues. */
export async function refreshModeration(uid: string): Promise<ModerationItem[]> {
  const saved = readStore<Saved>(KEY, EMPTY), known = saved.uid === uid ? saved.items : [];
  const { data, error } = await cloud()!.rpc("my_moderation");
  if (error && !missingInDb(error)) return known;
  const items = error ? [] : ((Array.isArray(data) ? data : []) as Partial<ModerationItem>[]).filter(isItem);
  if (saved.uid !== uid || JSON.stringify(items) !== JSON.stringify(known)) writeStore(KEY, { uid, items });
  return items;
}

/** Décision en cours sur un contenu du compte connecté, ou undefined s'il est publié normalement. */
export function useModeration(kind: ContentKind, id: string): ModerationItem | undefined {
  const { user } = useAuth(), saved = useStore<Saved>(KEY, EMPTY);
  return user && saved.uid === user.id ? saved.items.find((m) => m.kind === kind && m.content_id === id) : undefined;
}
