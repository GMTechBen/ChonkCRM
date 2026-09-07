import { describe, it, expect } from "vitest";
import { accentByKey, accentVars, ACCENTS } from "./theme";

describe("accentByKey", () => {
  it("returns the matching accent", () => {
    expect(accentByKey("sky").label).toBe("Sky");
  });
  it("falls back to the first accent for an unknown key", () => {
    expect(accentByKey("nope")).toBe(ACCENTS[0]);
    expect(accentByKey("")).toBe(ACCENTS[0]);
  });
});

describe("accentVars", () => {
  it("maps an accent to its four CSS variables", () => {
    const vars = accentVars("sunset") as Record<string, string>;
    expect(vars["--accent"]).toBe("#ea580c");
    expect(vars["--accent-strong"]).toBe("#c2410c");
    expect(vars["--accent-soft"]).toBe("#ffedd5");
    expect(vars["--accent-ring"]).toBe("#fdba74");
  });
  it("uses the default accent for an unknown key", () => {
    const vars = accentVars("bogus") as Record<string, string>;
    expect(vars["--accent"]).toBe(ACCENTS[0].base);
  });
});
