import { google } from "@ai-sdk/google";
import {
  convertToModelMessages,
  type LanguageModel,
  stepCountIs,
  streamText,
} from "ai";
import { fromNodeHeaders } from "better-auth/node";
import { FastifyInstance } from "fastify";
import { ZodTypeProvider } from "fastify-type-provider-zod";

import {
  chatBodySchema,
  INVALID_CHAT_REQUEST,
  sanitizeMessages,
} from "../ai/chat-request.js";
import { logGuardrailBlock } from "../ai/guardrail-log.js";
import { buildSystemPrompt } from "../ai/system-prompt.js";
import { createCoachTools } from "../ai/tools.js";
import { auth } from "../lib/auth.js";
import { ChatRateLimiter } from "../lib/chat-rate-limit.js";

const RATE_LIMIT_MESSAGES = {
  rate_limit_minute: {
    code: "CHAT_RATE_LIMIT_MINUTE",
    error:
      "Opa, foram muitas mensagens seguidas! Respira um pouquinho e tenta de novo em um minuto.",
  },
  rate_limit_day: {
    code: "CHAT_RATE_LIMIT_DAY",
    error:
      "Você chegou ao limite de conversas com o Coach por hoje. Amanhã a gente continua! Seus treinos seguem disponíveis normalmente.",
  },
} as const;

export interface AiRoutesOptions {
  /** Modelo injetável (testes usam mock; padrão: Gemini). */
  model?: LanguageModel;
  /** Rate limiter injetável (testes controlam o relógio). */
  rateLimiter?: ChatRateLimiter;
}

export const aiRoutes = async (
  app: FastifyInstance,
  options: AiRoutesOptions = {},
) => {
  const rateLimiter = options.rateLimiter ?? new ChatRateLimiter();

  app.withTypeProvider<ZodTypeProvider>().route({
    method: "POST",
    url: "/",
    schema: {
      tags: ["AI"],
      summary: "Chat with AI personal trainer",
    },
    handler: async (request, reply) => {
      const session = await auth.api.getSession({
        headers: fromNodeHeaders(request.headers),
      });

      if (!session) {
        return reply.status(401).send({ error: "Unauthorized" });
      }

      const userId = session.user.id;

      // 1) body (400, não conta no rate limit)
      const parsed = chatBodySchema.safeParse(request.body);
      if (!parsed.success) {
        logGuardrailBlock(request.log, userId, "invalid_body");
        return reply.status(400).send(INVALID_CHAT_REQUEST);
      }

      // 2) rate limit (429, não conta)
      const limit = rateLimiter.check(userId);
      if (!limit.allowed) {
        logGuardrailBlock(request.log, userId, limit.category);
        return reply
          .status(429)
          .header("Retry-After", String(limit.retryAfterSeconds))
          .send(RATE_LIMIT_MESSAGES[limit.category]);
      }

      // 3) histórico não confiável -> só texto
      const messages = sanitizeMessages(parsed.data.messages);

      const result = streamText({
        model: options.model ?? google("gemini-2.5-flash"),
        system: buildSystemPrompt(),
        messages: await convertToModelMessages(messages),
        stopWhen: stepCountIs(10),
        tools: createCoachTools(userId),
        onStepFinish: (step) => {
          for (const part of step.content) {
            if (
              part.type === "tool-call" &&
              (part.toolName === "createWorkoutPlan" ||
                part.toolName === "updateUserTrainData") &&
              part.invalid
            ) {
              logGuardrailBlock(request.log, userId, "tool_validation", {
                tool: part.toolName,
              });
            }
          }
        },
      });

      const response = result.toUIMessageStreamResponse();
      reply.status(response.status);
      response.headers.forEach((value, key) => reply.header(key, value));
      return reply.send(response.body);
    },
  });
};
