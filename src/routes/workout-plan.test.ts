import { randomUUID } from "node:crypto";

import type { FastifyInstance } from "fastify";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { authenticateAs, buildTestApp } from "../test/app.js";
import { createUser, createWorkoutPlan } from "../test/factories.js";

describe("GET /workout-plans/:workoutPlanId (rota)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildTestApp();
  });
  afterAll(async () => {
    await app.close();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("401 sem sessão", async () => {
    authenticateAs(null);
    const res = await app.inject({
      method: "GET",
      url: `/workout-plans/${randomUUID()}`,
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("200 com o plano do usuário autenticado", async () => {
    const user = await createUser();
    const plan = await createWorkoutPlan(user.id);
    authenticateAs(user);

    const res = await app.inject({
      method: "GET",
      url: `/workout-plans/${plan.id}`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.id).toBe(plan.id);
    expect(body.workoutDays).toHaveLength(7);
  });

  it("404 ao acessar plano de outro usuário", async () => {
    const owner = await createUser();
    const intruder = await createUser();
    const plan = await createWorkoutPlan(owner.id);
    authenticateAs(intruder);

    const res = await app.inject({
      method: "GET",
      url: `/workout-plans/${plan.id}`,
    });

    expect(res.statusCode).toBe(404);
  });
});
