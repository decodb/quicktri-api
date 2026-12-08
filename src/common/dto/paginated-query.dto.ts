import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Page number must be an integer. ' })
  @Min(1, { message: 'Page must atleast be 1. ' })
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit number must be an integer. ' })
  @Min(1, { message: 'Page must atleast be 1. ' })
  @Max(100, { message: `Limit can't exceed 100` })
  limit: number = 15;
}
