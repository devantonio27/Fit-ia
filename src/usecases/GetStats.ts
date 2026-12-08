import { NotFoundError } from "../errors/index.js";
import {
  addDays,
  fromDbDate,
  todayLocal,
  toDbDate,
  weekDayOf,
} from "../lib/dates.js";
import { prisma } from "../lib/db.js";

interface InputDto {
  userId: string;
  from: string;
  to: string;
  /** Data local de hoje (injetável em testes). Padrão: hoje no fuso do app. */
  today?: string;
}

interface OutputDto {
  workoutStreak: number;
  consistencyByDay: Record<
    string,
    {
      workoutDayCompleted: boolean;
      workoutDayStarted: boolean;
    }
  >;
  completedWorkoutsCount: number;
  conclusionRate: number;
  totalTimeInSeconds: number;
}

export class GetStats {
  async execute(dto: InputDto): Promise<OutputDto> {
    const today = dto.today ?? todayLocal();

    const workoutPlan = await prisma.workoutPlan.findFirst({
      where: { userId: dto.userId, isActive: true },
      include: { workoutDays: true },
    });

    if (!workoutPlan) {
      throw new NotFoundError("Active workout plan not found");
    }

    const sessions = await prisma.workoutSession.findMany({
      where: {
        workoutDay: { workoutPlanId: workoutPlan.id },
        sessionDate: { gte: toDbDate(dto.from), lte: toDbDate(dto.to) },
      },
    });

    const consistencyByDay: OutputDto["consistencyByDay"] = {};

    sessions.forEach((session) => {
      const dateKey = fromDbDate(session.sessionDate);

      if (!consistencyByDay[dateKey]) {
        consistencyByDay[dateKey] = {
          workoutDayCompleted: false,
          workoutDayStarted: false,
        };
      }

      consistencyByDay[dateKey].workoutDayStarted = true;

      if (session.completedAt !== null) {
        consistencyByDay[dateKey].workoutDayCompleted = true;
      }
    });

    const completedSessions = sessions.filter((s) => s.completedAt !== null);
    const completedWorkoutsCount = completedSessions.length;
    const conclusionRate =
      sessions.length > 0 ? completedWorkoutsCount / sessions.length : 0;

    const totalTimeInSeconds = completedSessions.reduce(
      (total, session) =>
        total +
        Math.round(
          (session.completedAt!.getTime() - session.startedAt.getTime()) / 1000,
        ),
      0,
    );

    // Streak nunca começa em data futura
    const streakStart = dto.to < today ? dto.to : today;

    const workoutStreak = await this.calculateStreak(
      workoutPlan.id,
      workoutPlan.workoutDays,
      streakStart,
      today,
    );

    return {
      workoutStreak,
      consistencyByDay,
      completedWorkoutsCount,
      conclusionRate,
      totalTimeInSeconds,
    };
  }

  // Dia de descanso NÃO conta no streak (divergente da home até a tarefa #07).
  private async calculateStreak(
    workoutPlanId: string,
    workoutDays: Array<{ weekDay: string; isRest: boolean }>,
    start: string,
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
    let day = start;

    for (let i = 0; i < 365; i++) {
      const weekDay = weekDayOf(day);

      if (planWeekDays.has(weekDay) && !restWeekDays.has(weekDay)) {
        if (completedDates.has(day)) {
          streak++;
        } else if (day === today) {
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
