import { linkHost } from "@/lib/link-rules";
/** Destination du lien d'inscription, en clair : le visiteur sait où il va avant de cliquer. */
export const LinkHost = ({ url, className = "" }: { url: string; className?: string }) => <span data-link-host className={`min-w-0 [overflow-wrap:anywhere] ${className}`}>Vers le site {linkHost(url)}</span>;
