-- Data local (America/Sao_Paulo) em que a sessão foi iniciada.
-- Passos: coluna nullable -> backfill -> NOT NULL -> índice único.

-- AlterTable
ALTER TABLE "WorkoutSession" ADD COLUMN "sessionDate" DATE;

-- Backfill: data local de startedAt (o fuso do app é America/Sao_Paulo; ver APP_TIMEZONE)
UPDATE "WorkoutSession"
SET "sessionDate" = ("startedAt" AT TIME ZONE 'America/Sao_Paulo')::date;

-- AlterTable
ALTER TABLE "WorkoutSession" ALTER COLUMN "sessionDate" SET NOT NULL;

-- CreateIndex (falha se houver duplicidade; veja o pré-check no backend-notes.md)
CREATE UNIQUE INDEX "WorkoutSession_workoutDayId_sessionDate_key" ON "WorkoutSession"("workoutDayId", "sessionDate");
