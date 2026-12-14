import { describe, expect, it } from "vitest";
import { confirmState, displayNameOf, emailError, isEmailIdentifier, nameError, passwordOk, passwordRules, usernameError } from "../src/lib/identity";
import { fr } from "../src/lib/auth";

describe("identifiant", () => {
  it("accepte un identifiant valide, insensible à la casse et aux espaces", () => {
    expect(usernameError("Camille.Durand")).toBeNull();
    expect(usernameError("  jean_42 ")).toBeNull();
  });
  it("refuse les formats invalides avec un message clair", () => {
    expect(usernameError("")).toMatch(/Choisissez/);
    expect(usernameError("ab")).toMatch(/3 caractères/);
    expect(usernameError("a".repeat(31))).toMatch(/30 caractères/);
    expect(usernameError("moi@site")).toMatch(/@/);
    expect(usernameError("élodie")).toMatch(/sans accents/);
    expect(usernameError(".point")).toMatch(/commencer et finir/);
    expect(usernameError("admin")).toMatch(/réservé/);
  });
});

describe("mot de passe", () => {
  it("détaille chaque exigence en direct", () => {
    const r = Object.fromEntries(passwordRules("abc").map((x) => [x.id, x.ok]));
    expect(r).toEqual({ len: false, lower: true, upper: false, digit: false, personal: true });
  });
  it("accepte un mot de passe solide, refuse un faible", () => {
    expect(passwordOk("Montagne2026")).toBe(true);
    expect(passwordOk("montagne2026")).toBe(false);
    expect(passwordOk("Montagne")).toBe(false);
    expect(passwordOk("Ab1")).toBe(false);
  });
  it("refuse un mot de passe qui contient l'identifiant ou l'e-mail", () => {
    expect(passwordOk("Camille.durand1", { username: "camille.durand" })).toBe(false);
    expect(passwordOk("Xjean.dupont9", { email: "jean.dupont@exemple.fr" })).toBe(false);
    expect(passwordOk("Sommet2026!", { username: "camille", email: "camille@exemple.fr" })).toBe(true);
  });
  it("signale la confirmation incorrecte pendant la saisie, sans attendre l'envoi", () => {
    expect(confirmState("Montagne2026", "", false)).toBeNull();
    expect(confirmState("Montagne2026", "Mont", false)).toBeNull(); // saisie en cours
    expect(confirmState("Montagne2026", "Montagne2027", false)).toBe("mismatch");
    expect(confirmState("Montagne2026", "Mont", true)).toBe("mismatch"); // champ quitté
    expect(confirmState("Montagne2026", "Montagne2026", false)).toBe("ok");
  });
});

describe("autres champs et affichage", () => {
  it("prénom obligatoire, nom limité, e-mail valide", () => {
    expect(nameError(" ", { label: "prénom", max: 60, required: true })).toMatch(/prénom/);
    expect(nameError("Ève", { label: "prénom", max: 60, required: true })).toBeNull();
    expect(nameError("<b>", { label: "nom", max: 80, required: true })).toMatch(/non autorisés/);
    expect(emailError("x@y")).toMatch(/invalide/);
    expect(emailError("x@y.fr")).toBeNull();
  });
  it("distingue identifiant et e-mail dans le champ de connexion", () => {
    expect(isEmailIdentifier("camille@exemple.fr")).toBe(true);
    expect(isEmailIdentifier("camille.durand")).toBe(false);
  });
  it("affiche le prénom, jamais l'adresse e-mail", () => {
    expect(displayNameOf("Camille")).toBe("Camille");
    expect(displayNameOf(null, "Cam")).toBe("Cam");
    expect(displayNameOf(null, "camille@exemple.fr")).toBeNull();
    expect(displayNameOf("  ", "")).toBeNull();
  });
  it("traduit les erreurs du serveur", () => {
    expect(fr("invalid_credentials")).toMatch(/Identifiant, e-mail ou mot de passe incorrect/);
    expect(fr("Database error saving new user")).toMatch(/identifiant/);
    expect(fr("rate_limited")).toMatch(/Trop de tentatives/);
  });
});
