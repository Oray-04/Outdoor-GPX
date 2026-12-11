import type { MetadataRoute } from "next";
import { BASE } from "@/lib/url";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Crête", short_name: "Crête", description: "Parcours GPS, trail, randonnée, vélo et événements.",
    start_url: `${BASE}/`, scope: `${BASE}/`, display: "standalone", background_color: "#F6F3EA", theme_color: "#ffffff", lang: "fr",
    icons: [{ src: `${BASE}/icon.svg`, sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
