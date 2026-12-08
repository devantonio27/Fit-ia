import { describe, expect, it } from "vitest";

import {
  createUser,
  createWorkoutPlan,
  createWorkoutSession,
} from "../test/factories.js";
import { GetWorkoutDay } from "./GetWorkoutDay.js";

describe("GetWorkoutDay (spec 03, critério 11)", () => {
  it("cada sessão traz `date` local; mais recente primeiro", async () => {
    const user = await createUser();
    const plan = await createWorkoutPlan(user.id);
    const day = plan.workoutDays[0];
    await createWorkoutSession(day.id, {
      startedAt: new Date("2026-11-23T15:00:00Z"),
    });
    await createWorkoutSession(day.id, {
      startedAt: new Date("2026-11-30T15:00:00Z"),
    });
    // 22:30 BRT de 04/12 = 01:30Z de 05/12
    await createWorkoutSession(day.id, {
      startedAt: new Date("2026-12-05T01:30:00Z"),
      completedAt: new Date("2026-12-05T02:30:00Z"),
    });

    const res = await new GetWorkoutDay().execute({
      userId: user.id,
      workoutPlanId: plan.id,
      workoutDayId: day.id,
    });

    expect(res.sessions.map((s) => s.date)).toEqual([
      "2026-12-04",
      "2026-11-30",
      "2026-11-23",
    ]);
    expect(res.sessions[0].startedAt).toBe("2026-12-04");
    expect(res.sessions[0].completedAt).toBe("2026-12-04");
  });
});
