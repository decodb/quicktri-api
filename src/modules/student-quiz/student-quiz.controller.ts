import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Role } from 'src/generated/prisma/enums';

import { StudentQuizService } from './student-quiz.service';
import { StudentQuizzesQueryDto } from './dto/student-quizzes-query.dto';

export interface JwtPayload {
  userId: string;
  email: string;
  role: Role;
}

@Controller('student/quizzes')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StudentQuizController {
  constructor(private readonly studentQuizService: StudentQuizService) {}

  // GET /student/quizzes?phase=live&search=...&page=1&limit=15
  @Get()
  @Roles(Role.STUDENT)
  findAll(
    @Query() query: StudentQuizzesQueryDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.studentQuizService.findAll(query, user.userId);
  }

  // GET /student/quizzes/summary -> { total, upcoming, live, completed }
  @Get('summary')
  @Roles(Role.STUDENT)
  getSummary() {
    return this.studentQuizService.getSummary();
  }
}
