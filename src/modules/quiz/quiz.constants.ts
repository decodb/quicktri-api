import { JobsOptions } from 'bullmq';

export const QUIZ_NOTIFICATIONS_QUEUE = 'quiz-notifications';

export const REMINDER_LEAD_MS = 15 * 60 * 1000; // reminder goes out 15 minutes before start
export const USER_BATCH_SIZE = 200; // verified users loaded per page when fanning out emails

export type NotificationKind = 'announce' | 'reminder';

// payload of the two "broadcast" jobs (announce / reminder)
export interface QuizBroadcastJob {
  quizId: string;
  startTime: string; // ISO, used to detect a quiz that was rescheduled after the job was queued
}

// payload of the per-recipient "send" job
export interface QuizEmailJob {
  kind: NotificationKind;
  to: string;
  firstName: string;
  quiz: { id: string; title: string; startTime: string; endTime: string };
}

export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: true,
  removeOnFail: 100, // keep the last 100 failures around for debugging
};

// BullMQ custom job ids must not contain ':', so use underscores.
// Deterministic ids also make it possible to cancel a quiz's jobs later and
// stop the same job being queued twice.
export const broadcastJobId = (quizId: string, kind: NotificationKind) =>
  `quiz_${quizId}_${kind}`;

export const emailJobId = (
  quizId: string,
  kind: NotificationKind,
  userId: string,
) => `quiz_${quizId}_${kind}_${userId}`;
