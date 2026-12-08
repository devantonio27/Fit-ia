import z from "zod";

import { WeekDay } from "../generated/prisma/enums.js";
import { COVER_IMAGE_URLS } from "./constants.js";

const ALL_WEEK_DAYS = Object.values(WeekDay);

const exerciseSchema = z.object({
  order: z
    .number()
    .int()
    .min(1)
    .describe("Ordem do exercício no dia (inteiro a partir de 1, sem repetir)"),
  name: z.string().trim().min(1).max(80).describe("Nome do exercício"),
  sets: z.number().int().min(1).max(10).describe("Número de séries (1 a 10)"),
  reps: z
    .number()
    .int()
    .min(1)
    .max(100)
    .describe("Número de repetições (1 a 100; isometria em segundos)"),
  restTimeInSeconds: z
    .number()
    .int()
    .min(0)
    .max(300)
    .describe("Descanso entre séries em segundos (0 a 300)"),
});

const workoutDaySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .describe("Nome do dia (ex: Peito e Tríceps, Descanso)"),
    weekDay: z.enum(WeekDay).describe("Dia da semana"),
    isRest: z
      .boolean()
      .describe("Se é dia de descanso (true) ou treino (false)"),
    estimatedDurationInSeconds: z
      .number()
      .int()
      .min(0)
      .max(10800)
      .describe(
        "Duração estimada em segundos: 0 em dia de descanso; de 300 a 10800 em dia de treino",
      ),
    coverImageUrl: z
      .enum(COVER_IMAGE_URLS)
      .describe(
        "URL da imagem de capa (obrigatória, uma das URLs permitidas do prompt). Superior ou inferior conforme o foco do dia; descanso usa superior.",
      ),
    exercises: z
      .array(exerciseSchema)
      .max(12)
      .describe(
        "Exercícios do dia (1 a 12 em dia de treino; vazia em dia de descanso)",
      ),
  })
  .superRefine((day, ctx) => {
    if (day.isRest) {
      if (day.exercises.length > 0) {
        ctx.addIssue({
          code: "custom",
          path: ["exercises"],
          message: "dia de descanso (isRest true) deve ter exercises vazio",
        });
      }
      if (day.estimatedDurationInSeconds !== 0) {
        ctx.addIssue({
          code: "custom",
          path: ["estimatedDurationInSeconds"],
          message: "dia de descanso deve ter estimatedDurationInSeconds 0",
        });
      }
      return;
    }
    if (day.exercises.length < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["exercises"],
        message: "dia de treino deve ter de 1 a 12 exercícios",
      });
    }
    if (
      day.estimatedDurationInSeconds < 300 ||
      day.estimatedDurationInSeconds > 10800
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["estimatedDurationInSeconds"],
        message:
          "dia de treino deve ter estimatedDurationInSeconds entre 300 e 10800",
      });
    }
    const orders = new Set(day.exercises.map((e) => e.order));
    if (orders.size !== day.exercises.length) {
      ctx.addIssue({
        code: "custom",
        path: ["exercises"],
        message: "order não pode se repetir dentro do mesmo dia",
      });
    }
  });

export const createWorkoutPlanInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe("Nome do plano de treino (até 100 caracteres)"),
    workoutDays: z
      .array(workoutDaySchema)
      .describe(
        "Array com exatamente 7 dias, um para cada weekDay (MONDAY a SUNDAY), sem repetir, com pelo menos 1 dia de treino",
      ),
  })
  .superRefine((plan, ctx) => {
    if (plan.workoutDays.length !== 7) {
      ctx.addIssue({
        code: "custom",
        path: ["workoutDays"],
        message: "workoutDays deve ter exatamente 7 dias, um para cada weekDay",
      });
      return;
    }
    const weekDays = new Set(plan.workoutDays.map((d) => d.weekDay));
    if (ALL_WEEK_DAYS.some((d) => !weekDays.has(d))) {
      ctx.addIssue({
        code: "custom",
        path: ["workoutDays"],
        message:
          "workoutDays deve cobrir MONDAY a SUNDAY sem repetir nenhum weekDay",
      });
    }
    if (plan.workoutDays.every((d) => d.isRest)) {
      ctx.addIssue({
        code: "custom",
        path: ["workoutDays"],
        message: "o plano precisa ter pelo menos 1 dia de treino",
      });
    }
  });

export const updateUserTrainDataInputSchema = z.object({
  weightInGrams: z
    .number()
    .int()
    .min(30_000)
    .max(300_000)
    .describe("Peso em gramas (30000 a 300000; ex: 70kg = 70000)"),
  heightInCentimeters: z
    .number()
    .int()
    .min(100)
    .max(250)
    .describe("Altura em centímetros (100 a 250)"),
  age: z.number().int().min(10).max(100).describe("Idade em anos (10 a 100)"),
  bodyFatPercentage: z
    .number()
    .int()
    .min(3)
    .max(70)
    .describe(
      "Percentual de gordura corporal, inteiro de 3 a 70. Nunca invente nem use 0.",
    ),
});
