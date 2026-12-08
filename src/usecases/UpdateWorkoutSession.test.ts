import { describe, expect, it } from "vitest";

import { prisma } from "../lib/db.js";
import {
  createUser,
  createWorkoutPlan,
  createWorkoutSession,
} from "../test/factories.js";
import { UpdateWorkoutSession } from "./UpdateWorkoutSession.js";

async function setup(
  started: string,
  completed: string | null = null,
) {
  const user = await createUser();
  const plan = await createWorkoutPlan(user.id);
  const day = plan.workoutDays[0];
  const session = await createWorkoutSession(day.id, {
    startedAt: new Date(started),
    completedAt: completed ? new Date(completed) : null,
  });
  const complete = (completedAt: string) =>
    new UpdateWorkoutSession().execute({
      userId: user.id,
      workoutPlanId: plan.id,
      workoutDayId: day.id,
      sessionId: session.id,
      completedAt,
    });
  return { session, complete };
}

describe("UpdateWorkoutSession (spec 03)", () => {
  it("critério 8: conclui sessão em andamento", async () => {
    const { session, complete } = await setup("2026-12-04T15:00:00Z");
    const res = await complete("2026-12-04T16:00:00.000Z");
    expect(res.completedAt).toBe("2026-12-04T16:00:00.000Z");
    const db = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    expect(db.completedAt?.toISOString()).toBe("2026-12-04T16:00:00.000Z");
  });

  it("critério 9: já concluída mantém o completedAt original", async () => {
    const { session, complete } = await setup(
      "2026-12-04T15:00:00Z",
      "2026-12-04T16:00:00Z",
    );
    const res = await complete("2026-12-04T20:00:00.000Z");
    expect(res.completedAt).toBe("2026-12-04T16:00:00.000Z");
    const db = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    expect(db.completedAt?.toISOString()).toBe("2026-12-04T16:00:00.000Z");
  });

  it("critério 10: sessão que atravessa a meia-noite mantém sessionDate do início", async () => {
    // 23:50 BRT de 03/12 = 02:50Z de 04/12; conclui 00:20 BRT = 03:20Z
    const { session, complete } = await setup("2026-12-04T02:50:00Z");
    await complete("2026-12-04T03:20:00.000Z");
    const db = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    expect(db.completedAt).not.toBeNull();
    expect(db.sessionDate.toISOString().slice(0, 10)).toBe("2026-12-03");
  });
});
