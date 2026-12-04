import { describe, expect, it } from "vitest";

import { toLocalDate, weekDayOf, weekRange } from "./dates.js";

describe("dates (fuso America/Sao_Paulo, semana seg->dom)", () => {
  it("weekRange: sexta, domingo, segunda e virada de ano (critérios 04.1-04.4)", () => {
    const nov30 = [
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ];
    expect(weekRange("2026-12-04")).toEqual(nov30);
    expect(weekRange("2026-12-06")).toEqual(nov30);
    expect(weekRange("2026-11-30")).toEqual(nov30);
    const w = weekRange("2026-12-30");
    expect(w[0]).toBe("2026-12-28");
    expect(w[6]).toBe("2027-01-03");
  });

  it("toLocalDate usa o fuso do app, não UTC", () => {
    // sexta 22:30 BRT = sábado 01:30 UTC
    expect(toLocalDate(new Date("2026-12-05T01:30:00Z"))).toBe("2026-12-04");
    // sábado 00:10 BRT
    expect(toLocalDate(new Date("2026-12-05T03:10:00Z"))).toBe("2026-12-05");
  });

  it("weekDayOf", () => {
    expect(weekDayOf("2026-12-04")).toBe("FRIDAY");
    expect(weekDayOf("2026-12-06")).toBe("SUNDAY");
  });
});
