import { describe, expect, it } from "vitest";

import {
  createUser,
  createWorkoutPlan,
  createWorkoutSession,
} from "../test/factories.js";
import { GetHomeData } from "./GetHomeData.js";

// 2026-12-04 é sexta-feira. Plano padrão: seg-sáb treino, domingo descanso.
const done = (start: string, mins = 60) => ({
  startedAt: new Date(start),
  completedAt: new Date(new Date(start).getTime() + mins * 60_000),
});

async function setup() {
  const user = await createUser();
  const plan = await createWorkoutPlan(user.id, {
    days: (
      [
        "MONDAY",
        "TUESDAY",
        "WEDNESDAY",
        "THURSDAY",
        "FRIDAY",
        "SATURDAY",
        "SUNDAY",
      ] as const
    ).map((weekDay) => ({
      weekDay,
      isRest: weekDay === "SATURDAY" || weekDay === "SUNDAY",
    })),
  });
  const day = (w: string) => plan.workoutDays.find((d) => d.weekDay === w)!;
  const home = (date: string) =>
    new GetHomeData().execute({ userId: user.id, date });
  return { user, plan, day, home };
}

describe("GetHomeData (spec 04)", () => {
  it("critérios 1-4 e 7: semana seg->dom e treino do dia da semana local", async () => {
    const { home } = await setup();
    const r = await home("2026-12-04");
    expect(Object.keys(r.consistencyByDay)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(r.todayWorkoutDay?.weekDay).toBe("FRIDAY");
    expect(Object.keys((await home("2026-12-06")).consistencyByDay)[0]).toBe(
      "2026-11-30",
    );
    expect(Object.keys((await home("2026-11-30")).consistencyByDay)[6]).toBe(
      "2026-12-06",
    );
    const ny = Object.keys((await home("2026-12-30")).consistencyByDay);
    expect([ny[0], ny[6]]).toEqual(["2026-12-28", "2027-01-03"]);
  });

  it("critérios 5-6: sessão às 22:30 BRT conta na sexta; 00:10 BRT conta no sábado", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("FRIDAY").id, done("2026-12-05T01:30:00Z"));
    let r = await home("2026-12-04");
    expect(r.consistencyByDay["2026-12-04"].workoutDayCompleted).toBe(true);
    expect(r.consistencyByDay["2026-12-05"].workoutDayCompleted).toBe(false);

    await createWorkoutSession(day("SATURDAY").id, {
      startedAt: new Date("2026-12-05T03:10:00Z"),
    });
    r = await home("2026-12-04");
    expect(r.consistencyByDay["2026-12-05"].workoutDayStarted).toBe(true);
  });

  it("critério 8: sem plano ativo -> 7 chaves false, streak 0, sem dados de outro usuário", async () => {
    const other = await createUser();
    const otherPlan = await createWorkoutPlan(other.id);
    await createWorkoutSession(
      otherPlan.workoutDays[4].id,
      done("2026-12-04T15:00:00Z"),
    );
    const me = await createUser();
    const r = await new GetHomeData().execute({
      userId: me.id,
      date: "2026-12-04",
    });
    expect(Object.values(r.consistencyByDay)).toHaveLength(7);
    expect(
      Object.values(r.consistencyByDay).every(
        (d) => !d.workoutDayCompleted && !d.workoutDayStarted,
      ),
    ).toBe(true);
    expect(r.workoutStreak).toBe(0);
  });

  it("critérios 13/14/16: streak não zera antes do treino de hoje; hoje concluído soma", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-01T15:00:00Z"));
    await createWorkoutSession(day("WEDNESDAY").id, done("2026-12-02T15:00:00Z"));
    await createWorkoutSession(day("THURSDAY").id, done("2026-12-03T15:00:00Z"));
    expect((await home("2026-12-04")).workoutStreak).toBe(3);

    await createWorkoutSession(day("FRIDAY").id, done("2026-12-05T01:00:00Z"));
    expect((await home("2026-12-04")).workoutStreak).toBe(4);
  });

  it("critério 16: falta no meio quebra o streak", async () => {
    const { day, home } = await setup();
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-01T15:00:00Z"));
    await createWorkoutSession(day("THURSDAY").id, done("2026-12-03T15:00:00Z"));
    expect((await home("2026-12-04")).workoutStreak).toBe(1);
  });
});
