import {
  NotFoundError,
  SessionAlreadyStartedError,
  WorkoutPlanNotActiveError,
} from "../errors/index.js";
import { Prisma } from "../generated/prisma/client.js";
import { todayLocal, toDbDate } from "../lib/dates.js";
import { prisma } from "../lib/db.js";

interface InputDto {
  userId: string;
  workoutPlanId: string;
  workoutDayId: string;
}

interface OutputDto {
  userWorkoutSessionId: string;
}

export class StartWorkoutSession {
  async execute(dto: InputDto): Promise<OutputDto> {
    const workoutPlan = await prisma.workoutPlan.findUnique({
      where: { id: dto.workoutPlanId },
    });

    if (!workoutPlan) {
      throw new NotFoundError("Workout plan not found");
    }

    if (workoutPlan.userId !== dto.userId) {
      throw new NotFoundError("Workout plan not found");
    }

    if (!workoutPlan.isActive) {
      throw new WorkoutPlanNotActiveError("Workout plan is not active");
    }

    const workoutDay = await prisma.workoutDay.findUnique({
      where: { id: dto.workoutDayId, workoutPlanId: dto.workoutPlanId },
    });

    if (!workoutDay) {
      throw new NotFoundError("Workout day not found");
    }

    const sessionDate = toDbDate(todayLocal());

    const existingSession = await prisma.workoutSession.findUnique({
      where: {
        workoutDayId_sessionDate: {
          workoutDayId: dto.workoutDayId,
          sessionDate,
        },
      },
    });

    if (existingSession) {
      throw new SessionAlreadyStartedError(
        "A session has already been started for this day",
      );
    }

    try {
      const session = await prisma.workoutSession.create({
        data: {
          workoutDayId: dto.workoutDayId,
          startedAt: new Date(),
          sessionDate,
        },
      });

      return { userWorkoutSessionId: session.id };
    } catch (error) {
      // Requisicoes simultaneas: o indice unico (workoutDayId, sessionDate) decide
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new SessionAlreadyStartedError(
          "A session has already been started for this day",
        );
      }
      throw error;
    }
  }
}
