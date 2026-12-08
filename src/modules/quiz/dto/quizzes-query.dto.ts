import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/dto/paginated-query.dto';
import { Difficulty } from 'src/generated/prisma/enums';

export const QUIZ_PHASES = [
  'upcoming',
  'live',
  'completed',
  'cancelled',
] as const;
export type QuizPhase = (typeof QUIZ_PHASES)[number];

export const QUIZ_SORT_FIELDS = ['startTime', 'createdAt', 'title'] as const;
export type QuizSortField = (typeof QUIZ_SORT_FIELDS)[number];

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// page and limit come from PaginationQueryDto (page = 1, limit = 15, max 100)
export class QuizzesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  // derived from the quiz times, not only the stored status (see phaseWhere in the service)
  @IsOptional()
  @IsIn(QUIZ_PHASES, {
    message: `Phase must be one of: ${QUIZ_PHASES.join(', ')}. `,
  })
  phase?: QuizPhase;

  @IsOptional()
  @IsEnum(Difficulty, { message: 'Difficulty must be EASY, MEDIUM or HARD. ' })
  difficulty?: Difficulty;

  @IsOptional()
  @IsUUID('all', { message: 'Category id must be a valid id. ' })
  categoryId?: string;

  @IsOptional()
  @IsIn(QUIZ_SORT_FIELDS, {
    message: `Sort by must be one of: ${QUIZ_SORT_FIELDS.join(', ')}. `,
  })
  sortBy: QuizSortField = 'startTime';

  @IsOptional()
  @IsIn(['asc', 'desc'], { message: 'Order must be asc or desc. ' })
  order: 'asc' | 'desc' = 'desc';
}
