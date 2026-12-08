import { afterEach, describe, expect, it } from "vitest";

import {
  createUser,
  createWorkoutPlan,
  createWorkoutSession,
} from "../test/factories.js";
import { GetHomeData } from "./GetHomeData.js";

// Complementa GetHomeData.test.ts (spec 04): bordas BRT x UTC, virada de semana/mês/ano,
// escopo de plano/usuário, R5 da spec 03, streak (E2) e independência do TZ do processo (crit. 9).
// Plano: seg–sex treino, sáb/dom descanso.

const WEEK = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
] as const;

const done = (start: string, mins = 60) => ({
  startedAt: new Date(start),
  completedAt: new Date(new Date(start).getTime() + mins * 60_000),
});

async function setup(userId?: string) {
  const user = userId ? { id: userId } : await createUser();
  const plan = await createWorkoutPlan(user.id, {
    days: WEEK.map((weekDay) => ({
      weekDay,
      isRest: weekDay === "SATURDAY" || weekDay === "SUNDAY",
    })),
  });
  const day = (w: string) => plan.workoutDays.find((d) => d.weekDay === w)!;
  const home = (date: string) =>
    new GetHomeData().execute({ userId: user.id, date });
  return { user, plan, day, home };
}

const ORIGINAL_TZ = process.env.TZ;

describe("GetHomeData — consistência: bordas de fuso e calendário", () => {
  it.each([
    ["21:00 BRT (00:00Z)", "2026-12-05T00:00:00Z", "2026-12-04"],
    ["23:59 BRT (02:59Z)", "2026-12-05T02:59:00Z", "2026-12-04"],
    ["00:00 BRT (03:00Z)", "2026-12-05T03:00:00Z", "2026-12-05"],
    ["20:59 BRT (23:59Z)", "2026-12-04T23:59:00Z", "2026-12-04"],
  ])("sessão concluída iniciada %s conta em %s", async (_, start, expected) => {
    const { day, home } = await setup();
    await createWorkoutSession(day("FRIDAY").id, done(start));
    const r = await home("2026-12-04");
    for (const [key, value] of Object.entries(r.consistencyByDay)) {
      expect(value.workoutDayCompleted, key).toBe(key === expected);
    }
  });

  it("virada de semana: domingo 22:00 BRT (segunda em UTC) conta no domingo da semana corrente, não na próxima", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("SUNDAY").id, done("2026-12-07T01:00:00Z"));

    const thisWeek = await home("2026-12-06"); // domingo
    expect(thisWeek.consistencyByDay["2026-12-06"].workoutDayCompleted).toBe(
      true,
    );

    const nextWeek = await home("2026-12-07"); // segunda
    expect(Object.keys(nextWeek.consistencyByDay)[0]).toBe("2026-12-07");
    expect(
      Object.values(nextWeek.consistencyByDay).some((d) => d.workoutDayStarted),
    ).toBe(false);
  });

  it("critério 19 (API): hoje domingo com treino concluído -> última chave (domingo) concluída", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("SUNDAY").id, done("2026-12-06T13:00:00Z"));
    const r = await home("2026-12-06");
    const keys = Object.keys(r.consistencyByDay);
    expect(keys[6]).toBe("2026-12-06");
    expect(r.consistencyByDay[keys[6]].workoutDayCompleted).toBe(true);
  });

  it("virada de ano: 31/12 22:00 BRT (01/01 UTC) conta em 31/12; semana 28/12..03/01", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2027-01-01T01:00:00Z"),
    );
    const r = await home("2027-01-01");
    expect(Object.keys(r.consistencyByDay)).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
    expect(r.consistencyByDay["2026-12-31"].workoutDayCompleted).toBe(true);
    expect(r.consistencyByDay["2027-01-01"].workoutDayStarted).toBe(false);
    expect(r.todayWorkoutDay?.weekDay).toBe("FRIDAY");
  });

  it("virada de mês: 30/11 22:00 BRT (01/12 UTC) conta em 30/11", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("MONDAY").id, done("2026-12-01T01:00:00Z"));
    const r = await home("2026-12-02");
    expect(r.consistencyByDay["2026-11-30"].workoutDayCompleted).toBe(true);
    expect(r.consistencyByDay["2026-12-01"].workoutDayStarted).toBe(false);
  });

  it("R5 (spec 03): sessão abandonada = iniciado e não concluído", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("TUESDAY").id, {
      startedAt: new Date("2026-12-01T15:00:00Z"),
    });
    const r = await home("2026-12-04");
    expect(r.consistencyByDay["2026-12-01"]).toEqual({
      workoutDayStarted: true,
      workoutDayCompleted: false,
    });
  });

  it("duas sessões na mesma data (dias diferentes do plano, uma abandonada) -> concluído", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("MONDAY").id, {
      startedAt: new Date("2026-12-02T12:00:00Z"),
    });
    await createWorkoutSession(
      day("WEDNESDAY").id,
      done("2026-12-02T15:00:00Z"),
    );
    const r = await home("2026-12-04");
    expect(r.consistencyByDay["2026-12-02"].workoutDayCompleted).toBe(true);
  });

  it("escopo: com plano ativo, sessões de outro usuário e do meu plano antigo (inativo) não entram", async () => {
    const { user, home } = await setup();
    const oldPlan = await createWorkoutPlan(user.id, { isActive: false });
    await createWorkoutSession(
      oldPlan.workoutDays[0].id,
      done("2026-12-01T15:00:00Z"),
    );
    const other = await createUser();
    const otherPlan = await createWorkoutPlan(other.id);
    await createWorkoutSession(
      otherPlan.workoutDays[0].id,
      done("2026-12-02T15:00:00Z"),
    );
    const r = await home("2026-12-04");
    expect(
      Object.values(r.consistencyByDay).every((d) => !d.workoutDayStarted),
    ).toBe(true);
    expect(r.workoutStreak).toBe(0);
  });

  it("critério 8 + E1: sem plano ativo (só plano inativo) -> 7 chaves false, sem todayWorkoutDay", async () => {
    const user = await createUser();
    const old = await createWorkoutPlan(user.id, { isActive: false });
    await createWorkoutSession(
      old.workoutDays[4].id,
      done("2026-12-04T15:00:00Z"),
    );
    const r = await new GetHomeData().execute({
      userId: user.id,
      date: "2026-12-04",
    });
    expect(Object.keys(r.consistencyByDay)).toHaveLength(7);
    expect(
      Object.values(r.consistencyByDay).every((d) => !d.workoutDayStarted),
    ).toBe(true);
    expect(r.activeWorkoutPlanId).toBeUndefined();
    expect(r.todayWorkoutDay).toBeUndefined();
    expect(r.workoutStreak).toBe(0);
  });
});

describe("GetHomeData — streak (spec 04 R5/E2; Home conta dia de descanso)", () => {
  it("E2 + fuso: treino de quinta às 22:30 BRT (sexta em UTC) mantém streak 3 na sexta sem treino", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-01T15:00:00Z"));
    await createWorkoutSession(
      day("WEDNESDAY").id,
      done("2026-12-02T15:00:00Z"),
    );
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2026-12-04T01:30:00Z"),
    );
    expect((await home("2026-12-04")).workoutStreak).toBe(3);
  });

  it("critério 14 com fuso: treino de hoje às 22:00 BRT soma +1 (4) e não vira treino de amanhã", async () => {
    const { day, home } = await setup();
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) {
      await createWorkoutSession(
        day(
          d === "2026-12-01"
            ? "TUESDAY"
            : d === "2026-12-02"
              ? "WEDNESDAY"
              : "THURSDAY",
        ).id,
        done(`${d}T15:00:00Z`),
      );
    }
    await createWorkoutSession(day("FRIDAY").id, done("2026-12-05T01:00:00Z"));
    expect((await home("2026-12-04")).workoutStreak).toBe(4);
    // sábado (descanso) consultado como hoje: sexta concluída continua contando
    expect((await home("2026-12-05")).workoutStreak).toBe(5);
  });

  it("virada de semana: segunda sem treino ainda, qui+sex concluídos e fim de semana de descanso -> 4 (descanso conta na Home)", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2026-12-03T15:00:00Z"),
    );
    await createWorkoutSession(day("FRIDAY").id, done("2026-12-04T15:00:00Z"));
    expect((await home("2026-12-07")).workoutStreak).toBe(4);
  });

  it("virada de ano: hoje 01/01/2027 sem treino; 29, 30 e 31/12 concluídos -> 3", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-29T15:00:00Z"));
    await createWorkoutSession(
      day("WEDNESDAY").id,
      done("2026-12-30T15:00:00Z"),
    );
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2027-01-01T01:30:00Z"),
    ); // 31/12 22:30 BRT
    expect((await home("2027-01-01")).workoutStreak).toBe(3);
  });

  it("sessão só iniciada (abandonada) não conta no streak", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(
      day("WEDNESDAY").id,
      done("2026-12-02T15:00:00Z"),
    );
    await createWorkoutSession(day("THURSDAY").id, {
      startedAt: new Date("2026-12-03T15:00:00Z"),
    });
    expect((await home("2026-12-04")).workoutStreak).toBe(0);
  });

  it("R5: treino feito em outro dia do plano conta para a data em que foi feito", async () => {
    const { day, home } = await setup();
    // quinta usou o treino de segunda
    await createWorkoutSession(day("MONDAY").id, done("2026-12-03T15:00:00Z"));
    expect((await home("2026-12-04")).workoutStreak).toBe(1);
  });
});

describe("critério 9: TZ do processo não altera o resultado", () => {
  afterEach(() => {
    if (ORIGINAL_TZ === undefined) delete process.env.TZ;
    else process.env.TZ = ORIGINAL_TZ;
  });

  it("home idêntica com TZ=UTC, America/Sao_Paulo, Asia/Tokyo e America/Manaus", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-01T15:00:00Z"));
    await createWorkoutSession(
      day("WEDNESDAY").id,
      done("2026-12-03T02:30:00Z"),
    ); // qua 23:30 BRT
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2026-12-04T01:30:00Z"),
    ); // qui 22:30 BRT
    await createWorkoutSession(day("FRIDAY").id, {
      startedAt: new Date("2026-12-05T03:10:00Z"),
    }); // sáb 00:10 BRT

    const results: unknown[] = [];
    for (const tz of [
      "UTC",
      "America/Sao_Paulo",
      "Asia/Tokyo",
      "America/Manaus",
    ]) {
      process.env.TZ = tz;
      // sanity: o processo realmente mudou de fuso
      const h = new Date("2026-12-04T12:00:00Z").getHours();
      expect(h, tz).toBe(
        {
          UTC: 12,
          "America/Sao_Paulo": 9,
          "Asia/Tokyo": 21,
          "America/Manaus": 8,
        }[tz],
      );
      results.push(await home("2026-12-04"));
    }
    for (const r of results) expect(r).toEqual(results[0]);
    const first = results[0] as Awaited<ReturnType<typeof home>>;
    expect(first.workoutStreak).toBe(3);
    expect(first.consistencyByDay["2026-12-05"]).toEqual({
      workoutDayStarted: true,
      workoutDayCompleted: false,
    });
  });
});
