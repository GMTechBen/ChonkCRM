import { describe, it, expect } from "vitest";
import { money } from "./api";

describe("money (portal)", () => {
  it("formats integer cents as USD", () => {
    expect(money(5000)).toBe("$50.00");
    expect(money(0)).toBe("$0.00");
    expect(money(2599)).toBe("$25.99");
  });
});
