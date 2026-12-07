import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard'; // adjust path
import { CategoryService } from './category.service';

@Controller('categories')
@UseGuards(JwtAuthGuard)
export class CategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  // feeds the category dropdown on the admin "create quiz" form
  @Get()
  findAll() {
    return this.categoryService.findAll();
  }
}
