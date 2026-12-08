import type { UIMessage } from "ai";
import z from "zod";

import { CHAT_LIMITS } from "./constants.js";

export const INVALID_CHAT_REQUEST = {
  error:
    "Não consegui processar essa mensagem. Tente enviar uma mensagem mais curta.",
  code: "INVALID_CHAT_REQUEST",
} as const;

/**
 * Body do POST /ai. Não é strict: o DefaultChatTransport manda campos extras
 * (id, trigger, messageId, metadata...), que são aceitos e ignorados.
 */
const partSchema = z.looseObject({ type: z.string() });

function textOf(part: { type: string }): string | null {
  const text = (part as { text?: unknown }).text;
  return part.type === "text" && typeof text === "string" ? text : null;
}

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  parts: z.array(partSchema),
});

export const chatBodySchema = z
  .object({
    messages: z.array(messageSchema).min(1).max(CHAT_LIMITS.maxMessages),
  })
  .superRefine((body, ctx) => {
    body.messages.forEach((message, i) => {
      if (message.role !== "user") return;
      if (message.parts.length > CHAT_LIMITS.maxPartsPerMessage) {
        ctx.addIssue({
          code: "custom",
          path: ["messages", i, "parts"],
          message: "partes demais na mensagem",
        });
        return;
      }
      let total = 0;
      message.parts.forEach((part, j) => {
        if (part.type !== "text") return;
        const text = (part as { text?: unknown }).text;
        if (typeof text !== "string") {
          ctx.addIssue({
            code: "custom",
            path: ["messages", i, "parts", j, "text"],
            message: "text deve ser string",
          });
        } else {
          total += text.length;
        }
      });
      if (total > CHAT_LIMITS.maxUserTextLength) {
        ctx.addIssue({
          code: "custom",
          path: ["messages", i, "parts"],
          message: "texto da mensagem acima do limite",
        });
      }
    });
    const last = body.messages[body.messages.length - 1];
    const lastHasText =
      last?.role === "user" &&
      last.parts.some((p) => (textOf(p)?.trim().length ?? 0) > 0);
    if (!lastHasText) {
      ctx.addIssue({
        code: "custom",
        path: ["messages"],
        message: "a última mensagem deve ser do usuário e ter texto",
      });
    }
  });

type ChatBody = z.infer<typeof chatBodySchema>;

/**
 * Histórico não confiável (D4): mantém só partes de texto de user/assistant,
 * descarta tool/reasoning/file/etc., trunca texto do assistant (P2) e remove
 * mensagens vazias. Tetos: user <= 40 msgs x 1.000 chars (validado no schema, a junção
 * não amplia); assistant <= 40 x 8.000 (truncado aqui). Junta mensagens consecutivas do mesmo papel (o Gemini exige
 * alternância de turnos) e descarta assistant no começo (conversa começa por user).
 */
export function sanitizeMessages(messages: ChatBody["messages"]): UIMessage[] {
  const cleaned: UIMessage[] = [];
  for (const message of messages) {
    const parts: Array<{ type: "text"; text: string }> = [];
    // assistant: o teto vale para a soma das partes de texto da mensagem.
    let budget = CHAT_LIMITS.maxAssistantTextLength;
    for (const part of message.parts) {
      let text = textOf(part);
      if (text === null) continue;
      if (message.role === "assistant") {
        if (budget <= 0) break;
        text = text.slice(0, budget);
        budget -= text.length;
      }
      if (text.trim().length === 0) continue;
      parts.push({ type: "text", text });
    }
    if (parts.length === 0) continue;

    const previous = cleaned[cleaned.length - 1];
    if (previous && previous.role === message.role) {
      previous.parts.push(...parts);
    } else if (cleaned.length === 0 && message.role === "assistant") {
      continue;
    } else {
      cleaned.push({
        id: `m${cleaned.length}`,
        role: message.role,
        parts,
      });
    }
  }
  return cleaned;
}
