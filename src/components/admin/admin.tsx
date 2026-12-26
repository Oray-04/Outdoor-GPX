"use client";
import { undoable, ask } from "@/components/ui/feedback";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Trash2, BadgeCheck, Download, Upload, Plus } from "lucide-react";
import clsx from "clsx";
import { Button } from "@/components/ui/button";
import { activitiesRepo, collectionsRepo, eventsRepo, reviewsRepo, routesRepo, saveEditorial, saveTerrains, useEditorial, useTerrains } from "@/lib/repo";
import { useVerified } from "@/lib/route-vm";
import { writeStore } from "@/lib/store";
import { download } from "@/lib/formats";
import { fmtKm } from "@/lib/geo";
import { fromSaved } from "@/lib/route-model";
import { useAuth } from "@/lib/auth";
import { UsagePanel } from "./usage-panel";
import { ReportsPanel } from "./reports-panel";
import { PublicationsPanel } from "./publications-panel";
import { AccountsPanel } from "./accounts-panel";
import { LogPanel } from "./log-panel";
import { SecurityPanel } from "./security-panel";
import { newReportCount, pendingCount } from "@/lib/reports";
import { routeHref, manageHref } from "@/lib/url";

type Tab = "consommation" | "apercu" | "parcours" | "moderation" | "publications" | "comptes" | "journal" | "securite" | "evenements" | "categories" | "editorial" | "donnees";
const TABS: [Tab, string][] = [["apercu", "Aperçu"], ["moderation", "Modération"], ["publications", "Publications"], ["comptes", "Comptes"], ["journal", "Journal"], ["securite", "Sécurité"], ["consommation", "Consommation"], ["parcours", "Parcours"], ["evenements", "Événements"], ["categories", "Catégories"], ["editorial", "Contenus"], ["donnees", "Données"]];
const PREFIX = "crete:";

function storageBytes() { let n = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(PREFIX)) n += k.length + (localStorage.getItem(k)?.length ?? 0); } } catch { /* indisponible */ } return n * 2; }

export function Admin() {
  const [tab, setTab] = useState<Tab>("apercu");
  const { isAdmin } = useAuth(), [todo, setTodo] = useState({ moderation: 0, publications: 0 }); // signalements à traiter, contenus à valider
  const count = useCallback(() => { if (isAdmin) Promise.all([newReportCount(), pendingCount()]).then(([moderation, publications]) => setTodo({ moderation, publications })).catch(() => {}); }, [isAdmin]);
  useEffect(count, [count]);
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="page-title">Administration</h1>
      <p className="mt-3 max-w-3xl text-sm text-ink-600">Modération, Publications, Comptes, Journal, Sécurité et Consommation concernent le <b className="font-medium">site en ligne</b> : la base de données vérifie votre compte administrateur à chaque action. Les autres onglets n&apos;agissent que sur les données de <b className="font-medium">cet appareil</b>.</p>
      <div className="mt-4 flex overflow-x-auto border-b border-ink-900/8" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={clsx("shrink-0 px-4 py-3 text-sm font-medium", tab === k ? "border-b-2 border-pine-600 text-pine-700" : "text-ink-500")}>{l}{(k === "moderation" || k === "publications") && todo[k] > 0 && <span className="relative ml-2 text-ember-700">{todo[k]}<span className="sr-only"> {k === "moderation" ? "signalement(s) à traiter" : "contenu(s) à valider"}</span></span>}</button>)}</div>
      <div className="mt-6">{{ consommation: <UsagePanel />, apercu: <Overview />, parcours: <RoutesAdmin />, moderation: <Moderation onChange={count} />, evenements: <EventsAdmin />, categories: <Categories />, editorial: <EditorialAdmin />, donnees: <DataAdmin />, publications: <AdminOnly><PublicationsPanel onChange={count} /></AdminOnly>, comptes: <AdminOnly><AccountsPanel onChange={count} /></AdminOnly>, journal: <AdminOnly><LogPanel /></AdminOnly>, securite: <AdminOnly><SecurityPanel /></AdminOnly> }[tab]}</div>
    </div>
  );
}

function Overview() {
  const routes = routesRepo.useAll(), events = eventsRepo.useAll(), acts = activitiesRepo.useAll(), reviews = reviewsRepo.useAll(), cols = collectionsRepo.useAll();
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => setBytes(storageBytes()), [routes, events, acts, reviews, cols]);
  const km = routes.reduce((s, r) => s + fromSaved(r).stats.distanceM, 0);
  const items = [["Parcours", routes.length], ["Distance cumulée", fmtKm(km)], ["Événements", events.length], ["Activités", acts.length], ["Avis", reviews.length], ["Collections", cols.length], ["Stockage utilisé", bytes == null ? "—" : `${(bytes / 1024).toFixed(0)} Ko`]];
  return <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">{items.map(([l, v]) => <div key={l} className="rounded-xl bg-white p-4 ring-1 ring-ink-900/8"><dt className="text-xs font-medium text-ink-400">{l}</dt><dd className="font-display text-2xl font-medium">{v}</dd></div>)}</dl>;
}

function RoutesAdmin() {
  const routes = routesRepo.useAll();
  const verified = useVerified();
  const toggleV = (id: string) => writeStore("verified", verified.includes(id) ? verified.filter((x) => x !== id) : [...verified, id]);
  if (!routes.length) return <p className="rounded-xl border border-dashed border-ink-200 p-6 text-sm text-ink-500">Aucun parcours enregistré.</p>;
  return <ul className="grid gap-2">{routes.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-3 ring-1 ring-ink-900/8">
    <div className="min-w-0 flex-1"><Link href={routeHref(r.id)} className="font-medium hover:text-pine-700">{r.name}</Link><p className="text-xs text-ink-500">{fmtKm(fromSaved(r).stats.distanceM)} · {r.visibility === "prive" ? "privé" : "public"} · modifié le {new Date(r.updatedAt).toLocaleDateString("fr-FR")}</p></div>
    <Button size="sm" variant={verified.includes(r.id) ? "brand" : "secondary"} aria-pressed={verified.includes(r.id)} onClick={() => toggleV(r.id)}><BadgeCheck className="size-4" />{verified.includes(r.id) ? "Officiel vérifié" : "Marquer vérifié"}</Button>
    <Button size="sm" variant="secondary" onClick={() => routesRepo.upsert({ ...r, visibility: r.visibility === "prive" ? "public" : "prive", updatedAt: Date.now() })}>{r.visibility === "prive" ? "Rendre public" : "Rendre privé"}</Button>
    <Button size="sm" variant="ghost" aria-label="Supprimer" onClick={() => { const saved = routesRepo.get(r.id); routesRepo.remove(r.id); if (saved) undoable(`« ${r.name} » supprimé.`, () => routesRepo.upsert(saved)); }}><Trash2 className="size-4" /></Button></li>)}</ul>;
}

function Moderation({ onChange }: { onChange: () => void }) {
  const reviews = reviewsRepo.useAll(), routes = routesRepo.useAll();
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <ReportsPanel onChange={onChange} />
      <section><h2 className="mb-2 text-lg font-medium">Avis ({reviews.length})</h2>
        <ul className="grid gap-2">{reviews.sort((a, b) => b.at - a.at).map((r) => <li key={r.id} className="flex items-start gap-2 rounded-xl bg-white p-3 ring-1 ring-ink-900/8"><div className="min-w-0 flex-1"><p className="text-sm font-medium">{"★".repeat(r.rating)}<span className="ml-2 font-normal text-ink-500">{routes.find((x) => x.id === r.routeId)?.name ?? "Parcours supprimé"}</span></p>{r.comment && <p className="text-sm">{r.comment}</p>}</div><Button size="sm" variant="ghost" aria-label="Supprimer l'avis" onClick={() => reviewsRepo.remove(r.id)}><Trash2 className="size-4" /></Button></li>)}{!reviews.length && <li className="text-sm text-ink-500">Aucun avis.</li>}</ul></section>
    </div>
  );
}

function EventsAdmin() {
  const events = eventsRepo.useAll();
  return events.length ? <ul className="grid gap-2">{events.map((e) => <li key={e.id} className="flex items-center gap-2 rounded-xl bg-white p-3 ring-1 ring-ink-900/8"><div className="min-w-0 flex-1"><Link href={manageHref(e.id)} className="font-medium hover:text-pine-700">{e.name}</Link><p className="text-xs text-ink-500">{e.date} · {e.organizer} · {e.races.length} course(s)</p></div><Button size="sm" variant="ghost" aria-label="Supprimer" onClick={async () => (await ask(`Supprimer « ${e.name} » ?`, { confirm: "Supprimer", danger: true })) && eventsRepo.remove(e.id)}><Trash2 className="size-4" /></Button></li>)}</ul> : <p className="rounded-xl border border-dashed border-ink-200 p-6 text-sm text-ink-500">Aucun événement créé.</p>;
}

function Categories() {
  const terrains = useTerrains();
  const [v, setV] = useState("");
  return (
    <div className="max-w-xl"><h2 className="text-lg font-medium">Types de terrain</h2><p className="text-sm text-ink-500">Proposés dans l'éditeur de parcours et dans les filtres de la bibliothèque.</p>
      <ul className="mt-3 flex flex-wrap gap-2">{terrains.map((t) => <li key={t} className="inline-flex items-center gap-1 rounded-lg bg-ink-100 py-1 pl-3 pr-1 text-sm">{t}<button aria-label={`Retirer ${t}`} className="grid size-6 place-items-center rounded-lg hover:bg-ink-200" onClick={() => saveTerrains(terrains.filter((x) => x !== t))}>×</button></li>)}</ul>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = v.trim(); if (t && !terrains.includes(t)) saveTerrains([...terrains, t]); setV(""); }}><input aria-label="Nouvelle catégorie" className="h-10 flex-1 rounded-lg border border-ink-200 px-3 text-sm" value={v} onChange={(e) => setV(e.target.value)} maxLength={40} /><Button type="submit" variant="brand"><Plus className="size-4" />Ajouter</Button></form></div>
  );
}

function EditorialAdmin() {
  const e = useEditorial();
  return (
    <div className="max-w-xl grid gap-3"><h2 className="text-lg font-medium">Bandeau d'annonce</h2><p className="text-sm text-ink-500">Affiché en haut de toutes les pages.</p>
      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={e.announcementOn} onChange={(x) => saveEditorial({ ...e, announcementOn: x.target.checked })} className="accent-[var(--color-pine-600)]" />Afficher le bandeau</label>
      <textarea aria-label="Texte du bandeau" rows={3} maxLength={240} className="rounded-lg border border-ink-200 p-3 text-sm" value={e.announcement} onChange={(x) => saveEditorial({ ...e, announcement: x.target.value })} /></div>
  );
}

function DataAdmin() {
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const exportAll = () => {
    const data: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(PREFIX)) data[k] = localStorage.getItem(k)!; }
    download(`crete-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: "crete", version: 1, data }), "application/json");
  };
  const importAll = async (f: File) => {
    try {
      const j = JSON.parse(await f.text()) as { app?: string; data?: Record<string, string> };
      if (j.app !== "crete" || !j.data) throw new Error();
      if (!(await ask("Remplacer toutes les données de cet appareil par cette sauvegarde ?", { confirm: "Remplacer", danger: true }))) return;
      Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
      Object.entries(j.data).forEach(([k, v]) => { if (k.startsWith(PREFIX) && typeof v === "string") localStorage.setItem(k, v); });
      location.reload();
    } catch { setMsg("Fichier de sauvegarde invalide."); }
  };
  return (
    <div className="max-w-xl grid gap-3"><h2 className="text-lg font-medium">Sauvegarde</h2>
      <p className="text-sm text-ink-600">Les données vivent dans le navigateur : vider ses données de site les efface. Sauvegardez régulièrement.</p>
      <div className="flex flex-wrap gap-2"><Button variant="brand" onClick={exportAll}><Download className="size-4" />Exporter tout (JSON)</Button>
        <input ref={input} hidden type="file" accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) importAll(f); e.target.value = ""; }} />
        <Button variant="secondary" onClick={() => input.current?.click()}><Upload className="size-4" />Restaurer une sauvegarde</Button>
        <Button variant="ghost" className="text-danger" onClick={async () => { if ((await ask("Effacer TOUTES les données de Crête sur cet appareil ?", { confirm: "Effacer", danger: true }))) { Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k)); location.reload(); } }}><Trash2 className="size-4" />Tout effacer</Button></div>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}</div>
  );
}

/** Onglets qui agissent sur le site en ligne. L'affichage est un confort : c'est la base qui refuse les autres comptes. */
function AdminOnly({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  if (auth.isAdmin) return <>{children}</>;
  return <div className="max-w-2xl rounded-2xl bg-white p-5 text-sm text-ink-700 ring-1 ring-ink-900/8"><h2 className="text-lg font-medium">Réservé aux administrateurs</h2><p className="mt-2">{!auth.enabled ? "Disponible quand les comptes seront activés." : auth.user ? "Votre compte n'a pas ce droit." : "Connectez-vous avec un compte administrateur."}</p>{auth.enabled && !auth.user && <Link href="/connexion" className="mt-3 inline-block font-medium text-pine-700 underline">Se connecter</Link>}</div>;
}
