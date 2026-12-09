import { Injectable } from '@nestjs/common';
import { QuizPhase } from '../quiz/dto/quizzes-query.dto';
import { Difficulty, QuizStatus, Role } from 'src/generated/prisma/enums';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaService } from 'src/core/prisma/prisma.service';
import { phaseWhere, toPhase } from './utils/quiz-phase.util';

export interface DashboardQuiz {
  id: string;
  title: string;
  difficulty: Difficulty;
  numberOfQuestions: number;
  startTime: Date;
  endTime: Date;
  status: QuizStatus;
  phase: QuizPhase;
  category: { id: string; name: string };
}

export interface DashboardFinishedQuiz extends DashboardQuiz {
  winner: { firstName: string; lastName: string; finalScore: number } | null;
}

export interface DashboardOverview {
  generatedAt: Date;
  stats: {
    quizzes: {
      total: number;
      upcoming: number;
      live: number;
      completed: number;
      cancelled: number;
    };
    users: {
      total: number;
      verified: number;
      unverified: number;
      admins: number;
    };
    categories: number;
  };
  // the live quiz ending soonest, otherwise the next one to start
  featured: DashboardQuiz | null;
  // everything else that is live or upcoming, soonest first (max 5)
  comingUp: DashboardQuiz[];
  recentlyFinished: DashboardFinishedQuiz[];
  recentUsers: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    isVerified: boolean;
    joinedAt: Date;
    avatarUrl: string | null;
  }[];
}

const QUIZ_SELECT = {
  id: true,
  title: true,
  difficulty: true,
  numberOfQuestions: true,
  startTime: true,
  endTime: true,
  status: true,
  category: { select: { id: true, name: true } },
} satisfies Prisma.QuizSelect;

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  // One call for the whole dashboard: the page loads with a single request,
  // and every number on it comes from the same moment in time.
  async getOverview(): Promise<DashboardOverview> {
    const now = new Date();

    const [
      quizCounts,
      userCounts,
      categories,
      live,
      upcoming,
      finished,
      recentUsers,
    ] = await Promise.all([
      this.countQuizzes(now),
      this.countUsers(),
      this.prisma.category.count(),

      this.prisma.quiz.findMany({
        where: phaseWhere('live', now),
        orderBy: [{ endTime: 'asc' }, { id: 'asc' }],
        take: 6,
        select: QUIZ_SELECT,
      }),
      this.prisma.quiz.findMany({
        where: phaseWhere('upcoming', now),
        orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
        take: 6,
        select: QUIZ_SELECT,
      }),
      this.prisma.quiz.findMany({
        where: phaseWhere('completed', now),
        orderBy: [{ endTime: 'desc' }, { id: 'asc' }],
        take: 5,
        select: {
          ...QUIZ_SELECT,
          quizResults: {
            where: { rank: 1 },
            take: 1,
            select: {
              finalScore: true,
              user: { select: { firstName: true, lastName: true } },
            },
          },
        },
      }),

      this.prisma.user.findMany({
        orderBy: [{ joinedAt: 'desc' }, { id: 'asc' }],
        take: 5,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          isVerified: true,
          joinedAt: true,
          profileImage: { select: { url: true } }, // adjust to your relation name
        },
      }),
    ]);

    const withPhase = (quiz: (typeof live)[number]): DashboardQuiz => ({
      ...quiz,
      phase: toPhase(quiz.status, quiz.startTime, quiz.endTime, now),
    });

    // live quizzes first, then upcoming ones; the first of them gets the big card
    const queue = [...live, ...upcoming].map(withPhase);

    return {
      generatedAt: now,
      stats: { quizzes: quizCounts, users: userCounts, categories },
      featured: queue[0] ?? null,
      comingUp: queue.slice(1, 6),
      recentlyFinished: finished.map(({ quizResults, ...quiz }) => ({
        ...withPhase(quiz),
        winner: quizResults[0]
          ? {
              firstName: quizResults[0].user.firstName,
              lastName: quizResults[0].user.lastName,
              finalScore: quizResults[0].finalScore,
            }
          : null,
      })),
      recentUsers: recentUsers.map(({ profileImage, ...user }) => ({
        ...user,
        avatarUrl: profileImage?.url ?? null,
      })),
    };
  }

  private async countQuizzes(now: Date) {
    const [total, upcoming, live, completed, cancelled] =
      await this.prisma.$transaction([
        this.prisma.quiz.count(),
        this.prisma.quiz.count({ where: phaseWhere('upcoming', now) }),
        this.prisma.quiz.count({ where: phaseWhere('live', now) }),
        this.prisma.quiz.count({ where: phaseWhere('completed', now) }),
        this.prisma.quiz.count({ where: phaseWhere('cancelled', now) }),
      ]);

    return { total, upcoming, live, completed, cancelled };
  }

  private async countUsers() {
    const [total, verified, admins] = await this.prisma.$transaction([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { isVerified: true } }),
      this.prisma.user.count({ where: { role: Role.ADMIN } }),
    ]);

    return { total, verified, unverified: total - verified, admins };
  }
}
