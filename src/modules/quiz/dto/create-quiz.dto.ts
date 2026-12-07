import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Difficulty } from 'src/generated/prisma/enums';

export class CreateQuizDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsUUID()
  categoryId!: string;

  @IsEnum(Difficulty)
  difficulty!: Difficulty;

  // Open Trivia DB returns at most 50 questions per request
  @IsInt()
  @Min(1)
  @Max(50)
  numberOfQuestions!: number;

  // send ISO 8601 with a timezone, e.g. new Date(...).toISOString()
  @IsDateString()
  startTime!: string;

  @IsDateString()
  endTime!: string;
}
