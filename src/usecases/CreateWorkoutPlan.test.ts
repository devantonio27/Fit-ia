import { describe, expect, it } from "vitest";

import { prisma } from "../lib/db.js";
import {
  buildWorkoutPlanInput,
  createUser,
  createWorkoutPlan,
} from "../test/factories.js";
import { CreateWorkoutPlan } from "./CreateWorkoutPlan.js";

describe("CreateWorkoutPlan (use case)", () => {
  it("cria o novo plano ativo e desativa o plano ativo anterior do MESMO usuário", async () => {
    const user = await createUser();
    const oldPlan = await createWorkoutPlan(user.id, { isActive: true });

    const created = await new CreateWorkoutPlan().execute({
      userId: user.id,
      ...buildWorkoutPlanInput(),
    });

    const plans = await prisma.workoutPlan.findMany({
      where: { userId: user.id },
    });
    expect(plans).toHaveLength(2);
    expect(plans.find((p) => p.id === oldPlan.id)?.isActive).toBe(false);
    expect(plans.find((p) => p.id === created.id)?.isActive).toBe(true);
    expect(created.workoutDays).toHaveLength(7);
  });

  // Bug #02 (backlog): o use case buscava o plano ativo sem filtrar por userId
  // e desativava o plano de OUTRO usuário.
  it("[bug #02] NÃO desativa o plano ativo de outro usuário", async () => {
    const userA = await createUser();
    const userB = await createUser();
    const planA = await createWorkoutPlan(userA.id, { isActive: true });

    await new CreateWorkoutPlan().execute({
      userId: userB.id,
      ...buildWorkoutPlanInput("Plano do B"),
    });

    const planAAfter = await prisma.workoutPlan.findUniqueOrThrow({
      where: { id: planA.id },
    });
    expect(planAAfter.isActive).toBe(true);

    const activeB = await prisma.workoutPlan.findMany({
      where: { userId: userB.id, isActive: true },
    });
    expect(activeB).toHaveLength(1);
  });

  it("[bug #02] com um plano ativo de outro usuário mais antigo, o plano ativo do próprio usuário é o desativado", async () => {
    const userA = await createUser();
    const userB = await createUser();
    const planA = await createWorkoutPlan(userA.id, { isActive: true });
    const planB = await createWorkoutPlan(userB.id, { isActive: true });

    await new CreateWorkoutPlan().execute({
      userId: userB.id,
      ...buildWorkoutPlanInput("Plano novo do B"),
    });

    const [a, b] = await Promise.all([
      prisma.workoutPlan.findUniqueOrThrow({ where: { id: planA.id } }),
      prisma.workoutPlan.findUniqueOrThrow({ where: { id: planB.id } }),
    ]);
    expect(a.isActive).toBe(true);
    expect(b.isActive).toBe(false);
  });
});
