import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import { Difficulty, QuestionType } from 'src/generated/prisma/enums';

interface OpenTdbCategory {
  id: number;
  name: string;
}

interface OpenTdbQuestion {
  type: 'multiple' | 'boolean';
  difficulty: string;
  category: string;
  question: string;
  correct_answer: string;
  incorrect_answers: string[];
}

interface OpenTdbResponse {
  response_code: number;
  results: OpenTdbQuestion[];
}

interface OpenTdbCountResponse {
  category_question_count: {
    total_question_count: number;
    total_easy_question_count: number;
    total_medium_question_count: number;
    total_hard_question_count: number;
  };
}

export interface GeneratedQuestion {
  text: string;
  type: QuestionType;
  options: string[];
  correctAnswer: string;
}

export interface QuestionCounts {
  total: number;
  easy: number;
  medium: number;
  hard: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];

  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  return copy;
}

@Injectable()
export class TriviaService {
  private readonly logger = new Logger(TriviaService.name);
  private readonly baseUrl = 'https://opentdb.com';

  // Fetch all available categories from Open Trivia DB.
  async fetchCategories(): Promise<OpenTdbCategory[]> {
    const data = await this.request<{
      trivia_categories: OpenTdbCategory[];
    }>('/api_category.php');

    return data.trivia_categories;
  }

  // Fetch available question counts for a category,
  // broken down by difficulty.
  async fetchQuestionCounts(triviaCategoryId: number): Promise<QuestionCounts> {
    const data = await this.request<OpenTdbCountResponse>(
      `/api_count.php?category=${triviaCategoryId}`,
    );

    const counts = data.category_question_count;

    return {
      total: counts.total_question_count,
      easy: counts.total_easy_question_count,
      medium: counts.total_medium_question_count,
      hard: counts.total_hard_question_count,
    };
  }

  // Generate trivia questions based on category, difficulty and amount.
  async fetchQuestions(params: {
    amount: number;
    triviaCategoryId: number;
    difficulty: Difficulty;
  }): Promise<GeneratedQuestion[]> {
    // No type parameter, so we get a mix of MCQ and true/false.
    // URL3986 encoding avoids HTML entities in question text.
    const query = new URLSearchParams({
      amount: String(params.amount),
      category: String(params.triviaCategoryId),
      difficulty: params.difficulty.toLowerCase(),
      encode: 'url3986',
    });

    const data = await this.request<OpenTdbResponse>(`/api.php?${query}`);

    switch (data.response_code) {
      case 0:
        break;

      case 1:
        throw new BadRequestException(
          'There are not enough trivia questions for that category and difficulty. Try fewer questions or a different category or difficulty.',
        );

      case 2:
        throw new BadRequestException('Invalid trivia request.');

      default:
        // 3/4 session token problems, 5 rate limited.
        throw new ServiceUnavailableException(
          'The trivia service is busy right now. Please try again in a few seconds.',
        );
    }

    return data.results.map((question) => this.toQuestion(question));
  }

  // Convert an Open Trivia DB question into our application format.
  private toQuestion(q: OpenTdbQuestion): GeneratedQuestion {
    const decode = (value: string) => decodeURIComponent(value);

    const correctAnswer = decode(q.correct_answer);
    const isBoolean = q.type === 'boolean';

    return {
      text: decode(q.question),
      type: isBoolean ? QuestionType.TRUE_FALSE : QuestionType.MCQ,
      options: isBoolean
        ? ['True', 'False']
        : shuffle([correctAnswer, ...q.incorrect_answers.map(decode)]),
      correctAnswer,
    };
  }

  // Shared HTTP request helper.
  // Handles timeouts, network failures and rate-limit retries.
  private async request<T>(path: string, canRetry = true): Promise<T> {
    let res: Awaited<ReturnType<typeof fetch>>;

    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        signal: AbortSignal.timeout(8000),
      });
    } catch (error) {
      this.logger.error(
        `Open Trivia DB request failed: ${path}`,
        error instanceof Error ? error.stack : undefined,
      );

      throw new ServiceUnavailableException(
        'Could not reach the trivia service. Please try again.',
      );
    }

    // Open Trivia DB allows one request every 5 seconds per IP.
    if (res.status === 429 && canRetry) {
      await sleep(5500);
      return this.request<T>(path, false);
    }

    if (!res.ok) {
      this.logger.error(`Open Trivia DB responded ${res.status} for ${path}`);

      throw new ServiceUnavailableException(
        'The trivia service is unavailable right now.',
      );
    }

    const body = (await res.json()) as T & {
      response_code?: number;
    };

    // Retry once if Open Trivia DB reports rate limiting.
    if (body.response_code === 5 && canRetry) {
      await sleep(5500);
      return this.request<T>(path, false);
    }

    return body;
  }
}
