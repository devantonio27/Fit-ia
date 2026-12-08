import { tool } from "ai";
import z from "zod";

import { CreateWorkoutPlan } from "../usecases/CreateWorkoutPlan.js";
import { GetUserTrainData } from "../usecases/GetUserTrainData.js";
import { ListWorkoutPlans } from "../usecases/ListWorkoutPlan.js";
import { UpsertUserTrainData } from "../usecases/UpsertUserTrainData.js";
import {
  createWorkoutPlanInputSchema,
  updateUserTrainDataInputSchema,
} from "./tool-schemas.js";

/** Tools do Coach. O `userId` vem SEMPRE da sessão (campos extras do input são ignorados). */
export function createCoachTools(userId: string) {
  return {
    getUserTrainData: tool({
      description:
        "Busca os dados de treino do usuário autenticado (peso, altura, idade, % gordura). Retorna null se não houver dados cadastrados.",
      inputSchema: z.object({}),
      execute: async () => new GetUserTrainData().execute({ userId }),
    }),
    updateUserTrainData: tool({
      description:
        "Atualiza os dados de treino do usuário autenticado. O peso deve ser em gramas (converter kg * 1000). Valores fora das faixas são rejeitados.",
      inputSchema: updateUserTrainDataInputSchema,
      execute: async (params) =>
        new UpsertUserTrainData().execute({
          userId,
          weightInGrams: params.weightInGrams,
          heightInCentimeters: params.heightInCentimeters,
          age: params.age,
          bodyFatPercentage: params.bodyFatPercentage,
        }),
    }),
    getWorkoutPlans: tool({
      description: "Lista todos os planos de treino do usuário autenticado.",
      inputSchema: z.object({}),
      execute: async () => new ListWorkoutPlans().execute({ userId }),
    }),
    createWorkoutPlan: tool({
      description:
        "Cria um novo plano de treino completo para o usuário. Exige exatamente 7 dias (um por weekDay), dia de descanso sem exercícios e duração 0, e capa entre as URLs permitidas; planos fora das regras são rejeitados e nada é salvo.",
      inputSchema: createWorkoutPlanInputSchema,
      execute: async (input) =>
        new CreateWorkoutPlan().execute({
          userId,
          name: input.name,
          workoutDays: input.workoutDays,
        }),
    }),
  };
}
