export type GuardrailCategory =
  | "invalid_body"
  | "rate_limit_minute"
  | "rate_limit_day"
  | "tool_validation";

interface Logger {
  warn: (obj: object, msg?: string) => void;
}

/**
 * Registra um bloqueio do guardrail. Só categoria e usuário (e o nome da tool):
 * NUNCA texto de mensagem, input de tool ou histórico (D6).
 */
export function logGuardrailBlock(
  logger: Logger,
  userId: string,
  category: GuardrailCategory,
  extra?: { tool?: "createWorkoutPlan" | "updateUserTrainData" },
) {
  logger.warn(
    { event: "ai_guardrail_block", category, userId, ...extra },
    "ai_guardrail_block",
  );
}
