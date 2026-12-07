import { Module } from '@nestjs/common';
import { CategoryService } from './category.service';
import { CategoryController } from './category.controller';
import { TriviaModule } from 'src/integrations/trivia/trivia.module';

@Module({
  imports: [TriviaModule],
  controllers: [CategoryController],
  providers: [CategoryService],
})
export class CategoryModule {}
