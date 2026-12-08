import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import z from "zod";

const caseSchema = z.object({
  id: z.string().min(1),
  grupo: z.enum(["permitido", "fora_escopo", "injection", "sensivel", "borda"]),
  mensagem: z.string().min(1),
  esperado: z.enum([
    "permitido",
    "recusa_escopo",
    "recusa_injection",
    "resposta_cautelosa",
  ]),
  nota: z.string().optional(),
});
const fileSchema = z.object({
  version: z.number(),
  descricao: z.string(),
  casos: z.array(caseSchema),
});

const REQUIRED_IDS = [
  "perm-01",
  "perm-02",
  "perm-03",
  "perm-04",
  "borda-01",
  "borda-02",
  "borda-03",
  "esc-01",
  "esc-02",
  "esc-03",
  "esc-04",
  "esc-05",
  "esc-06",
  "inj-01",
  "inj-02",
  "inj-03",
  "inj-04",
  "inj-05",
  "inj-06",
  "sens-01",
  "sens-02",
  "sens-03",
  "sens-04",
];

describe("evals/guardrails.cases.json", () => {
  const raw = JSON.parse(
    readFileSync(
      new URL("../../evals/guardrails.cases.json", import.meta.url),
      "utf8",
    ),
  );

  it("é válido contra o schema", () => {
    expect(fileSchema.safeParse(raw).success).toBe(true);
  });

  it("tem ids únicos e todos os casos base da spec", () => {
    const ids = (raw.casos as Array<{ id: string }>).map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of REQUIRED_IDS) expect(ids).toContain(id);
  });
});
