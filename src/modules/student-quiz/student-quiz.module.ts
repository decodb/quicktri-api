import { Module } from '@nestjs/common';
import { StudentQuizService } from './student-quiz.service';
import { StudentQuizController } from './student-quiz.controller';
import { QuizModule } from '../quiz/quiz.module';

@Module({
  imports: [QuizModule],
  controllers: [StudentQuizController],
  providers: [StudentQuizService],
})
export class StudentQuizModule {}
