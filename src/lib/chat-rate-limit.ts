import { CHAT_LIMITS } from "../ai/constants.js";
import { secondsUntilLocalMidnight, toLocalDate } from "./dates.js";

export type RateLimitResult =
  | { allowed: true }
  | {
      allowed: false;
      category: "rate_limit_minute" | "rate_limit_day";
      retryAfterSeconds: number;
    };

interface Options {
  perMinute?: number;
  perDay?: number;
  now?: () => Date;
}

interface UserWindow {
  timestamps: number[];
  day: string;
  dayCount: number;
}

/**
 * Rate limit em memória por usuário: janela deslizante de 60 s + contagem por dia
 * local (fuso do app). Uma instância só (Render free); reiniciar zera (aceito, D5).
 * `check` já registra a requisição quando aceita; negadas não contam.
 */
export class ChatRateLimiter {
  private readonly perMinute: number;
  private readonly perDay: number;
  private readonly now: () => Date;
  private readonly users = new Map<string, UserWindow>();
  private lastSweepDay = "";

  constructor(options: Options = {}) {
    this.perMinute = options.perMinute ?? CHAT_LIMITS.perMinute;
    this.perDay = options.perDay ?? CHAT_LIMITS.perDay;
    this.now = options.now ?? (() => new Date());
  }

  check(userId: string): RateLimitResult {
    const nowDate = this.now();
    const nowMs = nowDate.getTime();
    const today = toLocalDate(nowDate);
    this.sweep(today);

    let entry = this.users.get(userId);
    if (!entry || entry.day !== today) {
      entry = { timestamps: entry?.timestamps ?? [], day: today, dayCount: 0 };
      this.users.set(userId, entry);
    }
    entry.timestamps = entry.timestamps.filter((t) => t > nowMs - 60_000);

    if (entry.dayCount >= this.perDay) {
      return {
        allowed: false,
        category: "rate_limit_day",
        retryAfterSeconds: secondsUntilLocalMidnight(nowDate),
      };
    }
    if (entry.timestamps.length >= this.perMinute) {
      const retryMs = entry.timestamps[0] + 60_000 - nowMs;
      return {
        allowed: false,
        category: "rate_limit_minute",
        retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)),
      };
    }

    entry.timestamps.push(nowMs);
    entry.dayCount += 1;
    return { allowed: true };
  }

  /** Quando o dia vira, remove todo mundo sem requisição no último minuto (memória limitada). */
  private sweep(today: string) {
    if (this.lastSweepDay === today) return;
    this.lastSweepDay = today;
    const cutoff = this.now().getTime() - 60_000;
    for (const [id, entry] of this.users) {
      if (entry.day !== today && !entry.timestamps.some((t) => t > cutoff)) {
        this.users.delete(id);
      }
    }
  }
}
