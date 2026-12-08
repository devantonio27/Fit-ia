import { describe, expect, it } from "vitest";

import { ChatRateLimiter } from "./chat-rate-limit.js";

describe("ChatRateLimiter", () => {
  it("não deixa a memória crescer: usuários de dias anteriores são varridos", () => {
    let now = new Date("2026-12-08T15:00:00Z");
    const limiter = new ChatRateLimiter({ now: () => now });
    for (let i = 0; i < 50; i++) limiter.check(`u${i}`);
    now = new Date("2026-12-10T15:00:00Z");
    limiter.check("novo");
    expect(
      (limiter as unknown as { users: Map<string, unknown> }).users.size,
    ).toBe(1);
  });

  it("23:59 BRT: 100ª aceita, 101ª nega; 00:00 BRT libera", () => {
    let now = new Date("2026-12-09T02:00:00Z"); // 23:00 BRT do dia 8
    const limiter = new ChatRateLimiter({ now: () => now });
    for (let i = 0; i < 100; i++) {
      expect(limiter.check("a").allowed).toBe(true);
      now = new Date(now.getTime() + 20_000); // 10/min no máximo... 3/min
    }
    now = new Date("2026-12-09T02:59:00Z"); // 23:59 BRT
    const denied = limiter.check("a");
    expect(denied).toMatchObject({
      allowed: false,
      category: "rate_limit_day",
    });
    if (!denied.allowed) expect(denied.retryAfterSeconds).toBe(60);
    now = new Date("2026-12-09T03:00:00Z"); // 00:00 BRT
    expect(limiter.check("a").allowed).toBe(true);
  });
});
