import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from 'src/core/prisma/prisma.service';
import { TriviaService } from 'src/integrations/trivia/trivia.service';

@Injectable()
export class CategoryService implements OnModuleInit {
  private readonly logger = new Logger(CategoryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly trivia: TriviaService,
  ) {}

  // Fill the category table on first boot only, so dev restarts don't burn the
  // trivia API's rate limit. Never block app startup if the API is down.
  async onModuleInit(): Promise<void> {
    try {
      if ((await this.prisma.category.count()) === 0) {
        await this.syncFromTrivia();
      }
    } catch (error) {
      this.logger.warn(
        `Could not sync trivia categories: ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  async syncFromTrivia(): Promise<void> {
    const categories = await this.trivia.fetchCategories();

    await this.prisma.$transaction(
      categories.map((c) =>
        this.prisma.category.upsert({
          where: { triviaId: c.id },
          update: { name: c.name },
          create: { triviaId: c.id, name: c.name },
        }),
      ),
    );

    this.logger.log(`Synced ${categories.length} trivia categories`);
  }

  findAll() {
    return this.prisma.category.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }
}
