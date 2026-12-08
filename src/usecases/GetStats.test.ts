import { describe, expect, it } from "vitest";

import {
  createUser,
  createWorkoutPlan,
  createWorkoutSession,
} from "../test/factories.js";
import { GetStats } from "./GetStats.js";

const TODAY = "2026-12-04"; // sexta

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
  const day = plan.workoutDays[0];
  const stats = (from: string, to: string) =>
    new GetStats().execute({ userId: user.id, from, to, today: TODAY });
  return { plan, day, stats };
}

const done = (start: string, mins = 60) => ({
  startedAt: new Date(start),
  completedAt: new Date(new Date(start).getTime() + mins * 60_000),
});

describe("GetStats (spec 04)", () => {
  it("critérios 10/11: filtra por data local da sessão", async () => {
    const { plan, stats } = await setup();
    const [a, b] = plan.workoutDays;
    await createWorkoutSession(a.id, done("2026-11-30T23:00:00Z"));
    await createWorkoutSession(b.id, done("2026-12-01T02:00:00Z")); // 30/11 BRT

    const r = await stats("2026-11-30", "2026-11-30");
    expect(r.completedWorkoutsCount).toBe(2);
    expect(r.consistencyByDay["2026-11-30"].workoutDayCompleted).toBe(true);

    const r2 = await stats("2026-12-01", "2026-12-01");
    expect(r2.completedWorkoutsCount).toBe(0);
  });

  it("critério 12: tempo total em segundos", async () => {
    const { day, stats } = await setup();
    await createWorkoutSession(day.id, done("2026-12-01T15:00:00Z", 45));
    const r = await stats("2026-12-01", "2026-12-01");
    expect(r.totalTimeInSeconds).toBe(2700);
  });

  it("critério 15: streak não começa no fim do mês (to futuro)", async () => {
    const { plan, stats } = await setup();
    const d = (w: string) => plan.workoutDays.find((x) => x.weekDay === w)!;
    await createWorkoutSession(d("TUESDAY").id, done("2026-12-01T15:00:00Z"));
    await createWorkoutSession(d("WEDNESDAY").id, done("2026-12-02T15:00:00Z"));
    await createWorkoutSession(d("THURSDAY").id, done("2026-12-03T15:00:00Z"));
    const r = await stats("2026-10-01", "2026-12-31");
    expect(r.workoutStreak).toBe(3);
  });
});
