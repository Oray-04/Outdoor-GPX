export const dynamic = "force-static";

/** Version en ligne, comparée à celle de la page ouverte (voir components/layout/update-notice.tsx). */
export function GET() { return Response.json({ sha: process.env.NEXT_PUBLIC_REV_SHA ?? "" }); }
