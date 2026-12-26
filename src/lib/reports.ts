import { cloud } from "./cloud";
import { missingInDb, type ContentKind, type ContentStatus } from "./moderation";

export type ReportState = "nouveau" | "traite" | "rejete";
export const REPORT_STATE: Record<ReportState, string> = { nouveau: "Nouveau", traite: "Traité", rejete: "Rejeté" };
/** Motifs proposés (mêmes valeurs que la base, migration content_reports). */
export const REPORT_REASONS: Record<string, string> = {
  lien_frauduleux: "Lien frauduleux",
  contenu_inapproprie: "Contenu inapproprié",
  erreur: "Erreur (tracé, date, information)",
  autre: "Autre",
};
export interface AdminReport { id: number; kind: ContentKind; content_id: string; content_name: string | null; content_status: ContentStatus | null; reason: string; message: string; state: ReportState; created_at: string; handled_at: string | null; reporter: string | null; same_content: number }

const LATER = "Les signalements seront disponibles après la mise à jour de la base de données.";
const absent = (e: { code?: string }) => missingInDb(e) || e.code === "PGRST205";
export const reportError = (e: { code?: string; message: string }) => (absent(e) ? LATER : e.message.replace(/^LIMITE : /, "") + (/[.!?]$/.test(e.message) ? "" : "."));

/** État de mon signalement sur ce contenu, ou null si je ne l'ai pas signalé. */
export async function myReport(kind: ContentKind, id: string): Promise<ReportState | null> {
  const { data } = await cloud()!.from("content_reports").select("state").eq("kind", kind).eq("content_id", id).maybeSingle();
  return (data?.state as ReportState | undefined) ?? null;
}
/** Envoie un signalement ; renvoie un message d'erreur lisible, ou null si tout va bien. */
export async function sendReport(kind: ContentKind, id: string, reason: string, message: string): Promise<string | null> {
  const { error } = await cloud()!.rpc("report_content", { p_kind: kind, p_id: id, p_reason: reason, p_message: message.trim() });
  return error ? reportError(error) : null;
}
/** Nombre de contenus en attente de validation (0 si la base n'est pas à jour ou si la lecture échoue). */
export async function pendingCount(): Promise<number> {
  const { data, error } = await cloud()!.rpc("admin_pending_count");
  return error ? 0 : Number(data) || 0;
}
/** Nombre de signalements à traiter (0 si la base n'est pas à jour ou si la lecture échoue). */
export async function newReportCount(): Promise<number> {
  const { data, error } = await cloud()!.rpc("admin_report_count");
  return error ? 0 : Number(data) || 0;
}
