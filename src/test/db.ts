import { prisma } from "../lib/db.js";

/** Apaga todos os dados das tabelas da app (mantém a tabela de migrations). */
export async function resetDatabase() {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("localhost:5433")) {
    throw new Error(
      `resetDatabase recusado: DATABASE_URL não é o banco de teste (${url}).`,
    );
  }
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`,
  );
}
