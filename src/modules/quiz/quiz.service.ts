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
import { QuizStatus } from 'src/generated/prisma/enums';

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
}
