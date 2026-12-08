import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV3 } from "ai/test";

export type ScriptedStep =
  | { text: string }
  | { toolCalls: Array<{ name: string; input: unknown }> };

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/**
 * Modelo falso: cada chamada a doStream consome o próximo passo do roteiro.
 * Passo com toolCalls -> finishReason tool-calls (o AI SDK executa e chama de novo);
 * passo com text -> resposta final. Passos além do roteiro repetem uma resposta curta.
 */
export function scriptedModel(steps: ScriptedStep[] = [{ text: "ok" }]) {
  let call = 0;
  return new MockLanguageModelV3({
    doStream: async () => {
      const step = steps[Math.min(call, steps.length - 1)];
      const index = call++;
      const chunks: LanguageModelV3StreamPart[] = [
        { type: "stream-start", warnings: [] },
      ];
      if ("toolCalls" in step) {
        step.toolCalls.forEach((tc, i) =>
          chunks.push({
            type: "tool-call",
            toolCallId: `call-${index}-${i}`,
            toolName: tc.name,
            input: JSON.stringify(tc.input),
          }),
        );
        chunks.push({
          type: "finish",
          finishReason: { unified: "tool-calls", raw: undefined },
          usage,
        });
      } else {
        chunks.push(
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: step.text },
          { type: "text-end", id: "t" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage,
          },
        );
      }
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
}

/** Texto de todas as mensagens do prompt (do que o modelo recebeu), para asserções de histórico. */
export function promptOf(model: MockLanguageModelV3, call = 0) {
  return model.doStreamCalls[call].prompt;
}
