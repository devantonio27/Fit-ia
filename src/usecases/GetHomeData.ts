import { WeekDay } from "../generated/prisma/enums.js";
import {
  addDays,
  fromDbDate,
  toDbDate,
  weekDayOf,
  weekRange,
} from "../lib/dates.js";
import { prisma } from "../lib/db.js";

interface InputDto {
  userId: string;
  date: string;
}

interface OutputDto {
  activeWorkoutPlanId?: string;
  todayWorkoutDay?: {
    workoutPlanId: string;
    id: string;
    name: string;
    isRest: boolean;
    weekDay: WeekDay;
    estimatedDurationInSeconds: number;
    coverImageUrl?: string;
    exercisesCount: number;
  };
  workoutStreak: number;
  consistencyByDay: Record<
    string,
    {
      workoutDayCompleted: boolean;
      workoutDayStarted: boolean;
    }
  >;
}

export class GetHomeData {
  async execute(dto: InputDto): Promise<OutputDto> {
    // dto.date é a data local de "hoje" (YYYY-MM-DD) enviada pelo front
    const week = weekRange(dto.date);

    const consistencyByDay: OutputDto["consistencyByDay"] = {};
    for (const dateKey of week) {
      consistencyByDay[dateKey] = {
        workoutDayCompleted: false,
        workoutDayStarted: false,
      };
    }

    const workoutPlan = await prisma.workoutPlan.findFirst({
      where: { userId: dto.userId, isActive: true },
      include: { workoutDays: { include: { exercises: true } } },
    });

    // Sem plano ativo: nenhuma sessão é lida
    if (!workoutPlan) {
      return { workoutStreak: 0, consistencyByDay };
    }

    const todayWeekDay = weekDayOf(dto.date);
    const todayWorkoutDay = workoutPlan.workoutDays.find(
      (day) => day.weekDay === todayWeekDay,
    );

    const weekSessions = await prisma.workoutSession.findMany({
      where: {
        workoutDay: { workoutPlanId: workoutPlan.id },
        sessionDate: {
          gte: toDbDate(week[0]),
          lte: toDbDate(week[6]),
        },
      },
      select: { sessionDate: true, completedAt: true },
    });

    for (const s of weekSessions) {
      const entry = consistencyByDay[fromDbDate(s.sessionDate)];
      if (!entry) continue;
      entry.workoutDayStarted = true;
      if (s.completedAt !== null) entry.workoutDayCompleted = true;
    }

    const workoutStreak = await this.calculateStreak(
      workoutPlan.id,
      workoutPlan.workoutDays,
      dto.date,
    );

    return {
      activeWorkoutPlanId: workoutPlan.id,
      todayWorkoutDay: todayWorkoutDay
        ? {
            workoutPlanId: workoutPlan.id,
            id: todayWorkoutDay.id,
            name: todayWorkoutDay.name,
            isRest: todayWorkoutDay.isRest,
            weekDay: todayWorkoutDay.weekDay,
            estimatedDurationInSeconds:
              todayWorkoutDay.estimatedDurationInSeconds,
            coverImageUrl: todayWorkoutDay.coverImageUrl ?? undefined,
            exercisesCount: todayWorkoutDay.exercises.length,
          }
        : undefined,
      workoutStreak,
      consistencyByDay,
    };
  }

  // Dia de descanso conta no streak (divergente de /stats até a tarefa #07).
  private async calculateStreak(
    workoutPlanId: string,
    workoutDays: Array<{ weekDay: string; isRest: boolean }>,
    today: string,
  ): Promise<number> {
    const planWeekDays = new Set<string>(workoutDays.map((d) => d.weekDay));
    const restWeekDays = new Set<string>(
      workoutDays.filter((d) => d.isRest).map((d) => d.weekDay),
    );

    const completed = await prisma.workoutSession.findMany({
      where: {
        workoutDay: { workoutPlanId },
        completedAt: { not: null },
      },
      select: { sessionDate: true },
    });
    const completedDates = new Set(
      completed.map((s) => fromDbDate(s.sessionDate)),
    );

    let streak = 0;
    let day = today;

    for (let i = 0; i < 365; i++) {
      const weekDay: WeekDay = weekDayOf(day);

      if (planWeekDays.has(weekDay)) {
        if (restWeekDays.has(weekDay)) {
          streak++;
        } else if (completedDates.has(day)) {
          streak++;
        } else if (i === 0) {
          // Hoje ainda não treinado não quebra o streak
        } else {
          break;
        }
      }

      day = addDays(day, -1);
    }

    return streak;
  }
}
