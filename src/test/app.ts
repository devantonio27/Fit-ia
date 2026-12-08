import Fastify from "fastify";
import {
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import { vi } from "vitest";

import { auth } from "../lib/auth.js";
import { aiRoutes, type AiRoutesOptions } from "../routes/ai.js";
import { homeRoutes } from "../routes/home.js";
import { meRoutes } from "../routes/me.js";
import { statsRoutes } from "../routes/stats.js";
import { workoutPlanRoutes } from "../routes/workout-plan.js";

/**
 * Monta uma instância Fastify com as mesmas rotas/compiladores de src/index.ts,
 * sem listen, swagger nem cors. A rota /ai só é registrada se `ai` for passado
 * (com modelo mockado: os testes nunca chamam o Gemini). Use com app.inject().
 * (src/index.ts chama app.listen() no import, por isso não é reaproveitado.)
 */
export async function buildTestApp(
  options: {
    ai?: AiRoutesOptions;
    /** Stream que recebe os logs (pino, nível warn) — para testar o log de bloqueios. */
    logStream?: { write: (line: string) => void };
  } = {},
) {
  const app = Fastify({
    logger: options.logStream
      ? { level: "warn", stream: options.logStream }
      : false,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  await app.register(homeRoutes, { prefix: "/home" });
  await app.register(meRoutes, { prefix: "/me" });
  await app.register(statsRoutes, { prefix: "/stats" });
  await app.register(workoutPlanRoutes, { prefix: "/workout-plans" });
  if (options.ai)
    await app.register(aiRoutes, { ...options.ai, prefix: "/ai" });
  await app.ready();
  return app;
}

/**
 * Faz as rotas enxergarem `user` como autenticado (mock de auth.api.getSession).
 * Passe `null` para simular requisição sem sessão. Restaure com vi.restoreAllMocks().
 */
export function authenticateAs(
  user: { id: string; name: string; email: string } | null,
) {
  return vi.spyOn(auth.api, "getSession").mockResolvedValue(
    (user
      ? {
          user: {
            ...user,
            emailVerified: true,
            image: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          session: {
            id: "test-session",
            userId: user.id,
            token: "test-token",
            expiresAt: new Date(Date.now() + 86_400_000),
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        }
      : null) as never,
  );
}
