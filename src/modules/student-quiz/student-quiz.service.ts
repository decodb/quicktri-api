import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/core/prisma/prisma.service';
import { PaginatedResponse } from 'src/common/interfaces/paginated-response.interface';
import { Prisma } from 'src/generated/prisma/client';
import { Difficulty, QuizStatus } from 'src/generated/prisma/enums';
import { StudentQuizzesQueryDto } from './dto/student-quizzes-query.dto';
import { QuizPhase } from '../quiz/dto/quizzes-query.dto';
import { QuizService } from '../quiz/quiz.service';

export interface StudentQuizListItem {
  id: string;
  title: string;
  description: string | null;
  difficulty: Difficulty;
  numberOfQuestions: number;
  startTime: Date;
  endTime: Date;
  status: QuizStatus;
  phase: QuizPhase;
  category: { id: string; name: string };
  // the student's own result, or null if they have none for this quiz
  result: { finalScore: number; rank: number } | null;
}

export interface StudentQuizzesSummary {
  total: number;
  upcoming: number;
  live: number;
  completed: number;
}

// drafts and cancelled quizzes are never shown to students
const VISIBLE: Prisma.QuizWhereInput = {
  status: {
    in: [QuizStatus.SCHEDULED, QuizStatus.ACTIVE, QuizStatus.COMPLETED],
  },
};

/**
 * What students can see. Questions and correct answers are deliberately not
 * selected anywhere in this file.
 */
@Injectable()
export class StudentQuizService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly quizzes: QuizService,
  ) {}

  async findAll(
    query: StudentQuizzesQueryDto,
    userId: string,
  ): Promise<PaginatedResponse<StudentQuizListItem>> {
    const { page, limit, sortBy, order } = query;
    const now = new Date();
    const where = this.buildWhere(query, now);

    const [totalItems, rows] = await this.prisma.$transaction([
      this.prisma.quiz.count({ where }),
      this.prisma.quiz.findMany({
        where,
        orderBy: [{ [sortBy]: order }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          title: true,
          description: true,
          difficulty: true,
          numberOfQuestions: true,
          startTime: true,
          endTime: true,
          status: true,
          category: { select: { id: true, name: true } },
          // only this student's own result row
          quizResults: {
            where: { userId },
            select: { finalScore: true, rank: true },
            take: 1,
          },
        },
      }),
    ]);

    const totalPages = Math.ceil(totalItems / limit);

    return {
      items: rows.map(({ quizResults, ...quiz }) => ({
        ...quiz,
        phase: this.quizzes.toPhase(
          quiz.status,
          quiz.startTime,
          quiz.endTime,
          now,
        ),
        result: quizResults[0] ?? null,
      })),
      meta: {
        currentPage: page,
        itemsPerPage: limit,
        totalItems,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  async getSummary(): Promise<StudentQuizzesSummary> {
    const now = new Date();
    const count = (phase: QuizPhase) =>
      this.prisma.quiz.count({
        where: { AND: [VISIBLE, this.quizzes.phaseWhere(phase, now)] },
      });

    const [total, upcoming, live, completed] = await this.prisma.$transaction([
      this.prisma.quiz.count({ where: VISIBLE }),
      count('upcoming'),
      count('live'),
      count('completed'),
    ]);

    return { total, upcoming, live, completed };
  }

  private buildWhere(
    { search, phase, difficulty }: StudentQuizzesQueryDto,
    now: Date,
  ): Prisma.QuizWhereInput {
    const and: Prisma.QuizWhereInput[] = [VISIBLE];

    if (phase) and.push(this.quizzes.phaseWhere(phase, now));
    if (difficulty) and.push({ difficulty });
    if (search)
      and.push({
        title: { contains: search, mode: Prisma.QueryMode.insensitive },
      });

    return { AND: and };
  }
}
