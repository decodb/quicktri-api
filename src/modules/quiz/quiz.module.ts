import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { QuizNotificationsProcessor } from './quiz-notifications.processor';
import { QUIZ_NOTIFICATIONS_QUEUE } from './quiz.constants';
import { QuizController } from './quiz.controller';
import { QuizService } from './quiz.service';
import { MailModule } from 'src/core/mail/mail.module';
import { TriviaService } from 'src/integrations/trivia/trivia.service';
import { CategoryService } from '../category/category.service';
import { TriviaModule } from 'src/integrations/trivia/trivia.module';
import { CategoryController } from '../category/category.controller';

@Module({
  imports: [
    BullModule.registerQueue({ name: QUIZ_NOTIFICATIONS_QUEUE }),
    MailModule,
    TriviaModule,
  ],
  controllers: [QuizController, CategoryController],
  providers: [
    QuizService,
    QuizNotificationsProcessor,
    TriviaService,
    CategoryService,
  ],
  exports: [QuizService],
})
export class QuizModule {}
