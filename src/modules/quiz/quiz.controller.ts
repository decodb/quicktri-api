import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator'; // adjust paths
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateQuizDto } from './dto/create-quiz.dto';
import { QuizService } from './quiz.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Role } from 'src/generated/prisma/enums';
import { QuizzesQueryDto } from './dto/quizzes-query.dto';

export interface JwtPayload {
  userId: string;
  email: string;
  role: Role;
}

@Controller('quizzes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class QuizController {
  constructor(private readonly quizService: QuizService) {}

  @Post()
  create(@Body() dto: CreateQuizDto, @CurrentUser() user: JwtPayload) {
    console.log(user);
    return this.quizService.create(dto, user.userId);
  }

  @Get()
  findAll(@Query() query: QuizzesQueryDto) {
    return this.quizService.findAll(query);
  }

  // GET /quizzes/summary -> { total, upcoming, live, completed, cancelled }
  @Get('summary')
  getSummary() {
    return this.quizService.getSummary();
  }

  @Get(':id')
  @Roles(Role.ADMIN)
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.quizService.findOne(id);
  }
}
