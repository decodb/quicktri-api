import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from 'src/common/dto/paginated-query.dto';

export const CATEGORY_SORT_FIELDS = ['name', 'quizCount'] as const;
export type CategorySortField = (typeof CATEGORY_SORT_FIELDS)[number];

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// page and limit come from PaginationQueryDto (page = 1, limit = 15, max 100)
export class CategoriesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(CATEGORY_SORT_FIELDS, {
    message: `Sort by must be one of: ${CATEGORY_SORT_FIELDS.join(', ')}. `,
  })
  sortBy: CategorySortField = 'name';

  @IsOptional()
  @IsIn(['asc', 'desc'], { message: 'Order must be asc or desc. ' })
  order: 'asc' | 'desc' = 'asc';
}
