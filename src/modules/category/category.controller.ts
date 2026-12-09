import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard'; // adjust path
import { CategoryService } from './category.service';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from 'src/generated/prisma/enums';
import { CategoriesQueryDto } from './dto/categories-query.dto';

@Controller('categories')
@UseGuards(JwtAuthGuard)
export class CategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  // feeds the category dropdown on the admin "create quiz" form
  @Get()
  findAll() {
    return this.categoryService.findAll();
  }

  // GET /categories/overview?page=1&limit=15&search=science&sortBy=quizCount&order=desc
  @Get('overview')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  findOverview(@Query() query: CategoriesQueryDto) {
    return this.categoryService.findOverview(query);
  }

  // POST /categories/sync -> { total, added }: pulls the latest category list from Open Trivia DB
  @Post('sync')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  sync() {
    return this.categoryService.syncFromTrivia();
  }

  // GET /categories/:id/availability -> { categoryId, total, easy, medium, hard }
  @Get(':id/availability')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getAvailability(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.categoryService.getAvailability(id);
  }
}
