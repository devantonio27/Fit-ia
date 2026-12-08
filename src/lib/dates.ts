import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone.js";
import utc from "dayjs/plugin/utc.js";

import { WeekDay } from "../generated/prisma/enums.js";
import { env } from "./env.js";

dayjs.extend(utc);
dayjs.extend(timezone);

const DATE_FORMAT = "YYYY-MM-DD";

const WEEKDAYS: WeekDay[] = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

/** Único ponto que define o fuso do app (hoje fixo por env; evoluível para fuso por usuário). */
export function getAppTimezone(): string {
  return env.APP_TIMEZONE;
}

/** Data local (YYYY-MM-DD) de um instante no fuso do app. */
export function toLocalDate(instant: Date): string {
  return dayjs(instant).tz(getAppTimezone()).format(DATE_FORMAT);
}

/** Hoje (YYYY-MM-DD) no fuso do app. */
export function todayLocal(now: Date = new Date()): string {
  return toLocalDate(now);
}

/** Converte YYYY-MM-DD para o Date usado em colunas DATE do Prisma (meia-noite UTC). */
export function toDbDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

/** Converte um valor de coluna DATE do Prisma para YYYY-MM-DD. */
export function fromDbDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Soma dias a uma data YYYY-MM-DD (aritmética de calendário, sem fuso). */
export function addDays(date: string, days: number): string {
  return dayjs.utc(date).add(days, "day").format(DATE_FORMAT);
}

/** Dia da semana (enum WeekDay) de uma data local YYYY-MM-DD. */
export function weekDayOf(date: string): WeekDay {
  return WEEKDAYS[dayjs.utc(date).day()];
}

/** As 7 datas (segunda -> domingo) da semana que contém `date`. */
export function weekRange(date: string): string[] {
  const dayOfWeek = dayjs.utc(date).day(); // 0 = domingo
  const offsetFromMonday = (dayOfWeek + 6) % 7;
  const monday = addDays(date, -offsetFromMonday);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Segundos até a próxima 00:00 no fuso do app (mínimo 1). */
export function secondsUntilLocalMidnight(now: Date = new Date()): number {
  const nextMidnight = dayjs(now).tz(getAppTimezone()).add(1, "day").startOf("day");
  return Math.max(1, Math.ceil((nextMidnight.valueOf() - now.getTime()) / 1000));
}
