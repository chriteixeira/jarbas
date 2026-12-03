import { describe, expect, it } from "vitest";
import { DATE_WIDTH, formatDate, formatTime } from "./date.js";

describe("formatDate", () => {
  it("shows dd/MM/yy and the 24 hour clock", () => {
    expect(formatDate("2026-11-24T14:30:00.000Z", "UTC")).toBe("24/11/26 14:30");
  });

  it("always shows the year, whatever the year is", () => {
    expect(formatDate("2025-11-24T14:30:00.000Z", "UTC")).toBe("24/11/25 14:30");
    expect(formatDate("2031-02-03T04:05:00.000Z", "UTC")).toBe("03/02/31 04:05");
    expect(formatDate("2000-01-01T00:00:00.000Z", "UTC")).toBe("01/01/00 00:00");
  });

  it("pads the day, month, year, hour, and minute with zeros", () => {
    expect(formatDate("2026-03-04T05:06:00.000Z", "UTC")).toBe("04/03/26 05:06");
    expect(formatDate("2026-01-09T00:00:00.000Z", "UTC")).toBe("09/01/26 00:00");
  });

  it("is always 14 characters", () => {
    for (const iso of ["2026-11-24T14:30:00.000Z", "2025-01-02T03:04:00.000Z", "2009-09-09T09:09:00.000Z", "garbage"]) {
      expect(formatDate(iso, "UTC")).toHaveLength(DATE_WIDTH);
    }
    expect(DATE_WIDTH).toBe(14);
  });

  it("converts to the given time zone, across midnight", () => {
    // 02:30 UTC is 23:30 the day before in Sao Paulo (UTC-3).
    expect(formatDate("2026-11-24T02:30:00.000Z", "UTC")).toBe("24/11/26 02:30");
    expect(formatDate("2026-11-24T02:30:00.000Z", "America/Sao_Paulo")).toBe("23/11/26 23:30");
  });

  it("converts to the given time zone, across New Year, and shows the year of that zone", () => {
    const iso = "2026-01-01T01:00:00.000Z";
    expect(formatDate(iso, "UTC")).toBe("01/01/26 01:00");
    expect(formatDate(iso, "America/Sao_Paulo")).toBe("31/12/25 22:00");
  });

  it("uses the system zone when none is given", () => {
    expect(formatDate("2026-11-24T14:30:00.000Z")).toMatch(/^\d{2}\/\d{2}\/\d{2} \d{2}:\d{2}$/);
  });

  it("gives 14 spaces, and never throws, for an unparseable date or zone", () => {
    const blank = " ".repeat(14);
    expect(formatDate("not a date", "UTC")).toBe(blank);
    expect(formatDate("", "UTC")).toBe(blank);
    expect(formatDate("2026-11-24T14:30:00.000Z", "Not/AZone")).toBe(blank);
  });
});

describe("formatTime", () => {
  it("is the time of day as HH:mm in the given zone, zero padded", () => {
    expect(formatTime("2026-11-24T02:05:00.000Z", "UTC")).toBe("02:05");
    expect(formatTime("2026-11-24T02:05:00.000Z", "America/Sao_Paulo")).toBe("23:05");
  });

  it("is empty, and never throws, for an unparseable moment or zone", () => {
    expect(formatTime("not a date", "UTC")).toBe("");
    expect(formatTime("2026-11-24T14:30:00.000Z", "Not/AZone")).toBe("");
  });
});
