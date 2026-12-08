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

import { NotFoundError } from "../errors/index.js";
import { authenticateAs, buildTestApp } from "../test/app.js";
import {
  createUser,
  createWorkoutPlan,
  createWorkoutSession,
} from "../test/factories.js";
import { GetStats } from "./GetStats.js";

// Complementa GetStats.test.ts (spec 04): bordas de from/to, R5 da spec 03,
// streak E3 com "hoje" real (relógio) e rotas /stats e /home/home/:date.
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

async function setup() {
  const user = await createUser();
  const plan = await createWorkoutPlan(user.id, {
    days: WEEK.map((weekDay) => ({
      weekDay,
      isRest: weekDay === "SATURDAY" || weekDay === "SUNDAY",
    })),
  });
  const day = (w: string) => plan.workoutDays.find((d) => d.weekDay === w)!;
  const stats = (from: string, to: string, today = "2026-12-04") =>
    new GetStats().execute({ userId: user.id, from, to, today });
  return { user, plan, day, stats };
}

function at(iso: string) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("GetStats — filtros por data local (R4)", () => {
  it("from inclusivo: 31/10 23:59 BRT (01/11 02:59Z) fica fora; 01/11 00:00 BRT entra", async () => {
    const { day, stats } = await setup();
    await createWorkoutSession(day("FRIDAY").id, done("2026-11-01T02:59:00Z"));
    await createWorkoutSession(day("SUNDAY").id, done("2026-11-01T03:00:00Z"));
    const r = await stats("2026-11-01", "2026-11-30");
    expect(r.completedWorkoutsCount).toBe(1);
    expect(Object.keys(r.consistencyByDay)).toEqual(["2026-11-01"]);
  });

  it("to inclusivo: treino 30/11 23:30 BRT (01/12 UTC) entra em to=2026-11-30", async () => {
    const { day, stats } = await setup();
    await createWorkoutSession(day("MONDAY").id, done("2026-12-01T02:30:00Z"));
    const r = await stats("2026-11-01", "2026-11-30");
    expect(r.completedWorkoutsCount).toBe(1);
    expect(r.consistencyByDay["2026-11-30"].workoutDayCompleted).toBe(true);
  });

  it("virada de ano: 31/12 22:00 BRT conta em 2026, não em 2027", async () => {
    const { day, stats } = await setup();
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2027-01-01T01:00:00Z"),
    );
    expect(
      (await stats("2026-12-31", "2026-12-31", "2027-01-05"))
        .completedWorkoutsCount,
    ).toBe(1);
    expect(
      (await stats("2027-01-01", "2027-01-31", "2027-01-05"))
        .completedWorkoutsCount,
    ).toBe(0);
  });

  it("R5 (spec 03): sessão abandonada conta como iniciada e reduz a taxa de conclusão", async () => {
    const { day, stats } = await setup();
    await createWorkoutSession(day("MONDAY").id, done("2026-11-30T15:00:00Z"));
    await createWorkoutSession(day("TUESDAY").id, {
      startedAt: new Date("2026-12-01T15:00:00Z"),
    });
    const r = await stats("2026-11-30", "2026-12-06");
    expect(r.completedWorkoutsCount).toBe(1);
    expect(r.conclusionRate).toBe(0.5);
    expect(r.consistencyByDay["2026-12-01"]).toEqual({
      workoutDayStarted: true,
      workoutDayCompleted: false,
    });
    expect(r.totalTimeInSeconds).toBe(3600);
  });

  it("critério 12: tempo total de sessão que atravessa a meia-noite = completedAt − startedAt", async () => {
    const { day, stats } = await setup();
    // 23:50 BRT 03/12 -> 00:35 BRT 04/12 = 45 min
    await createWorkoutSession(day("THURSDAY").id, {
      startedAt: new Date("2026-12-04T02:50:00Z"),
      completedAt: new Date("2026-12-04T03:35:00Z"),
    });
    const r = await stats("2026-12-03", "2026-12-03");
    expect(r.totalTimeInSeconds).toBe(2700);
    expect((await stats("2026-12-04", "2026-12-04")).totalTimeInSeconds).toBe(
      0,
    );
  });

  it("escopo: sessões de outro usuário não entram", async () => {
    const { stats } = await setup();
    const other = await createUser();
    const otherPlan = await createWorkoutPlan(other.id);
    await createWorkoutSession(
      otherPlan.workoutDays[0].id,
      done("2026-12-01T15:00:00Z"),
    );
    const r = await stats("2026-12-01", "2026-12-31");
    expect(r.completedWorkoutsCount).toBe(0);
    expect(r.consistencyByDay).toEqual({});
  });

  it("404 sem plano ativo (comportamento mantido)", async () => {
    const user = await createUser();
    await expect(
      new GetStats().execute({
        userId: user.id,
        from: "2026-12-01",
        to: "2026-12-31",
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("GetStats — streak (R5/E3; Stats NÃO conta descanso)", () => {
  it("E3 + E2: hoje sexta sem treino, to = fim do mês -> 3", async () => {
    const { day, stats } = await setup();
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-01T15:00:00Z"));
    await createWorkoutSession(
      day("WEDNESDAY").id,
      done("2026-12-02T15:00:00Z"),
    );
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2026-12-04T01:30:00Z"),
    ); // qui 22:30 BRT
    expect((await stats("2026-10-01", "2026-12-31")).workoutStreak).toBe(3);
  });

  it("hoje concluído às 22:00 BRT soma +1 (4)", async () => {
    const { day, stats } = await setup();
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-01T15:00:00Z"));
    await createWorkoutSession(
      day("WEDNESDAY").id,
      done("2026-12-02T15:00:00Z"),
    );
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2026-12-03T15:00:00Z"),
    );
    await createWorkoutSession(day("FRIDAY").id, done("2026-12-05T01:00:00Z"));
    expect((await stats("2026-10-01", "2026-12-31")).workoutStreak).toBe(4);
  });

  it("falta no meio (02/12) -> 1", async () => {
    const { day, stats } = await setup();
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-01T15:00:00Z"));
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2026-12-03T15:00:00Z"),
    );
    expect((await stats("2026-10-01", "2026-12-31")).workoutStreak).toBe(1);
  });

  it("virada de semana: segunda sem treino, qui+sex concluídos, fim de semana de descanso -> 2 (descanso não soma)", async () => {
    const { day, stats } = await setup();
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2026-12-03T15:00:00Z"),
    );
    await createWorkoutSession(day("FRIDAY").id, done("2026-12-04T15:00:00Z"));
    expect(
      (await stats("2026-10-01", "2026-12-31", "2026-12-07")).workoutStreak,
    ).toBe(2);
  });

  it("virada de mês/ano: hoje 01/01/2027 sem treino; 29, 30 e 31/12 concluídos -> 3", async () => {
    const { day, stats } = await setup();
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-29T15:00:00Z"));
    await createWorkoutSession(
      day("WEDNESDAY").id,
      done("2026-12-30T15:00:00Z"),
    );
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2027-01-01T01:30:00Z"),
    );
    expect(
      (await stats("2026-11-01", "2027-01-31", "2027-01-01")).workoutStreak,
    ).toBe(3);
  });

  it("sem `today` no DTO usa o relógio no fuso do app: sexta 22:30 BRT (sábado UTC) -> hoje é sexta", async () => {
    at("2026-12-05T01:30:00Z");
    const { user, day } = await setup();
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-01T15:00:00Z"));
    await createWorkoutSession(
      day("WEDNESDAY").id,
      done("2026-12-02T15:00:00Z"),
    );
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2026-12-03T15:00:00Z"),
    );
    // Se "hoje" fosse sábado (UTC), sexta sem treino quebraria o streak -> 0.
    const r = await new GetStats().execute({
      userId: user.id,
      from: "2026-10-01",
      to: "2026-12-31",
    });
    expect(r.workoutStreak).toBe(3);
  });
});

describe("rotas GET /stats e GET /home/home/:date (spec 04, relógio real)", () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it("critério 15 via HTTP: /stats?from=2026-10-01&to=2026-12-31 às 10:00 BRT de 04/12 -> streak 3", async () => {
    at("2026-12-04T13:00:00Z");
    const { user, day } = await setup();
    authenticateAs(user);
    await createWorkoutSession(day("TUESDAY").id, done("2026-12-01T15:00:00Z"));
    await createWorkoutSession(
      day("WEDNESDAY").id,
      done("2026-12-02T15:00:00Z"),
    );
    await createWorkoutSession(
      day("THURSDAY").id,
      done("2026-12-03T15:00:00Z"),
    );
    const res = await app.inject({
      method: "GET",
      url: "/stats?from=2026-10-01&to=2026-12-31",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      workoutStreak: 3,
      completedWorkoutsCount: 3,
    });
  });

  it("/stats 404 sem plano ativo e 400 com data inválida", async () => {
    const user = await createUser();
    authenticateAs(user);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/stats?from=2026-10-01&to=2026-12-31",
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/stats?from=01-10-2026&to=2026-12-31",
        })
      ).statusCode,
    ).toBe(400);
  });

  it("critério 1/5 via HTTP: /home/home/2026-12-04 -> 7 chaves seg..dom; treino de 22:30 BRT na sexta", async () => {
    const { user, day } = await setup();
    authenticateAs(user);
    await createWorkoutSession(day("FRIDAY").id, done("2026-12-05T01:30:00Z"));
    const res = await app.inject({
      method: "GET",
      url: "/home/home/2026-12-04",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Object.keys(body.consistencyByDay)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(body.consistencyByDay["2026-12-04"].workoutDayCompleted).toBe(true);
    expect(body.consistencyByDay["2026-12-05"].workoutDayCompleted).toBe(false);
    expect(body.todayWorkoutDay.weekDay).toBe("FRIDAY");
  });

  it("critério 8 via HTTP: usuário sem plano não recebe dados de outro usuário", async () => {
    const other = await createUser();
    const otherPlan = await createWorkoutPlan(other.id);
    await createWorkoutSession(
      otherPlan.workoutDays[4].id,
      done("2026-12-04T15:00:00Z"),
    );
    authenticateAs(await createUser());
    const res = await app.inject({
      method: "GET",
      url: "/home/home/2026-12-04",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.workoutStreak).toBe(0);
    expect(Object.values(body.consistencyByDay)).toHaveLength(7);
    expect(
      Object.values(
        body.consistencyByDay as Record<string, { workoutDayStarted: boolean }>,
      ).every((d) => !d.workoutDayStarted),
    ).toBe(true);
  });

  it("/home 401 sem sessão e 400 com data inválida", async () => {
    authenticateAs(null);
    expect(
      (await app.inject({ method: "GET", url: "/home/home/2026-12-04" }))
        .statusCode,
    ).toBe(401);
    authenticateAs(await createUser());
    expect(
      (await app.inject({ method: "GET", url: "/home/home/2026-13-40" }))
        .statusCode,
    ).toBe(400);
  });
});
