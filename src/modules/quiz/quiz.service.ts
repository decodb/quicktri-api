import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import { CreateQuizDto } from './dto/create-quiz.dto';
import {
  DEFAULT_JOB_OPTIONS,
  QUIZ_NOTIFICATIONS_QUEUE,
  QuizBroadcastJob,
  REMINDER_LEAD_MS,
  broadcastJobId,
} from './quiz.constants';
import { PrismaService } from 'src/core/prisma/prisma.service';
import { TriviaService } from 'src/integrations/trivia/trivia.service';
import { Difficulty, QuizStatus } from 'src/generated/prisma/enums';
import { QuizPhase, QuizzesQueryDto } from './dto/quizzes-query.dto';
import { Prisma } from 'src/generated/prisma/client';
import { PaginatedResponse } from 'src/common/interfaces/paginated-response.interface';

export interface QuizListItem {
  id: string;
  title: string;
  description: string | null;
  difficulty: Difficulty;
  numberOfQuestions: number;
  startTime: Date;
  endTime: Date;
  status: QuizStatus;
  phase: QuizPhase;
  createdAt: Date;
  category: { id: string; name: string };
}

export interface QuizzesSummary {
  total: number;
  upcoming: number;
  live: number;
  completed: number;
  cancelled: number;
}

@Injectable()
export class QuizService {
  private readonly logger = new Logger(QuizService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly trivia: TriviaService,
    @InjectQueue(QUIZ_NOTIFICATIONS_QUEUE)
    private readonly notificationsQueue: Queue,
  ) {}

  async create(dto: CreateQuizDto, adminId: string) {
    const startTime = new Date(dto.startTime);
    const endTime = new Date(dto.endTime);

    if (startTime.getTime() <= Date.now()) {
      throw new BadRequestException('The start time must be in the future.');
    }
    if (endTime.getTime() <= startTime.getTime()) {
      throw new BadRequestException(
        'The end time must be after the start time.',
      );
    }

    const category = await this.prisma.category.findUnique({
      where: { id: dto.categoryId },
    });
    if (!category) {
      throw new NotFoundException('Category not found.');
    }

    // Network call first, on purpose: if the trivia API fails nothing has been written yet.
    const questions = await this.trivia.fetchQuestions({
      amount: dto.numberOfQuestions,
      triviaCategoryId: Number(category.triviaId),
      difficulty: dto.difficulty,
    });

    // One nested create = one atomic write: the quiz and all its questions, or nothing.
    const quiz = await this.prisma.quiz.create({
      data: {
        title: dto.title.trim(),
        description: dto.description?.trim(),
        difficulty: dto.difficulty,
        numberOfQuestions: questions.length,
        startTime,
        endTime,
        status: QuizStatus.SCHEDULED,
        userId: adminId,
        categoryId: category.id,
        questions: { create: questions },
      },
      select: {
        id: true,
        title: true,
        description: true,
        difficulty: true,
        numberOfQuestions: true,
        startTime: true,
        endTime: true,
        status: true,
        createdAt: true,
        category: { select: { id: true, name: true } },
      },
    });

    // The quiz is saved even if Redis is down; report it instead of failing the request,
    // otherwise the admin would retry and create a duplicate quiz.
    let notifications: 'scheduled' | 'failed' = 'scheduled';
    try {
      await this.scheduleNotifications(quiz.id, quiz.startTime);
    } catch (error) {
      notifications = 'failed';
      this.logger.error(
        `Quiz ${quiz.id} saved but its notifications could not be queued`,
        error instanceof Error ? error.stack : undefined,
      );
    }

    return { ...quiz, notifications };
  }

  private async scheduleNotifications(
    quizId: string,
    startTime: Date,
  ): Promise<void> {
    const payload: QuizBroadcastJob = {
      quizId,
      startTime: startTime.toISOString(),
    };

    // 1. "New quiz scheduled" email, right now
    await this.notificationsQueue.add('announce', payload, {
      ...DEFAULT_JOB_OPTIONS,
      jobId: broadcastJobId(quizId, 'announce'),
    });

    // 2. Reminder email, 15 minutes before the start. A quiz starting in under
    //    15 minutes skips it: the announcement email already is the heads-up.
    const delay = startTime.getTime() - REMINDER_LEAD_MS - Date.now();
    if (delay > 0) {
      await this.notificationsQueue.add('reminder', payload, {
        ...DEFAULT_JOB_OPTIONS,
        delay,
        jobId: broadcastJobId(quizId, 'reminder'),
      });
    }
  }

  async findAll(
    query: QuizzesQueryDto,
  ): Promise<PaginatedResponse<QuizListItem>> {
    const { page, limit } = query;
    const now = new Date();
    const where = this.buildWhere(query, now);

    // one transaction so the count and the page agree with each other
    const [totalItems, quizzes] = await this.prisma.$transaction([
      this.prisma.quiz.count({ where }),
      this.prisma.quiz.findMany({
        where,
        orderBy: this.buildOrderBy(query),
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
          createdAt: true,
          category: { select: { id: true, name: true } },
        },
      }),
    ]);

    const totalPages = Math.ceil(totalItems / limit);

    return {
      items: quizzes.map((quiz) => ({
        ...quiz,
        phase: this.toPhase(quiz.status, quiz.startTime, quiz.endTime, now),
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

  async findOne(id: string) {
    const quiz = await this.prisma.quiz.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        description: true,
        difficulty: true,
        numberOfQuestions: true,
        startTime: true,
        endTime: true,
        status: true,
        createdAt: true,
        category: { select: { id: true, name: true } },
        createdBy: { select: { firstName: true, lastName: true } },
        questions: {
          select: {
            id: true,
            text: true,
            type: true,
            options: true,
            correctAnswer: true,
          },
          orderBy: { id: 'asc' },
        },
        _count: { select: { quizResults: true } },
      },
    });

    if (!quiz) {
      throw new NotFoundException('Quiz not found.');
    }

    const { _count, ...rest } = quiz;

    return {
      ...rest,
      participants: _count.quizResults,
      phase: this.toPhase(
        quiz.status,
        quiz.startTime,
        quiz.endTime,
        new Date(),
      ),
    };
  }

  // counts for the admin quizzes page header (the dashboard can reuse this too)
  async getSummary(): Promise<QuizzesSummary> {
    const now = new Date();

    const [total, upcoming, live, completed, cancelled] =
      await this.prisma.$transaction([
        this.prisma.quiz.count(),
        this.prisma.quiz.count({ where: this.phaseWhere('upcoming', now) }),
        this.prisma.quiz.count({ where: this.phaseWhere('live', now) }),
        this.prisma.quiz.count({ where: this.phaseWhere('completed', now) }),
        this.prisma.quiz.count({ where: this.phaseWhere('cancelled', now) }),
      ]);

    return { total, upcoming, live, completed, cancelled };
  }

  /**
   * Nothing flips a quiz's stored status to ACTIVE / COMPLETED when its time
   * comes, so the phase is worked out from the start and end times. That keeps
   * the list correct without needing a background job to update rows.
   */
  private toPhase(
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

  // the database-side twin of toPhase(), so filtering and counting agree with what is displayed
  private phaseWhere(phase: QuizPhase, now: Date): Prisma.QuizWhereInput {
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

  private buildWhere(
    { search, phase, difficulty, categoryId }: QuizzesQueryDto,
    now: Date,
  ): Prisma.QuizWhereInput {
    // AND-ing separate conditions stops one filter's OR from clobbering another's
    const and: Prisma.QuizWhereInput[] = [];

    if (phase) and.push(this.phaseWhere(phase, now));
    if (difficulty) and.push({ difficulty });
    if (categoryId) and.push({ categoryId });
    if (search)
      and.push({
        title: { contains: search, mode: Prisma.QueryMode.insensitive },
      });

    return and.length ? { AND: and } : {};
  }

  private buildOrderBy({
    sortBy,
    order,
  }: QuizzesQueryDto): Prisma.QuizOrderByWithRelationInput[] {
    const primary: Prisma.QuizOrderByWithRelationInput =
      sortBy === 'title'
        ? { title: order }
        : sortBy === 'createdAt'
          ? { createdAt: order }
          : { startTime: order };

    // id as a tie-breaker keeps pages stable when many rows share the same value
    return [primary, { id: 'asc' }];
  }
}
