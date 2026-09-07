import { describe, it, expect } from "vitest";
import { lifecycleVariant, giftVariant, membershipVariant, initials, prettify } from "./status";

describe("lifecycleVariant", () => {
  it("maps donor-ish stages to success", () => {
    expect(lifecycleVariant("donor")).toBe("success");
    expect(lifecycleVariant("major_donor")).toBe("success");
  });
  it("is case-insensitive", () => {
    expect(lifecycleVariant("DONOR")).toBe("success");
  });
  it("maps lapsed/archived to muted and unknown to secondary", () => {
    expect(lifecycleVariant("lapsed")).toBe("muted");
    expect(lifecycleVariant("who_knows")).toBe("secondary");
    expect(lifecycleVariant(undefined)).toBe("secondary");
    expect(lifecycleVariant(null)).toBe("secondary");
  });
});

describe("giftVariant", () => {
  it("colors terminal + pending + failed states", () => {
    expect(giftVariant("completed")).toBe("success");
    expect(giftVariant("pending")).toBe("warning");
    expect(giftVariant("failed")).toBe("destructive");
    expect(giftVariant("refunded")).toBe("muted");
    expect(giftVariant()).toBe("secondary");
  });
});

describe("membershipVariant", () => {
  it("colors current/grace/lapsed", () => {
    expect(membershipVariant("current")).toBe("success");
    expect(membershipVariant("lifetime")).toBe("success");
    expect(membershipVariant("grace")).toBe("warning");
    expect(membershipVariant("expired")).toBe("muted");
  });
});

describe("initials", () => {
  it("builds a monogram", () => {
    expect(initials("Terry Nguyen")).toBe("TN");
    expect(initials("Cher")).toBe("CH");
    expect(initials("  ada  lovelace ")).toBe("AL");
  });
  it("handles empty/undefined", () => {
    expect(initials()).toBe("?");
    expect(initials("")).toBe("?");
    expect(initials("   ")).toBe("?");
  });
});

describe("prettify", () => {
  it("humanizes snake/kebab tokens", () => {
    expect(prettify("major_donor")).toBe("Major donor");
    expect(prettify("in-grace")).toBe("In grace");
    expect(prettify("")).toBe("");
    expect(prettify(null)).toBe("");
  });
});
