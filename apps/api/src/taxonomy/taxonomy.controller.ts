import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { TaxonomyService } from './taxonomy.service.js';
import { CreateTopicDto, CreateCategoryDto, CreateSubcategoryDto, CreateTagDto, TagQueryDto, UpdateCategoryDto, UpdateSubcategoryDto, UpdateTagDto } from './dto/taxonomy.dto.js';

@ApiTags('taxonomy')
@ApiBearerAuth()
@Controller()
export class TaxonomyController {
  constructor(private readonly svc: TaxonomyService) {}

  @Get('categories') @RequirePermissions('categories.read')
  categories() {
    return this.svc.categories();
  }
  @Post('categories') @RequirePermissions('categories.create')
  createCategory(@Body() dto: CreateCategoryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.createCategory(dto, u);
  }
  @Patch('categories/:id') @RequirePermissions('categories.update')
  updateCategory(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCategoryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateCategory(id, dto, u);
  }
  @Delete('categories/:id') @HttpCode(204) @RequirePermissions('categories.delete')
  deleteCategory(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.deleteCategory(id, u);
  }
  @Post('categories/:id/subcategories') @RequirePermissions('categories.create')
  createSub(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateSubcategoryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.createSubcategory(id, dto, u);
  }
  @Patch('subcategories/:id') @HttpCode(204) @RequirePermissions('categories.update')
  updateSub(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSubcategoryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateSubcategory(id, dto, u);
  }
  @Delete('subcategories/:id') @HttpCode(204) @RequirePermissions('categories.delete')
  deleteSub(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.deleteSubcategory(id, u);
  }

  @Get('topics/suggestions') @RequirePermissions('tags.create')
  topicSuggestions() {
    return this.svc.topicSuggestions();
  }
  @Post('topics') @RequirePermissions('tags.create')
  createTopic(@Body() dto: CreateTopicDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.createTopic(dto, u);
  }
  @Get('tags') @RequirePermissions('tags.read')
  tags(@Query() q: TagQueryDto) {
    return this.svc.tags(q);
  }
  @Post('tags') @RequirePermissions('tags.create')
  createTag(@Body() dto: CreateTagDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.createTag(dto, u);
  }
  @Patch('tags/:id') @RequirePermissions('tags.update')
  updateTag(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTagDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateTag(id, dto, u);
  }
  @Delete('tags/:id') @HttpCode(204) @RequirePermissions('tags.delete')
  deleteTag(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.deleteTag(id, u);
  }
}
