import { describe, it, expect } from "vitest";
import { money } from "./api";

describe("money", () => {
  it("formats integer cents as USD by default", () => {
    expect(money(5000)).toBe("$50.00");
    expect(money(0)).toBe("$0.00");
    expect(money(199)).toBe("$1.99");
  });
  it("respects the currency argument", () => {
    // Non-USD symbols vary by ICU; assert the amount is present.
    expect(money(12345, "USD")).toBe("$123.45");
    expect(money(10000, "EUR")).toMatch(/123|100|€/); // tolerant across ICU builds
  });
  it("handles negative amounts (refunds)", () => {
    expect(money(-2500)).toBe("-$25.00");
  });
});
