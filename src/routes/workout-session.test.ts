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

import { prisma } from "../lib/db.js";
import { authenticateAs, buildTestApp } from "../test/app.js";
import {
  createUser,
  createWorkoutPlan,
  createWorkoutSession,
} from "../test/factories.js";

// Spec 03 no nível HTTP: códigos de status, `code` do erro, serialização e escopo de usuário.

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp();
});
afterAll(async () => {
  await app.close();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function at(iso: string) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
}

async function setup() {
  const user = await createUser();
  const plan = await createWorkoutPlan(user.id);
  const day = (w: string) => plan.workoutDays.find((d) => d.weekDay === w)!;
  authenticateAs(user);
  return { user, plan, day };
}

const sessionsUrl = (planId: string, dayId: string) =>
  `/workout-plans/${planId}/days/${dayId}/sessions`;

describe("POST /workout-plans/:id/days/:dayId/sessions (spec 03)", () => {
  it("401 sem sessão", async () => {
    authenticateAs(null);
    const res = await app.inject({
      method: "POST",
      url: sessionsUrl(randomUUID(), randomUUID()),
    });
    expect(res.statusCode).toBe(401);
  });

  it("critério 1: semana 2 do mesmo dia do plano -> 201 com sessionDate de hoje", async () => {
    at("2026-11-30T15:00:00Z");
    const { plan, day } = await setup();
    const monday = day("MONDAY");
    await createWorkoutSession(monday.id, {
      startedAt: new Date("2026-11-23T15:00:00Z"),
      completedAt: new Date("2026-11-23T16:00:00Z"),
    });

    const res = await app.inject({
      method: "POST",
      url: sessionsUrl(plan.id, monday.id),
    });

    expect(res.statusCode).toBe(201);
    const { userWorkoutSessionId } = res.json();
    const created = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: userWorkoutSessionId },
    });
    expect(created.sessionDate.toISOString().slice(0, 10)).toBe("2026-11-30");
  });

  it("critério 3: segunda tentativa na mesma data -> 409 SESSION_ALREADY_STARTED_ERROR", async () => {
    const { plan, day } = await setup();
    const url = sessionsUrl(plan.id, day("MONDAY").id);
    expect((await app.inject({ method: "POST", url })).statusCode).toBe(201);
    const res = await app.inject({ method: "POST", url });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "SESSION_ALREADY_STARTED_ERROR" });
    expect(await prisma.workoutSession.count()).toBe(1);
  });

  it("critério 7 / clique duplo: requisições HTTP simultâneas -> um 201, demais 409, nenhum 500", async () => {
    const { plan, day } = await setup();
    const url = sessionsUrl(plan.id, day("WEDNESDAY").id);
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => app.inject({ method: "POST", url })),
    );
    const codes = responses.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 409, 409, 409, 409]);
    for (const r of responses.filter((r) => r.statusCode === 409)) {
      expect(r.json().code).toBe("SESSION_ALREADY_STARTED_ERROR");
    }
    expect(await prisma.workoutSession.count()).toBe(1);
  });

  it("escopo: plano de outro usuário -> 404 e nada criado", async () => {
    const owner = await createUser();
    const plan = await createWorkoutPlan(owner.id);
    const intruder = await createUser();
    authenticateAs(intruder);
    const res = await app.inject({
      method: "POST",
      url: sessionsUrl(plan.id, plan.workoutDays[0].id),
    });
    expect(res.statusCode).toBe(404);
    expect(await prisma.workoutSession.count()).toBe(0);
  });

  it("escopo: meu plano + dia de outro usuário -> 404 e nada criado", async () => {
    const { plan } = await setup();
    const other = await createUser();
    const otherPlan = await createWorkoutPlan(other.id);
    const res = await app.inject({
      method: "POST",
      url: sessionsUrl(plan.id, otherPlan.workoutDays[0].id),
    });
    expect(res.statusCode).toBe(404);
    expect(await prisma.workoutSession.count()).toBe(0);
  });
});

describe("PATCH /workout-plans/:id/days/:dayId/sessions/:sessionId (spec 03)", () => {
  const patch = (url: string, completedAt: string) =>
    app.inject({ method: "PATCH", url, payload: { completedAt } });

  it("critério 8: conclui sessão em andamento -> 200 e grava completedAt", async () => {
    const { plan, day } = await setup();
    const s = await createWorkoutSession(day("FRIDAY").id, {
      startedAt: new Date("2026-12-04T15:00:00Z"),
    });
    const res = await patch(
      `${sessionsUrl(plan.id, day("FRIDAY").id)}/${s.id}`,
      "2026-12-04T16:00:00.000Z",
    );
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: s.id,
      completedAt: "2026-12-04T16:00:00.000Z",
    });
  });

  it("critério 9: PATCH repetido (clique duplo) é idempotente -> 200 com o completedAt original", async () => {
    const { plan, day } = await setup();
    const s = await createWorkoutSession(day("FRIDAY").id, {
      startedAt: new Date("2026-12-04T15:00:00Z"),
    });
    const url = `${sessionsUrl(plan.id, day("FRIDAY").id)}/${s.id}`;
    const [r1, r2] = await Promise.all([
      patch(url, "2026-12-04T16:00:00.000Z"),
      patch(url, "2026-12-04T16:00:00.000Z"),
    ]);
    expect([r1.statusCode, r2.statusCode]).toEqual([200, 200]);

    const r3 = await patch(url, "2026-12-04T20:00:00.000Z");
    expect(r3.statusCode).toBe(200);
    expect(r3.json().completedAt).toBe("2026-12-04T16:00:00.000Z");
    const db = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: s.id },
    });
    expect(db.completedAt?.toISOString()).toBe("2026-12-04T16:00:00.000Z");
  });

  it("critério 10 / R7: conclui sessão de ontem (atravessou a meia-noite) -> 200; sessionDate inalterada", async () => {
    const { plan, day } = await setup();
    // 23:50 BRT 03/12 = 02:50Z 04/12
    const s = await createWorkoutSession(day("THURSDAY").id, {
      startedAt: new Date("2026-12-04T02:50:00Z"),
    });
    const res = await patch(
      `${sessionsUrl(plan.id, day("THURSDAY").id)}/${s.id}`,
      "2026-12-04T03:20:00.000Z",
    );
    expect(res.statusCode).toBe(200);
    const db = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: s.id },
    });
    expect(db.sessionDate.toISOString().slice(0, 10)).toBe("2026-12-03");
  });

  it("escopo: sessão de outro usuário -> 404 e não é alterada", async () => {
    const owner = await createUser();
    const plan = await createWorkoutPlan(owner.id);
    const s = await createWorkoutSession(plan.workoutDays[0].id, {
      startedAt: new Date("2026-12-04T15:00:00Z"),
    });
    authenticateAs(await createUser());
    const res = await patch(
      `${sessionsUrl(plan.id, plan.workoutDays[0].id)}/${s.id}`,
      "2026-12-04T16:00:00.000Z",
    );
    expect(res.statusCode).toBe(404);
    const db = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: s.id },
    });
    expect(db.completedAt).toBeNull();
  });

  it("escopo: sessão de outro usuário passada com o MEU plano/dia na URL -> 404 e não é alterada", async () => {
    const { plan, day } = await setup();
    const other = await createUser();
    const otherPlan = await createWorkoutPlan(other.id);
    const foreign = await createWorkoutSession(otherPlan.workoutDays[0].id, {
      startedAt: new Date("2026-12-04T15:00:00Z"),
    });
    const res = await patch(
      `${sessionsUrl(plan.id, day("MONDAY").id)}/${foreign.id}`,
      "2026-12-04T16:00:00.000Z",
    );
    expect(res.statusCode).toBe(404);
    const db = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: foreign.id },
    });
    expect(db.completedAt).toBeNull();
  });

  it("escopo: sessão de outro dia do meu plano -> 404", async () => {
    const { plan, day } = await setup();
    const s = await createWorkoutSession(day("TUESDAY").id, {
      startedAt: new Date("2026-12-01T15:00:00Z"),
    });
    const res = await patch(
      `${sessionsUrl(plan.id, day("MONDAY").id)}/${s.id}`,
      "2026-12-01T16:00:00.000Z",
    );
    expect(res.statusCode).toBe(404);
  });

  it("400 para completedAt inválido", async () => {
    const { plan, day } = await setup();
    const s = await createWorkoutSession(day("MONDAY").id);
    const res = await patch(
      `${sessionsUrl(plan.id, day("MONDAY").id)}/${s.id}`,
      "ontem",
    );
    expect(res.statusCode).toBe(400);
  });
});

describe("GET /workout-plans/:id/days/:dayId (spec 03, critério 11)", () => {
  it("200: cada sessão serializada com `date` local (YYYY-MM-DD), mais recente primeiro", async () => {
    const { plan, day } = await setup();
    const friday = day("FRIDAY");
    await createWorkoutSession(friday.id, {
      startedAt: new Date("2026-11-20T15:00:00Z"),
      completedAt: new Date("2026-11-20T16:00:00Z"),
    });
    await createWorkoutSession(friday.id, {
      startedAt: new Date("2026-11-27T15:00:00Z"),
    });
    // 23:50 BRT 04/12 -> concluída 00:20 BRT 05/12
    await createWorkoutSession(friday.id, {
      startedAt: new Date("2026-12-05T02:50:00Z"),
      completedAt: new Date("2026-12-05T03:20:00Z"),
    });

    const res = await app.inject({
      method: "GET",
      url: `/workout-plans/${plan.id}/days/${friday.id}`,
    });

    expect(res.statusCode).toBe(200);
    const sessions = res.json().sessions;
    expect(sessions.map((s: { date: string }) => s.date)).toEqual([
      "2026-12-04",
      "2026-11-27",
      "2026-11-20",
    ]);
    expect(sessions[0]).toMatchObject({
      date: "2026-12-04",
      startedAt: "2026-12-04",
      completedAt: "2026-12-05", // concluída depois da meia-noite local
    });
    expect(sessions[1].completedAt).toBeUndefined();
  });

  it("escopo: dia de outro usuário -> 404", async () => {
    const owner = await createUser();
    const plan = await createWorkoutPlan(owner.id);
    authenticateAs(await createUser());
    const res = await app.inject({
      method: "GET",
      url: `/workout-plans/${plan.id}/days/${plan.workoutDays[0].id}`,
    });
    expect(res.statusCode).toBe(404);
  });

  it("escopo: meu plano + dia de outro plano -> 404", async () => {
    const { plan } = await setup();
    const other = await createUser();
    const otherPlan = await createWorkoutPlan(other.id);
    const res = await app.inject({
      method: "GET",
      url: `/workout-plans/${plan.id}/days/${otherPlan.workoutDays[0].id}`,
    });
    expect(res.statusCode).toBe(404);
  });
});
