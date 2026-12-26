import { cloud } from "./cloud";
import { missingInDb, type ContentKind, type ContentStatus } from "./moderation";

/** Panel de modération (migration moderation_panel). La base contrôle l'administrateur à chaque appel : rien n'est décidé ici. */
export interface AdminContent { kind: ContentKind; content_id: string; name: string | null; owner_id: string; owner: string; status: ContentStatus; updated_at: string; reason: string | null; message: string; decided_at: string | null; purge_at: string | null; contested: boolean; purged: boolean; reports: number }
export interface AdminMember { id: string; username: string | null; display_name: string; bio: string; created_at: string; is_admin: boolean; published: number; moderated: number; reports_received: number; reports_rejected: number; sanction?: "suspended" | "banned" | null; sanction_reason?: string | null; sanction_message?: string | null; sanctioned_at?: string | null; warnings?: { reason: string; message: string; at: string }[] }
export interface LogEntry { id: number; at: string; actor: string | null; action: string; kind: ContentKind | "account"; content_id: string | null; content_name: string | null; subject: string | null; reason: string | null; message: string }

export const KIND_LABEL: Record<ContentKind | "account", string> = { route: "Parcours", event: "Événement", collection: "Collection", account: "Compte" };
/** Actions du journal (mêmes valeurs que la base). */
export const LOG_ACTION: Record<string, string> = {
  approuver: "Approuvé", rejeter: "Rejeté", masquer: "Masqué", retirer: "Supprimé du site", retablir: "Rétabli", mettre_en_attente: "Mis en attente",
  contestation_ouverte: "Contestation ouverte", contestation_close: "Contestation close", suppression_definitive: "Suppression définitive",
  signalement_traite: "Signalement traité", signalement_rejete: "Signalement rejeté", signalement_rouvert: "Signalement rouvert", presentation_videe: "Présentation vidée",
  avertir: "Averti", suspendre: "Suspendu", bannir: "Banni", reactiver: "Réactivé",
};
export const PAGE_SIZE = 50;

export const panelError = (e: { code?: string; message: string }) =>
  missingInDb(e) ? "Disponible après la mise à jour de la base de données." : /fetch|network/i.test(e.message) ? "Service injoignable : vérifiez votre connexion internet." : e.message.replace(/([^.!?])$/, "$1.");
/** Appelle une fonction du panel : données, ou message d'erreur lisible. */
export async function panel<T>(fn: string, args: Record<string, unknown> = {}): Promise<{ data: T | null; error: string | null }> {
  try { const { data, error } = await cloud()!.rpc(fn, args); return error ? { data: null, error: panelError(error) } : { data: data as T, error: null }; }
  catch { return { data: null, error: "Service injoignable : vérifiez votre connexion internet." }; }
}
export const setStatus = (kind: ContentKind, id: string, status: ContentStatus, reason: string | null = null, message = "") =>
  panel("admin_set_content_status", { p_kind: kind, p_id: id, p_status: status, p_reason: reason, p_message: message.trim() });

export type Decision = "approve" | "reject" | "hide" | "remove" | "restore";
/** Boutons proposés selon le statut : `form` = motif et explication obligatoires. */
export const DECISIONS: Record<Decision, { label: string; to: ContentStatus; form: boolean }> = {
  approve: { label: "Approuver", to: "published", form: false },
  reject: { label: "Rejeter", to: "removed", form: true },
  hide: { label: "Masquer", to: "hidden", form: true },
  remove: { label: "Supprimer", to: "removed", form: true },
  restore: { label: "Rétablir", to: "published", form: false },
};
export const decisionsFor = (s: ContentStatus): Decision[] => ({ pending: ["approve", "reject"], published: ["hide", "remove"], hidden: ["restore", "remove"], removed: ["restore"] } as Record<ContentStatus, Decision[]>)[s];

/** Erreurs de la double authentification en français. */
export const mfaError = (m: string) =>
  /invalid totp|invalid.*code|verification_failed/i.test(m) ? "Code incorrect ou expiré : saisissez le code affiché en ce moment par votre application." :
  /aal2|insufficient_aal/i.test(m) ? "Saisissez d'abord le code d'un appareil déjà enregistré." :
  /friendly name|already exists/i.test(m) ? "Un appareil porte déjà ce nom : choisissez-en un autre." :
  /rate limit|too many/i.test(m) ? "Trop d'essais : patientez quelques minutes." :
  /fetch|network/i.test(m) ? "Service injoignable : vérifiez votre connexion internet." : m;
