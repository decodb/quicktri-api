import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import {
  DEFAULT_JOB_OPTIONS,
  NotificationKind,
  QUIZ_NOTIFICATIONS_QUEUE,
  QuizBroadcastJob,
  QuizEmailJob,
  USER_BATCH_SIZE,
  emailJobId,
} from './quiz.constants';
import { QuizStatus } from 'src/generated/prisma/enums';
import { PrismaService } from 'src/core/prisma/prisma.service';
import { MailService } from 'src/core/mail/mail.service';

/**
 * Two stages, so one failed email never makes BullMQ resend everyone's:
 *   announce / reminder  ->  pages through verified users and queues one "send" job each
 *   send                 ->  sends one email (retried up to 3 times on its own)
 */
@Processor(QUIZ_NOTIFICATIONS_QUEUE, {
  concurrency: 5,
  limiter: { max: 10, duration: 1000 }, // at most 10 jobs a second, to stay under SMTP provider limits

  // Upstash bills per command, and an idle BullMQ worker polls Redis constantly.
  // A longer blocking wait is safe: a newly added job wakes the worker immediately,
  // and delayed jobs (the 15-minute reminders) wake it when they are due.
  drainDelay: 30, // seconds to wait on an empty queue (default 5)
  stalledInterval: 120_000, // ms between stalled-job checks (default 30s)
})
export class QuizNotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(QuizNotificationsProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    @InjectQueue(QUIZ_NOTIFICATIONS_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async process(job: Job): Promise<void> {
    switch (job.name) {
      case 'announce':
      case 'reminder':
        return this.broadcast(job.name, job.data as QuizBroadcastJob);
      case 'send':
        return this.sendOne(job.data as QuizEmailJob);
      default:
        this.logger.warn(`Ignoring unknown job "${job.name}"`);
    }
  }

  private async broadcast(
    kind: NotificationKind,
    data: QuizBroadcastJob,
  ): Promise<void> {
    const quiz = await this.prisma.quiz.findUnique({
      where: { id: data.quizId },
      select: {
        id: true,
        title: true,
        startTime: true,
        endTime: true,
        status: true,
      },
    });

    // Jobs can sit in Redis for days. Re-check the quiz so nobody gets an email
    // about a quiz that was cancelled, rescheduled or has already started.
    const stale =
      !quiz ||
      quiz.status !== QuizStatus.SCHEDULED ||
      quiz.startTime.toISOString() !== data.startTime ||
      (kind === 'reminder' && quiz.startTime.getTime() <= Date.now());

    if (stale) {
      this.logger.log(
        `Skipping ${kind} for quiz ${data.quizId}: no longer scheduled as queued`,
      );
      return;
    }

    let cursor: string | undefined;

    while (true) {
      const users = await this.prisma.user.findMany({
        where: { isVerified: true }, // verified users only
        select: { id: true, email: true, firstName: true },
        orderBy: { id: 'asc' },
        take: USER_BATCH_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });

      if (users.length === 0) break;

      await this.queue.addBulk(
        users.map((user) => ({
          name: 'send',
          data: {
            kind,
            to: user.email,
            firstName: user.firstName,
            quiz: {
              id: quiz.id,
              title: quiz.title,
              startTime: quiz.startTime.toISOString(),
              endTime: quiz.endTime.toISOString(),
            },
          } satisfies QuizEmailJob,
          opts: {
            ...DEFAULT_JOB_OPTIONS,
            jobId: emailJobId(quiz.id, kind, user.id),
          },
        })),
      );

      cursor = users[users.length - 1].id;
      if (users.length < USER_BATCH_SIZE) break;
    }
  }

  private async sendOne(data: QuizEmailJob): Promise<void> {
    const quiz = {
      id: data.quiz.id,
      title: data.quiz.title,
      startTime: new Date(data.quiz.startTime),
      endTime: new Date(data.quiz.endTime),
    };

    // throwing on failure is intended: that is what triggers BullMQ's retry and backoff
    if (data.kind === 'announce') {
      await this.mail.sendQuizAnnouncement({
        to: data.to,
        firstName: data.firstName,
        quiz,
      });
    } else {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call
      await this.mail.sendQuizReminder({
        to: data.to,
        firstName: data.firstName,
        quiz,
      });
    }
  }
}
