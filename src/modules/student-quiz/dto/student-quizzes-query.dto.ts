import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from 'src/common/dto/paginated-query.dto';
import { Difficulty } from 'src/generated/prisma/enums';

// students never see cancelled quizzes
export const STUDENT_QUIZ_PHASES = ['upcoming', 'live', 'completed'] as const;
export type StudentQuizPhase = (typeof STUDENT_QUIZ_PHASES)[number];

export const STUDENT_QUIZ_SORT_FIELDS = ['startTime', 'title'] as const;
export type StudentQuizSortField = (typeof STUDENT_QUIZ_SORT_FIELDS)[number];

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// page and limit come from PaginationQueryDto (page = 1, limit = 15, max 100)
export class StudentQuizzesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(STUDENT_QUIZ_PHASES, {
    message: `Phase must be one of: ${STUDENT_QUIZ_PHASES.join(', ')}. `,
  })
  phase?: StudentQuizPhase;

  @IsOptional()
  @IsEnum(Difficulty, { message: 'Difficulty must be EASY, MEDIUM or HARD. ' })
  difficulty?: Difficulty;

  @IsOptional()
  @IsIn(STUDENT_QUIZ_SORT_FIELDS, {
    message: `Sort by must be one of: ${STUDENT_QUIZ_SORT_FIELDS.join(', ')}. `,
  })
  sortBy: StudentQuizSortField = 'startTime';

  @IsOptional()
  @IsIn(['asc', 'desc'], { message: 'Order must be asc or desc. ' })
  order: 'asc' | 'desc' = 'desc';
}
