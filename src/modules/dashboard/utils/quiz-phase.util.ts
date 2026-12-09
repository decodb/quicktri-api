import { Prisma } from 'src/generated/prisma/client';
import { QuizStatus } from 'src/generated/prisma/enums';
import { QuizPhase } from 'src/modules/quiz/dto/quizzes-query.dto';

export function toPhase(
  status: QuizStatus,
  startTime: Date,
  endTime: Date,
  now: Date,
): QuizPhase {
  if (status === QuizStatus.CANCELLED) return 'cancelled';
  if (status === QuizStatus.COMPLETED || endTime <= now) return 'completed';
  if (startTime <= now) return 'live';
  return 'upcoming';
}

// the database-side twin of toPhase(), so filters and counts agree with what is displayed
export function phaseWhere(phase: QuizPhase, now: Date): Prisma.QuizWhereInput {
  const inProgress = [QuizStatus.SCHEDULED, QuizStatus.ACTIVE];

  switch (phase) {
    case 'upcoming':
      return { status: QuizStatus.SCHEDULED, startTime: { gt: now } };
    case 'live':
      return {
        status: { in: inProgress },
        startTime: { lte: now },
        endTime: { gt: now },
      };
    case 'completed':
      return {
        OR: [
          { status: QuizStatus.COMPLETED },
          { status: { in: inProgress }, endTime: { lte: now } },
        ],
      };
    case 'cancelled':
      return { status: QuizStatus.CANCELLED };
  }
}
