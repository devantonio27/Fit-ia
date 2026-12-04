import { afterEach, describe, expect, it, vi } from "vitest";

import { SessionAlreadyStartedError } from "../errors/index.js";
import { prisma } from "../lib/db.js";
import {
  createUser,
  createWorkoutPlan,
  createWorkoutSession,
} from "../test/factories.js";
import { StartWorkoutSession } from "./StartWorkoutSession.js";

async function setup() {
  const user = await createUser();
  const plan = await createWorkoutPlan(user.id);
  const day = (w: string) => plan.workoutDays.find((d) => d.weekDay === w)!;
  const start = (dayId: string) =>
    new StartWorkoutSession().execute({
      userId: user.id,
      workoutPlanId: plan.id,
      workoutDayId: dayId,
    });
  return { user, plan, day, start };
}

const dateOf = async (id: string) =>
  (
    await prisma.workoutSession.findUniqueOrThrow({ where: { id } })
  ).sessionDate
    .toISOString()
    .slice(0, 10);

describe("StartWorkoutSession (spec 03)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("critério 1/2: sessões de datas anteriores (concluída ou em aberto) não bloqueiam", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-30T15:00:00Z") });
    const { day, start } = await setup();
    const monday = day("MONDAY");
    await createWorkoutSession(monday.id, {
      startedAt: new Date("2026-11-23T15:00:00Z"),
      completedAt: new Date("2026-11-23T16:00:00Z"),
    });
    const res = await start(monday.id);
    expect(await dateOf(res.userWorkoutSessionId)).toBe("2026-11-30");
    const sessions = await prisma.workoutSession.count({
      where: { workoutDayId: monday.id },
    });
    expect(sessions).toBe(2);
  });

  it("critério 3: mesma data -> 409 sem criar nova", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-30T15:00:00Z") });
    const { day, start } = await setup();
    await start(day("MONDAY").id);
    await expect(start(day("MONDAY").id)).rejects.toBeInstanceOf(
      SessionAlreadyStartedError,
    );
    expect(await prisma.workoutSession.count()).toBe(1);
  });

  it("critérios 4/5: pode treinar dia de outro weekday e dois dias na mesma data", async () => {
    // 2026-12-02 é quarta
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-02T15:00:00Z") });
    const { day, start } = await setup();
    const a = await start(day("MONDAY").id);
    const b = await start(day("WEDNESDAY").id);
    expect(await dateOf(a.userWorkoutSessionId)).toBe("2026-12-02");
    expect(await dateOf(b.userWorkoutSessionId)).toBe("2026-12-02");
  });

  it("critério 6: 23:30 em São Paulo grava a data de São Paulo", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-05T02:30:00Z") });
    const { day, start } = await setup();
    const res = await start(day("FRIDAY").id);
    expect(await dateOf(res.userWorkoutSessionId)).toBe("2026-12-04");
  });

  it("critério 7: requisições simultâneas -> uma sessão, a outra 409 (nunca 500)", async () => {
    const { day, start } = await setup();
    const results = await Promise.allSettled([
      start(day("MONDAY").id),
      start(day("MONDAY").id),
      start(day("MONDAY").id),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(SessionAlreadyStartedError);
    }
    expect(await prisma.workoutSession.count()).toBe(1);
  });
});
