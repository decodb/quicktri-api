import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from 'src/common/dto/paginated-query.dto';
import { Role } from 'src/generated/prisma/enums';

export const USER_SORT_FIELDS = [
  'joinedAt',
  'firstName',
  'email',
  'lastActiveAt',
] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// page and limit come from PaginationQueryDto (page = 1, limit = 15, max 100)
export class UsersQueryDto extends PaginationQueryDto {
  // matches first name, last name or email; several words must ALL match ("john doe")
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsEnum(Role, { message: 'Role must be STUDENT or ADMIN. ' })
  role?: Role;

  @IsOptional()
  @IsIn(['verified', 'unverified'], {
    message: 'Status must be verified or unverified. ',
  })
  status?: 'verified' | 'unverified';

  @IsOptional()
  @IsIn(USER_SORT_FIELDS, {
    message: `Sort by must be one of: ${USER_SORT_FIELDS.join(', ')}. `,
  })
  sortBy: UserSortField = 'joinedAt';

  @IsOptional()
  @IsIn(['asc', 'desc'], { message: 'Order must be asc or desc. ' })
  order: 'asc' | 'desc' = 'desc';
}
