import { afterEach, describe, expect, it, vi } from "vitest";

import {
  NotFoundError,
  SessionAlreadyStartedError,
  WorkoutPlanNotActiveError,
} from "../errors/index.js";
import { prisma } from "../lib/db.js";
import {
  createUser,
  createWorkoutPlan,
  createWorkoutSession,
} from "../test/factories.js";
import { StartWorkoutSession } from "./StartWorkoutSession.js";

// Complementa StartWorkoutSession.test.ts (spec 03): bordas de fuso, R5 e P2002 determinístico.

function at(iso: string) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
}

async function setup() {
  const user = await createUser();
  const plan = await createWorkoutPlan(user.id);
  const day = (w: string) => plan.workoutDays.find((d) => d.weekDay === w)!;
  const start = (dayId: string, userId = user.id, planId = plan.id) =>
    new StartWorkoutSession().execute({
      userId,
      workoutPlanId: planId,
      workoutDayId: dayId,
    });
  return { user, plan, day, start };
}

const dateOf = async (id: string) =>
  (await prisma.workoutSession.findUniqueOrThrow({ where: { id } })).sessionDate
    .toISOString()
    .slice(0, 10);

describe("StartWorkoutSession — bordas (spec 03 + fuso da spec 04)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("critério 2: sessão abandonada de semana passada não bloqueia e continua sem completedAt", async () => {
    at("2026-11-30T15:00:00Z");
    const { day, start } = await setup();
    const monday = day("MONDAY");
    const old = await createWorkoutSession(monday.id, {
      startedAt: new Date("2026-11-23T15:00:00Z"),
    });

    const res = await start(monday.id);

    expect(await dateOf(res.userWorkoutSessionId)).toBe("2026-11-30");
    const oldAfter = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: old.id },
    });
    expect(oldAfter.completedAt).toBeNull();
    expect(oldAfter.sessionDate.toISOString().slice(0, 10)).toBe("2026-11-23");
  });

  it("critério 3: sessão de hoje JÁ CONCLUÍDA também bloqueia (409) sem criar nova", async () => {
    at("2026-12-04T18:00:00Z");
    const { day, start } = await setup();
    await createWorkoutSession(day("FRIDAY").id, {
      startedAt: new Date("2026-12-04T12:00:00Z"),
      completedAt: new Date("2026-12-04T13:00:00Z"),
    });
    await expect(start(day("FRIDAY").id)).rejects.toBeInstanceOf(
      SessionAlreadyStartedError,
    );
    expect(await prisma.workoutSession.count()).toBe(1);
  });

  it("critério 3 (fuso): sessão iniciada 22:30 BRT de ontem (UTC = hoje) NÃO bloqueia hoje", async () => {
    // sessão de quinta 03/12 22:30 BRT = 04/12 01:30Z; agora sexta 04/12 10:00 BRT
    at("2026-12-04T13:00:00Z");
    const { day, start } = await setup();
    await createWorkoutSession(day("FRIDAY").id, {
      startedAt: new Date("2026-12-04T01:30:00Z"),
      completedAt: new Date("2026-12-04T02:30:00Z"),
    });
    const res = await start(day("FRIDAY").id);
    expect(await dateOf(res.userWorkoutSessionId)).toBe("2026-12-04");
  });

  it.each([
    [
      "21:00 BRT (00:00Z do dia seguinte)",
      "2026-12-05T00:00:00Z",
      "2026-12-04",
    ],
    ["23:59:59 BRT", "2026-12-05T02:59:59Z", "2026-12-04"],
    ["00:00 BRT", "2026-12-05T03:00:00Z", "2026-12-05"],
    ["20:59 BRT", "2026-12-04T23:59:00Z", "2026-12-04"],
    [
      "31/12 23:30 BRT (virada de ano em UTC)",
      "2027-01-01T02:30:00Z",
      "2026-12-31",
    ],
    [
      "30/11 22:00 BRT (virada de mês em UTC)",
      "2026-12-01T01:00:00Z",
      "2026-11-30",
    ],
    [
      "domingo 22:00 BRT (segunda em UTC)",
      "2026-12-07T01:00:00Z",
      "2026-12-06",
    ],
  ])(
    "critério 6: início às %s grava sessionDate local",
    async (_, now, expected) => {
      at(now);
      const { day, start } = await setup();
      const res = await start(day("MONDAY").id);
      expect(await dateOf(res.userWorkoutSessionId)).toBe(expected);
    },
  );

  it("borda: 409 às 23:59 BRT, mas às 00:01 BRT do dia seguinte cria nova sessão", async () => {
    at("2026-12-05T02:00:00Z"); // 23:00 BRT sexta
    const { day, start } = await setup();
    const friday = day("FRIDAY");
    await start(friday.id);
    vi.setSystemTime(new Date("2026-12-05T02:59:00Z")); // 23:59 BRT
    await expect(start(friday.id)).rejects.toBeInstanceOf(
      SessionAlreadyStartedError,
    );
    vi.setSystemTime(new Date("2026-12-05T03:01:00Z")); // 00:01 BRT sábado
    const res = await start(friday.id);
    expect(await dateOf(res.userWorkoutSessionId)).toBe("2026-12-05");
    expect(await prisma.workoutSession.count()).toBe(2);
  });

  it("critério 7 (determinístico): P2002 do índice único vira SessionAlreadyStartedError, nunca erro genérico", async () => {
    at("2026-12-04T15:00:00Z");
    const { day, start } = await setup();
    const monday = day("MONDAY");
    // Simula a corrida: a checagem prévia não vê nada, mas outra requisição já gravou.
    await createWorkoutSession(monday.id, {
      startedAt: new Date("2026-12-04T14:59:00Z"),
    });
    const findSpy = vi
      .spyOn(prisma.workoutSession, "findUnique")
      .mockResolvedValue(null);
    const createSpy = vi.spyOn(prisma.workoutSession, "create");

    await expect(start(monday.id)).rejects.toBeInstanceOf(
      SessionAlreadyStartedError,
    );
    // garante que o caminho exercitado foi o catch do P2002 (create chamado e rejeitado)
    expect(findSpy).toHaveBeenCalled();
    expect(createSpy).toHaveBeenCalledTimes(1);
    findSpy.mockRestore();
    expect(await prisma.workoutSession.count()).toBe(1);
  });

  it("critério 7: 10 cliques simultâneos -> exatamente 1 sessão, os outros 9 com SessionAlreadyStartedError", async () => {
    const { day, start } = await setup();
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => start(day("TUESDAY").id)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) {
      if (r.status === "rejected") {
        expect(r.reason).toBeInstanceOf(SessionAlreadyStartedError);
      }
    }
    expect(await prisma.workoutSession.count()).toBe(1);
  });

  it("escopo: plano de outro usuário -> NotFoundError, nada criado", async () => {
    const { day, plan } = await setup();
    const intruder = await createUser();
    await expect(
      new StartWorkoutSession().execute({
        userId: intruder.id,
        workoutPlanId: plan.id,
        workoutDayId: day("MONDAY").id,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.workoutSession.count()).toBe(0);
  });

  it("escopo: dia de outro plano (do próprio ou de outro usuário) com o meu plano -> NotFoundError", async () => {
    const { start } = await setup();
    const other = await createUser();
    const otherPlan = await createWorkoutPlan(other.id);
    await expect(start(otherPlan.workoutDays[0].id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await prisma.workoutSession.count()).toBe(0);
  });

  it("plano inativo -> WorkoutPlanNotActiveError (comportamento mantido)", async () => {
    const user = await createUser();
    const plan = await createWorkoutPlan(user.id, { isActive: false });
    await expect(
      new StartWorkoutSession().execute({
        userId: user.id,
        workoutPlanId: plan.id,
        workoutDayId: plan.workoutDays[0].id,
      }),
    ).rejects.toBeInstanceOf(WorkoutPlanNotActiveError);
  });
});
