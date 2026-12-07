import { Search, Download, Heart } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Logo } from "@/components/ui/logo";
import { RouteCard } from "@/components/ui/route-card";

export const metadata = { title: "Charte graphique" };

const palettes: [string, string[]][] = [
  ["Encre (texte)", ["ink-950", "ink-700", "ink-500", "ink-300", "ink-100"]],
  ["Fonds clairs", ["paper", "ink-50"]],
  ["Pin (marque)", ["pine-700", "pine-600", "pine-500", "pine-400", "pine-100"]],
  ["Braise (action)", ["ember-600", "ember-500", "ember-400", "ember-100"]],
  ["Sauge (repères, fonds doux)", ["sage-600", "sage-400", "sage-200", "sage-100"]],
  ["Glacier (données)", ["glacier-600", "glacier-500", "glacier-100"]],
];

export default function Page() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
      <h1 className="page-title">Charte graphique</h1>
      <p className="mt-3 max-w-2xl text-ink-600">Système de design de Crête : couleurs, typographies, boutons et composants réutilisables. Les jetons sont définis dans <code>globals.css</code>.</p>

      <Block title="Logo"><div className="flex flex-wrap gap-6"><div className="rounded-xl bg-white p-6 ring-1 ring-ink-900/8"><Logo /></div><div className="rounded-xl bg-pine-700 p-6"><Logo light /></div></div></Block>

      <Block title="Couleurs">
        <div className="grid gap-5">{palettes.map(([n, cs]) => (
          <div key={n}><p className="mb-2 text-sm font-medium text-ink-600">{n}</p><div className="flex flex-wrap gap-2">{cs.map((c) => (
            <div key={c} className="w-24"><div className="h-14 rounded-lg ring-1 ring-black/5" style={{ background: `var(--color-${c})` }} /><p className="mt-1 text-xs text-ink-500">{c}</p></div>))}</div></div>))}
        </div>
      </Block>

      <Block title="Typographies">
        <p className="page-title">Fraunces — titres</p>
        <p className="mt-2 text-lg">Inter — texte courant et interfaces.</p>
        <p className="mt-1 font-display text-2xl font-medium">Sora — chiffres (1 234 m D+)</p>
      </Block>

      <Block title="Boutons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Principal</Button><Button variant="brand">Marque</Button><Button variant="secondary">Secondaire</Button><Button variant="ghost">Discret</Button>
          <div className="rounded-xl bg-pine-700 p-3"><Button variant="onDark">Sur photo ou fond coloré</Button></div>
          <Button disabled>Désactivé</Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3"><Button size="sm"><Search className="size-4" />Petit</Button><Button size="md"><Download className="size-4" />Moyen</Button><Button size="lg"><Heart className="size-4" />Grand</Button><ButtonLink href="/">Lien-bouton</ButtonLink></div>
      </Block>

      <Block title="Badges"><div className="flex flex-wrap gap-2"><Badge>Neutre</Badge><Badge tone="pine">Pin</Badge><Badge tone="ember">Braise</Badge><Badge tone="glacier">Glacier</Badge></div></Block>

    </div>
  );
}
function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mt-12"><h2 className="mb-4 border-b border-ink-900/8 pb-2 text-xl font-medium">{title}</h2>{children}</section>;
}
