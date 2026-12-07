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

export interface GeneratedQuestion {
  text: string;
  type: QuestionType;
  options: string[];
  correctAnswer: string;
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

  async fetchCategories(): Promise<OpenTdbCategory[]> {
    const data = await this.request<{ trivia_categories: OpenTdbCategory[] }>(
      '/api_category.php',
    );
    return data.trivia_categories;
  }

  async fetchQuestions(params: {
    amount: number;
    triviaCategoryId: number;
    difficulty: Difficulty;
  }): Promise<GeneratedQuestion[]> {
    // No `type` param, so we get a mix of multiple choice and true/false.
    // url3986 encoding avoids HTML entities like &quot; in the text.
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
        // 3/4 session token problems, 5 rate limited
        throw new ServiceUnavailableException(
          'The trivia service is busy right now. Please try again in a few seconds.',
        );
    }

    return data.results.map((q) => this.toQuestion(q));
  }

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

  // Open Trivia DB allows 1 request per 5 seconds per IP, so one polite retry on a rate limit.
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

    const body = (await res.json()) as T & { response_code?: number };

    if (body.response_code === 5 && canRetry) {
      await sleep(5500);
      return this.request<T>(path, false);
    }

    return body;
  }
}
