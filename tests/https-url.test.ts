import { describe, expect, it } from "vitest";
import { httpsUrl } from "../src/lib/events";

describe("lien d'inscription : https uniquement", () => {
  it("accepte une adresse https", () => {
    expect(httpsUrl("https://www.exemple.fr/inscription")).toBe("https://www.exemple.fr/inscription");
    expect(httpsUrl("  HTTPS://exemple.fr ")).toBe("https://exemple.fr/");
  });
  it("refuse http et tout autre schéma", () => {
    for (const u of ["http://exemple.fr", "javascript:alert(1)", "data:text/html,<b>x</b>", "ftp://exemple.fr", "//exemple.fr", "exemple.fr", "https:/exemple.fr"]) expect(httpsUrl(u)).toBeNull();
  });
  it("refuse les adresses douteuses", () => {
    expect(httpsUrl("https://user:mdp@exemple.fr")).toBeNull(); // identifiants intégrés (hameçonnage)
    expect(httpsUrl("https://localhost/x")).toBeNull(); // pas de domaine
    expect(httpsUrl(`https://exemple.fr/${"a".repeat(500)}`)).toBeNull(); // trop long (limite de la base)
    expect(httpsUrl("")).toBeNull();
  });
});
