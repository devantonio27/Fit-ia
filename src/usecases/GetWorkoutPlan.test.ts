import { describe, expect, it } from "vitest";

import { NotFoundError } from "../errors/index.js";
import { createUser, createWorkoutPlan } from "../test/factories.js";
import { GetWorkoutPlan } from "./GetWorkoutPlan.js";

describe("GetWorkoutPlan (use case)", () => {
  it("retorna o plano do usuário com os 7 dias e a contagem de exercícios", async () => {
    const user = await createUser();
    const plan = await createWorkoutPlan(user.id);

    const result = await new GetWorkoutPlan().execute({
      userId: user.id,
      workoutPlanId: plan.id,
    });

    expect(result.id).toBe(plan.id);
    expect(result.workoutDays).toHaveLength(7);
    const sunday = result.workoutDays.find((d) => d.weekDay === "SUNDAY");
    const monday = result.workoutDays.find((d) => d.weekDay === "MONDAY");
    expect(sunday).toMatchObject({ isRest: true, exercisesCount: 0 });
    expect(monday).toMatchObject({ isRest: false, exercisesCount: 3 });
  });

  it("lança NotFoundError quando o plano pertence a outro usuário", async () => {
    const owner = await createUser();
    const intruder = await createUser();
    const plan = await createWorkoutPlan(owner.id);

    await expect(
      new GetWorkoutPlan().execute({
        userId: intruder.id,
        workoutPlanId: plan.id,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
