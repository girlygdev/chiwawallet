import { describe, expect, it } from "vitest";
import { CONSENT_VERSION, consentLine, lastUpdated } from "@/lib/legal";

describe("lastUpdated: the legal pages' date (legal.md §4)", () => {
  it("comes from the consent version", () => {
    expect(CONSENT_VERSION).toBe("2026-11-14");
    expect(lastUpdated()).toBe("Nov 14, 2026");
  });
});

describe("consentLine: Settings › Privacy & data (8d)", () => {
  it("shows the day they agreed, in Manila time", () => {
    // 5pm UTC on Nov 13 is 1am Nov 14 in Manila.
    expect(consentLine("2026-11-13T17:00:00Z")).toBe("You agreed to the Privacy Notice on Nov 14, 2026.");
  });

  it("says so when there's no record", () => {
    expect(consentLine(null)).toBe("We don't have a record of your consent yet.");
  });
});
