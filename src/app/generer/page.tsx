import { GeneratorRedirect } from "@/components/generator/generator-redirect";
export const metadata = { title: "Générer un parcours", robots: { index: false } };
/** Ancienne adresse : la génération fait désormais partie de « Créer un parcours ». */
export default function Page() { return <GeneratorRedirect />; }
