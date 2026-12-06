import type { MetadataRoute } from "next";
import { LEGAL } from "@/lib/legal";
import { PRIVATE_SITE } from "@/lib/access";

export const dynamic = "force-static";

/** Ouvert à tous les robots (moteurs de recherche et agents IA), sauf les espaces personnels et techniques. */
export default function robots(): MetadataRoute.Robots {
  // phase de test privée : aucun robot
  if (PRIVATE_SITE) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin/", "/compte/", "/connexion/", "/integrer/", "/partage/", "/charte/", "/organisateurs/gerer/", "/organisateurs/logistique/"] }],
    sitemap: `${LEGAL.siteUrl}/sitemap.xml`,
  };
}
