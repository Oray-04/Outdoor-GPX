"use client";
import { undoable, ask } from "@/components/ui/feedback";
import { useRef, useState } from "react";
import Link from "next/link";
import { Upload, Download, Share2, Trash2, Pencil, X, Check, AlertTriangle, FileUp, Loader2 } from "lucide-react";
import clsx from "clsx";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RouteMap } from "@/components/map/route-map";
import { routesRepo, renameRoute, useLayers } from "@/lib/repo";
import { fromSaved } from "@/lib/route-model";
import { FORMATS, parseAny, serialize, download, safeName, GpsFileError, MAX_BYTES, type GpsFormat, type ParsedFile } from "@/lib/formats";
import * as E from "@/lib/editor-core";
import { fromTrack } from "@/lib/editor-core";
import { addElevation, seedElevations } from "@/lib/ign";
import { trackStats, fmtKm, fmtM } from "@/lib/geo";
import { uid, type Pt } from "@/lib/types";
import { routeHref, editorHref } from "@/lib/url";

interface Pending { key: string; file: string; parsed?: ParsedFile; coords?: Pt[]; error?: string; busy: boolean; note?: string; layer: string; sourceUrl: string }

export function FilesManager() {
  const mine = routesRepo.useAll();
  const layers = useLayers();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [drag, setDrag] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [mergeName, setMergeName] = useState("");
  const [merging, setMerging] = useState(false);

  async function handle(files: FileList | File[]) {
    for (const f of Array.from(files)) {
      const key = uid();
      const base: Pending = { key, file: f.name, busy: true, layer: "mine", sourceUrl: "" };
      setPending((p) => [base, ...p]);
      const patch = (x: Partial<Pending>) => setPending((p) => p.map((i) => (i.key === key ? { ...i, ...x } : i)));
      if (f.size > MAX_BYTES) { patch({ busy: false, error: "Fichier trop volumineux (25 Mo max)." }); continue; }
      try {
        const parsed = parseAny(await f.text(), f.name);
        let coords = parsed.coords; let note: string | undefined;
        if (!parsed.hadElevation) {
          try { coords = await addElevation(parsed.coords.map((c) => [c[0], c[1]] as [number, number])); note = "Altitudes calculées via l'IGN (absentes du fichier)."; }
          catch { note = "Altitudes IGN indisponibles : le parcours est enregistré sans relief fiable."; }
        }
        patch({ parsed, coords, busy: false, note });
      } catch (e) { patch({ busy: false, error: e instanceof GpsFileError ? e.message : "Lecture du fichier impossible." }); }
    }
  }

  const patchPending = (key: string, x: Partial<Pending>) => setPending((l) => l.map((i) => (i.key === key ? { ...i, ...x } : i)));
  const save = (p: Pending) => {
    if (!p.parsed || !p.coords) return;
    const st = fromTrack(p.coords, p.parsed.pois);
    const now = Date.now();
    const res = routesRepo.upsert({ id: uid(), name: p.parsed.name, description: "", sport: "trail", segs: st.segs, waypoints: st.waypoints, coords: p.coords, pois: st.pois, terrain: [], visibility: "prive", region: "", country: "", source: "import", fileName: p.file, layer: p.layer, sourceUrl: /^https?:\/\//.test(p.sourceUrl) ? p.sourceUrl : undefined, createdAt: now, updatedAt: now });
    if (res.ok) { setPending((x) => x.filter((i) => i.key !== p.key)); setMsg(`« ${p.parsed.name} » enregistré.`); } else setMsg(res.error ?? "Enregistrement impossible.");
  };

  const exportOne = (id: string, f: GpsFormat) => { const r = routesRepo.get(id); if (r) download(`${safeName(r.name)}.${FORMATS[f].ext}`, serialize(f, { name: r.name, description: r.description, coords: r.coords, pois: r.pois }), FORMATS[f].mime); };
  const share = async (id: string) => {
    const r = routesRepo.get(id); if (!r) return;
    const file = new File([serialize("gpx", { name: r.name, coords: r.coords, pois: r.pois })], `${safeName(r.name)}.gpx`, { type: FORMATS.gpx.mime });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ title: r.name, files: [file] }); } catch { /* annulé */ } }
    else { download(file.name, file, FORMATS.gpx.mime); setMsg("Le partage direct n'est pas disponible ici : le fichier GPX a été téléchargé, envoyez-le comme vous le souhaitez."); }
  };
  /** Fusionne les parcours cochés (dans l'ordre de sélection) en un nouveau parcours : géométrie et altitudes conservées. */
  const mergePicked = async () => {
    const rs = picked.map((id) => routesRepo.get(id)).filter((r): r is NonNullable<typeof r> => !!r);
    if (rs.length < 2) return;
    setMerging(true);
    try {
      rs.forEach((r) => seedElevations(r.coords));
      let st: E.EState = { waypoints: rs[0].waypoints, segs: rs[0].segs, pois: rs[0].pois };
      for (const r of rs.slice(1)) st = E.merge(st, { waypoints: r.waypoints, segs: r.segs, pois: r.pois });
      const coords = await addElevation(E.trackLL(st));
      const now = Date.now(), name = mergeName.trim() || `${rs[0].name} + ${rs.length - 1}`;
      const res = routesRepo.upsert({ id: uid(), name, description: `Fusion de : ${rs.map((r) => r.name).join(" → ")}`, sport: rs[0].sport, segs: st.segs, waypoints: st.waypoints, coords, pois: st.pois, terrain: [], visibility: "prive", region: rs[0].region, country: rs[0].country, layer: rs[0].layer, source: "creation", createdAt: now, updatedAt: now });
      if (res.ok) { setPicked([]); setMergeName(""); setMsg(`« ${name} » créé (${rs.length} parcours fusionnés). Les originaux sont conservés.`); } else setMsg(res.error ?? "Fusion impossible.");
    } catch { setMsg("Fusion impossible pour le moment."); } finally { setMerging(false); }
  };
  const rename = (id: string) => { const r = routesRepo.get(id); if (!r) return; const n = prompt("Nouveau nom", r.name); if (n?.trim()) renameRoute(id, n); };
  const del = (id: string) => { const r = routesRepo.get(id); if (!r) return; routesRepo.remove(id); undoable(`« ${r.name} » supprimé de cet appareil.`, () => routesRepo.upsert(r)); };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <h1 className="page-title">Mes fichiers GPS</h1>
      <p className="mt-2 max-w-2xl text-ink-600">Importez, vérifiez, convertissez et exportez vos traces (GPX, KML, GeoJSON, TCX). Tout est stocké sur cet appareil.</p>

      <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files); }}
        className={clsx("mt-6 grid place-items-center gap-3 rounded-2xl border-2 border-dashed p-10 text-center transition-[color,background-color,border-color,opacity,transform]", drag ? "border-pine-500 bg-pine-50" : "border-ink-200 bg-white")}>
        <FileUp className="size-8 text-pine-600" />
        <p className="font-medium">Glissez vos fichiers ici</p>
        <input ref={input} type="file" multiple accept=".gpx,.kml,.geojson,.json,.tcx" hidden onChange={(e) => { if (e.target.files) handle(e.target.files); e.target.value = ""; }} />
        <Button variant="brand" onClick={() => input.current?.click()}><Upload className="size-4" />Choisir des fichiers</Button>
      </div>
      {msg && <p role="status" className="mt-3 rounded-lg bg-pine-50 px-3 py-2 text-sm text-pine-700">{msg}</p>}

      {pending.length > 0 && (
        <section className="mt-8 grid gap-4" aria-label="Fichiers à valider">
          <h2 className="text-xl font-medium">À valider</h2>
          {pending.map((p) => (
            <article key={p.key} className="overflow-hidden rounded-2xl bg-white ring-1 ring-ink-900/8">
              <div className="flex items-center justify-between gap-3 border-b border-ink-900/8 px-4 py-3">
                <div className="min-w-0"><p className="truncate font-medium">{p.parsed?.name ?? p.file}</p><p className="truncate text-xs text-ink-500">{p.file}{p.parsed && <> · {FORMATS[p.parsed.format].label} · {p.parsed.coords.length.toLocaleString("fr-FR")} points</>}</p></div>
                <button aria-label="Écarter" className="grid size-8 place-items-center rounded hover:bg-ink-100" onClick={() => setPending((x) => x.filter((i) => i.key !== p.key))}><X className="size-4" /></button>
              </div>
              {p.busy && <p className="flex items-center gap-2 p-4 text-sm"><Loader2 className="size-4 animate-spin" />Vérification…</p>}
              {p.error && <p role="alert" className="flex items-start gap-2 p-4 text-sm text-danger"><AlertTriangle className="mt-1 size-4 shrink-0" />{p.error}</p>}
              {p.parsed && p.coords && (() => { const s = trackStats(p.coords, 3); return (
                <div className="grid gap-4 p-4 md:grid-cols-[1fr_16rem]">
                  <RouteMap coords={p.coords} pois={p.parsed.pois} className="h-56" />
                  <div className="grid content-start gap-2 text-sm">
                    <p><b>{fmtKm(s.distanceM)}</b> · D+ <b>{fmtM(s.gainM)}</b> · D− <b>{fmtM(s.lossM)}</b></p>
                    <p>Altitude {fmtM(s.minEle)} → {fmtM(s.maxEle)} · {p.parsed.pois.length} point(s) d'intérêt</p>
                    {p.note && <p className="text-xs text-ink-500">{p.note}</p>}
                    {p.parsed.warnings.map((w) => <p key={w} className="flex gap-2 text-xs text-warn"><AlertTriangle className="mt-1 size-4 shrink-0" />{w}</p>)}
                    <label className="mt-1 grid gap-1 text-xs font-medium">Calque<select className="h-9 rounded-lg border border-ink-200 bg-white px-2 text-sm" value={p.layer} onChange={(e) => patchPending(p.key, { layer: e.target.value })}>{layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
                    <label className="grid gap-1 text-xs font-medium">Lien source (optionnel)<input className="h-9 rounded-lg border border-ink-200 px-2 text-sm" placeholder="https://…" value={p.sourceUrl} onChange={(e) => patchPending(p.key, { sourceUrl: e.target.value })} /></label>
                    <div className="mt-2 flex gap-2"><Button size="sm" variant="brand" onClick={() => save(p)}><Check className="size-4" />Enregistrer</Button><Button size="sm" variant="secondary" onClick={() => setPending((x) => x.filter((i) => i.key !== p.key))}>Écarter</Button></div>
                  </div>
                </div>); })()}
            </article>
          ))}
        </section>
      )}

      <section className="mt-10" aria-label="Fichiers enregistrés">
        <h2 className="text-xl font-medium">Enregistrés ({mine.length})</h2>
        {picked.length >= 2 && <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-pine-50 p-3" role="region" aria-label="Fusion de parcours"><span className="text-sm font-medium">{picked.length} parcours sélectionnés (ordre : 1, 2…)</span><input aria-label="Nom du parcours fusionné" value={mergeName} onChange={(e) => setMergeName(e.target.value)} placeholder="Nom du nouveau parcours" className="h-9 min-w-0 flex-1 rounded-lg border border-ink-200 bg-white px-3 text-sm" /><Button size="sm" variant="brand" disabled={merging} onClick={mergePicked}>{merging ? "Fusion…" : "Fusionner"}</Button><Button size="sm" variant="ghost" onClick={() => setPicked([])}>Annuler</Button></div>}
        {!mine.length ? <p className="mt-3 rounded-xl border border-dashed border-ink-200 p-6 text-sm text-ink-500">Aucun parcours enregistré. Importez un fichier ou <Link className="font-medium text-pine-700 underline" href="/creer">créez un parcours</Link>.</p> : (
          <ul className="mt-3 grid gap-3">
            {mine.map((r) => { const v = fromSaved(r); const order = picked.indexOf(r.id); return (
              <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-ink-900/8">
                <label className="flex items-center gap-2" title="Sélectionner pour fusionner"><input type="checkbox" aria-label={`Sélectionner ${r.name}`} checked={order >= 0} onChange={() => setPicked((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id]))} className="size-4 accent-[var(--color-pine-600)]" />{order >= 0 && <span className="grid size-5 place-items-center rounded-full bg-pine-600 text-[11px] font-medium text-white">{order + 1}</span>}</label>
                <div className="min-w-0 flex-1">
                  <Link href={routeHref(r.id)} className="block truncate font-medium hover:text-pine-700">{r.name}</Link>
                  <p className="text-xs text-ink-500">{fmtKm(v.stats.distanceM)} · {fmtM(v.stats.gainM)} D+ · {r.coords.length} pts · <Badge tone={r.source === "import" ? "glacier" : "pine"}>{r.source === "import" ? `Importé${r.fileName ? " : " + r.fileName : ""}` : "Créé ici"}</Badge></p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(Object.keys(FORMATS) as GpsFormat[]).map((f) => <Button key={f} size="sm" variant="secondary" onClick={() => exportOne(r.id, f)} title={`Convertir et télécharger en ${FORMATS[f].label}`}><Download className="size-4" />{FORMATS[f].label}</Button>)}
                  <Button size="sm" variant="ghost" onClick={() => share(r.id)} aria-label="Partager"><Share2 className="size-4" /></Button>
                  <Link href={editorHref(r.id)} className="grid size-9 place-items-center rounded-lg text-ink-700 hover:bg-ink-100" aria-label="Modifier dans l'éditeur" title="Modifier"><Pencil className="size-4" /></Link>
                  <Button size="sm" variant="ghost" onClick={() => rename(r.id)}>Renommer</Button>
                  <Button size="sm" variant="ghost" onClick={() => del(r.id)} aria-label="Supprimer"><Trash2 className="size-4" /></Button>
                </div>
              </li>); })}
          </ul>
        )}
      </section>
    </div>
  );
}
