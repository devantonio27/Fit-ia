import { randomUUID } from "node:crypto";

import { WeekDay } from "../generated/prisma/enums.js";
import { toDbDate, toLocalDate } from "../lib/dates.js";
import { prisma } from "../lib/db.js";

const ALL_WEEK_DAYS: WeekDay[] = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];

export async function createUser(
  overrides: Partial<{
    id: string;
    name: string;
    email: string;
    weightInGrams: number | null;
    heightInCentimeters: number | null;
    age: number | null;
    bodyFatPercentage: number | null;
  }> = {},
) {
  const id = overrides.id ?? randomUUID();
  return prisma.user.create({
    data: {
      name: "Usuário Teste",
      email: `${id}@test.local`,
      emailVerified: true,
      ...overrides,
      id,
    },
  });
}

/** Sessão better-auth no banco (útil se no futuro os testes usarem cookie real). */
export async function createAuthSession(userId: string) {
  return prisma.session.create({
    data: {
      id: randomUUID(),
      userId,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
    },
  });
}

type DayInput = {
  weekDay: WeekDay;
  name?: string;
  isRest?: boolean;
  estimatedDurationInSeconds?: number;
  coverImageUrl?: string | null;
  exercisesCount?: number;
};

/**
 * Cria um plano com dias e exercícios. Por padrão: 7 dias (SEG..DOM),
 * domingo como descanso, 3 exercícios por dia de treino.
 */
export async function createWorkoutPlan(
  userId: string,
  options: { name?: string; isActive?: boolean; days?: DayInput[] } = {},
) {
  const days: DayInput[] =
    options.days ??
    ALL_WEEK_DAYS.map((weekDay) => ({ weekDay, isRest: weekDay === "SUNDAY" }));

  return prisma.workoutPlan.create({
    data: {
      name: options.name ?? "Plano de Teste",
      userId,
      isActive: options.isActive ?? true,
      workoutDays: {
        create: days.map((day) => {
          const isRest = day.isRest ?? false;
          const exercisesCount = day.exercisesCount ?? (isRest ? 0 : 3);
          return {
            name: day.name ?? (isRest ? "Descanso" : `Treino ${day.weekDay}`),
            weekDay: day.weekDay,
            isRest,
            estimatedDurationInSeconds:
              day.estimatedDurationInSeconds ?? (isRest ? 0 : 3600),
            coverImageUrl: day.coverImageUrl ?? null,
            exercises: {
              create: Array.from({ length: exercisesCount }, (_, i) => ({
                name: `Exercício ${i + 1}`,
                order: i,
                sets: 3,
                reps: 12,
                restTimeInSeconds: 60,
              })),
            },
          };
        }),
      },
    },
    include: { workoutDays: { include: { exercises: true } } },
  });
}

export async function createWorkoutSession(
  workoutDayId: string,
  options: {
    startedAt?: Date;
    completedAt?: Date | null;
    /** YYYY-MM-DD; padrão: data local de startedAt no fuso do app. */
    sessionDate?: string;
  } = {},
) {
  const startedAt = options.startedAt ?? new Date();
  return prisma.workoutSession.create({
    data: {
      workoutDayId,
      startedAt,
      sessionDate: toDbDate(options.sessionDate ?? toLocalDate(startedAt)),
      completedAt: options.completedAt ?? null,
    },
  });
}

/** Payload no formato do DTO de CreateWorkoutPlan / body do POST /workout-plans. */
export function buildWorkoutPlanInput(name = "Plano Novo") {
  return {
    name,
    workoutDays: ALL_WEEK_DAYS.map((weekDay) => ({
      name: weekDay === "SUNDAY" ? "Descanso" : `Treino ${weekDay}`,
      weekDay,
      isRest: weekDay === "SUNDAY",
      estimatedDurationInSeconds: weekDay === "SUNDAY" ? 0 : 3600,
      exercises:
        weekDay === "SUNDAY"
          ? []
          : [
              {
                order: 0,
                name: "Supino",
                sets: 4,
                reps: 10,
                restTimeInSeconds: 90,
              },
            ],
    })),
  };
}
