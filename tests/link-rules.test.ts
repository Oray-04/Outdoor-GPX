import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkLink, linkHost, SHORTENERS } from "../src/lib/link-rules";

describe("liens d'inscription", () => {
  it("même liste de raccourcisseurs dans le site et dans la base", () => {
    const sql = readFileSync("supabase/migrations/20261230000000_event_links.sql", "utf8"), block = /insert into private\.link_shorteners \(host\) values\n([\s\S]*?);/.exec(sql)![1];
    expect([...block.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()).toEqual([...SHORTENERS].sort());
  });
  it("refuse raccourcisseurs et sous-domaines, pas les noms qui y ressemblent", () => {
    for (const u of ["https://bit.ly/x", "https://WWW.TinyURL.com/x", "https://promo.bit.ly", "https://bit.ly:443/x", "https://%62it.ly/x"]) expect(checkLink(u).problem).toContain("raccourcies");
    for (const u of ["https://orbit.ly/x", "https://exemple.fr/bit.ly", "https://www.helloasso.com/x"]) expect(checkLink(u).url).toBe(u);
  });
  it("refuse les adresses IP, même déguisées", () => { for (const u of ["https://192.168.1.1/x", "https://2130706433", "https://0x7f.1", "https://[::1]/x", "https://127.1"]) expect(checkLink(u).problem).toContain("IP"); });
  it("refuse les identifiants et les barres obliques trompeuses", () => {
    expect(checkLink("https://banque.fr@pirate.fr").problem).toContain("identifiant");
    expect(linkHost(checkLink("https://banque.fr\\pirate.fr").url!)).toBe("banque.fr"); // normalisée : la vraie destination s'affiche
  });
  it("champ vide : ni lien ni erreur", () => expect(checkLink(" ")).toEqual({ url: null, problem: null }));
  it("destination en clair ; un nom imité par un autre alphabet se voit", () => {
    expect(linkHost("https://www.helloasso.com/a/b?c=1")).toBe("helloasso.com");
    expect(linkHost(checkLink("https://аpple.com")!.url!)).toMatch(/^xn--/);
  });
});
