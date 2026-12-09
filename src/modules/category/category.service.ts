import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';

import { PrismaService } from 'src/core/prisma/prisma.service';
import {
  TriviaService,
  QuestionCounts,
} from 'src/integrations/trivia/trivia.service';
import { CategoriesQueryDto } from './dto/categories-query.dto';
import { PaginatedResponse } from 'src/common/interfaces/paginated-response.interface';
import { Prisma } from 'src/generated/prisma/client';

// Response for the admin categories overview
export interface CategoryOverviewItem {
  id: string;
  name: string;
  triviaId: number;
  quizCount: number;
}

// Response after syncing categories from Open Trivia DB
export interface CategorySyncResult {
  total: number;
  added: number;
}

// Response containing question availability for a category
export interface CategoryAvailability extends QuestionCounts {
  categoryId: string;
}

@Injectable()
export class CategoryService implements OnModuleInit {
  private readonly logger = new Logger(CategoryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly trivia: TriviaService,
  ) {}

  // Fill the category table on first boot only.
  // Never block app startup if the Trivia API is unavailable.
  async onModuleInit(): Promise<void> {
    try {
      if ((await this.prisma.category.count()) === 0) {
        await this.syncFromTrivia();
      }
    } catch (error) {
      this.logger.warn(
        `Could not sync trivia categories: ${
          error instanceof Error ? error.message : error
        }`,
      );
    }
  }

  // Plain category list for dropdowns.
  findAll() {
    return this.prisma.category.findMany({
      select: {
        id: true,
        name: true,
      },
      orderBy: {
        name: 'asc',
      },
    });
  }

  // Synchronise categories from Open Trivia DB.
  // Returns the total number of categories and how many were newly added.
  async syncFromTrivia(): Promise<CategorySyncResult> {
    const categories = await this.trivia.fetchCategories();

    const existing = await this.prisma.category.findMany({
      select: {
        triviaId: true,
      },
    });

    const known = new Set(existing.map((category) => category.triviaId));

    await this.prisma.$transaction(
      categories.map((category) =>
        this.prisma.category.upsert({
          where: {
            triviaId: category.id,
          },
          update: {
            name: category.name,
          },
          create: {
            triviaId: category.id,
            name: category.name,
          },
        }),
      ),
    );

    const added = categories.filter(
      (category) => !known.has(category.id),
    ).length;

    this.logger.log(
      `Synced ${categories.length} trivia categories (${added} new)`,
    );

    return {
      total: categories.length,
      added,
    };
  }

  // Admin categories overview with search, sorting and pagination.
  async findOverview(
    query: CategoriesQueryDto,
  ): Promise<PaginatedResponse<CategoryOverviewItem>> {
    const { page, limit, search, sortBy, order } = query;

    const where: Prisma.CategoryWhereInput = search
      ? {
          name: {
            contains: search,
            mode: Prisma.QueryMode.insensitive,
          },
        }
      : {};

    const orderBy: Prisma.CategoryOrderByWithRelationInput[] = [
      sortBy === 'quizCount' ? { quizzes: { _count: order } } : { name: order },
      { id: 'asc' },
    ];

    const [totalItems, categories] = await this.prisma.$transaction([
      this.prisma.category.count({ where }),

      this.prisma.category.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          name: true,
          triviaId: true,
          _count: {
            select: {
              quizzes: true,
            },
          },
        },
      }),
    ]);

    const totalPages = Math.ceil(totalItems / limit);

    return {
      items: categories.map(({ _count, ...category }) => ({
        ...category,
        quizCount: _count.quizzes,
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

  // Get the number of available questions for a specific category.
  async getAvailability(id: string): Promise<CategoryAvailability> {
    const category = await this.prisma.category.findUnique({
      where: {
        id,
      },
      select: {
        id: true,
        triviaId: true,
      },
    });

    if (!category) {
      throw new NotFoundException('Category not found.');
    }

    const counts = await this.trivia.fetchQuestionCounts(category.triviaId);

    return {
      categoryId: category.id,
      ...counts,
    };
  }
}
