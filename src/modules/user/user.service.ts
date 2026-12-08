import { Injectable } from '@nestjs/common';
import { UsersQueryDto } from './dto/users-query.dto';
import { PrismaService } from 'src/core/prisma/prisma.service';
import { PaginatedResponse } from 'src/common/interfaces/paginated-response.interface';
import { Prisma, Role } from 'src/generated/prisma/client';

export interface UserListItem {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
  isVerified: boolean;
  joinedAt: Date;
  lastActiveAt: Date | null;
  avatarUrl: string | null;
}

export interface UsersSummary {
  total: number;
  verified: number;
  unverified: number;
  admins: number;
}

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  // ...your existing methods

  async findAll(
    query: UsersQueryDto,
  ): Promise<PaginatedResponse<UserListItem>> {
    const { page, limit } = query;
    const where = this.buildWhere(query);

    // one transaction so the count and the page agree with each other
    const [totalItems, users] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: this.buildOrderBy(query),
        skip: (page - 1) * limit,
        take: limit,
        // explicit select: passwordHash and friends can never leak into this response
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          role: true,
          isVerified: true,
          joinedAt: true,
          lastActiveAt: true,
          profileImage: { select: { url: true } }, // adjust to your relation name
        },
      }),
    ]);

    const totalPages = Math.ceil(totalItems / limit);

    return {
      items: users.map(({ profileImage, ...user }) => ({
        ...user,
        avatarUrl: profileImage?.url ?? null,
      })),
      meta: {
        currentPage: page,
        itemsPerPage: limit,
        totalItems,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  // counts for the admin users page header (and handy for the dashboard later)
  async getSummary(): Promise<UsersSummary> {
    const [total, verified, admins] = await this.prisma.$transaction([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { isVerified: true } }),
      this.prisma.user.count({ where: { role: Role.ADMIN } }),
    ]);

    return { total, verified, unverified: total - verified, admins };
  }

  private buildWhere({
    search,
    role,
    status,
  }: UsersQueryDto): Prisma.UserWhereInput {
    const where: Prisma.UserWhereInput = {};

    if (role) where.role = role;
    if (status) where.isVerified = status === 'verified';

    if (search) {
      // every word must match somewhere (name or email); capped so a huge query stays cheap
      const terms = search.split(/\s+/).filter(Boolean).slice(0, 5);

      where.AND = terms.map((term) => ({
        OR: [
          { firstName: { contains: term, mode: Prisma.QueryMode.insensitive } },
          { lastName: { contains: term, mode: Prisma.QueryMode.insensitive } },
          { email: { contains: term, mode: Prisma.QueryMode.insensitive } },
        ],
      }));
    }

    return where;
  }

  private buildOrderBy({
    sortBy,
    order,
  }: UsersQueryDto): Prisma.UserOrderByWithRelationInput[] {
    const primary: Prisma.UserOrderByWithRelationInput =
      sortBy === 'lastActiveAt'
        ? { lastActiveAt: { sort: order, nulls: 'last' } } // never-active users always at the bottom
        : sortBy === 'firstName'
          ? { firstName: order }
          : sortBy === 'email'
            ? { email: order }
            : { joinedAt: order };

    // id as a tie-breaker keeps pages stable when many rows share the same value
    return [primary, { id: 'asc' }];
  }
}
