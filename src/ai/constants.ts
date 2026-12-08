/** Fonte única das URLs de capa: usada no system prompt e no schema da tool createWorkoutPlan. */
export const UPPER_BODY_COVER_URLS = [
  "https://gw8hy3fdcv.ufs.sh/f/ccoBDpLoAPCO3y8pQ6GBg8iqe9pP2JrHjwd1nfKtVSQskI0v",
  "https://gw8hy3fdcv.ufs.sh/f/ccoBDpLoAPCOW3fJmqZe4yoUcwvRPQa8kmFprzNiC30hqftL",
] as const;

export const LOWER_BODY_COVER_URLS = [
  "https://gw8hy3fdcv.ufs.sh/f/ccoBDpLoAPCOgCHaUgNGronCvXmSzAMs1N3KgLdE5yHT6Ykj",
  "https://gw8hy3fdcv.ufs.sh/f/ccoBDpLoAPCO85RVu3morROwZk5NPhs1jzH7X8TyEvLUCGxY",
] as const;

export const COVER_IMAGE_URLS = [
  ...UPPER_BODY_COVER_URLS,
  ...LOWER_BODY_COVER_URLS,
] as const;

/** Limites do /ai (decisões D5/P2/P3 da spec 11). */
export const CHAT_LIMITS = {
  maxMessages: 40,
  maxPartsPerMessage: 20,
  /** Soma do texto das partes de uma mensagem user. */
  maxUserTextLength: 1000,
  maxAssistantTextLength: 8000,
  perMinute: 10,
  perDay: 100,
} as const;
