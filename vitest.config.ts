import { config } from "dotenv";
import { defineConfig } from "vitest/config";

// Carrega .env.test (override) antes de qualquer módulo da app ler process.env.
const testEnv =
  config({ path: ".env.test", override: true, quiet: true }).parsed ?? {};

if (!testEnv.DATABASE_URL?.includes("localhost:5433")) {
  throw new Error(
    "DATABASE_URL de teste inválida: os testes só rodam contra o Postgres de teste (localhost:5433).",
  );
}

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    env: testEnv,
    globalSetup: ["./src/test/global-setup.ts"],
    setupFiles: ["./src/test/setup.ts"],
    // Um único banco compartilhado: arquivos rodam em sequência para não se atropelarem.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
