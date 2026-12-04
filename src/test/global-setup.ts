import { execSync } from "node:child_process";

import { config } from "dotenv";

/**
 * Roda uma vez antes da suíte: aplica as migrations no Postgres de teste.
 * Pré-requisito: `docker compose -f docker-compose.test.yml up -d`.
 */
export default function globalSetup() {
  const env =
    config({ path: ".env.test", override: true, quiet: true }).parsed ?? {};
  try {
    execSync("npx prisma migrate deploy", {
      stdio: "pipe",
      env: { ...process.env, ...env },
    });
  } catch (error) {
    const err = error as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(
      "Falha ao aplicar migrations no banco de teste. O container está de pé? " +
        "Rode: docker compose -f docker-compose.test.yml up -d\n" +
        (err.stdout?.toString() ?? "") +
        (err.stderr?.toString() ?? ""),
      { cause: error },
    );
  }
}
