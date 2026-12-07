import type { NextConfig } from "next";
import { execSync } from "node:child_process";

/** Révision affichée en pied de page : nombre de commits, identifiant court et date de la dernière mise à jour. */
function revision() {
  const git = (cmd: string) => { try { return execSync(`git ${cmd}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return ""; } };
  return { n: git("rev-list --count HEAD"), sha: git("rev-parse --short HEAD"), date: git("log -1 --format=%cI") };
}
const rev = revision();

/** Export statique pour GitHub Pages : le site est publié sous /<nom-du-dépôt>. */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath,
  assetPrefix: basePath || undefined,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  env: { NEXT_PUBLIC_REV_N: rev.n, NEXT_PUBLIC_REV_SHA: rev.sha, NEXT_PUBLIC_REV_DATE: rev.date },
};

export default nextConfig;
