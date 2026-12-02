import { Module } from '@nestjs/common';
import { CategoriesController, ModifierGroupsController, ProductsController } from './catalog.controller.js';
import { CategoriesService } from './categories.service.js';
import { ModifiersService } from './modifiers.service.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [CategoriesController, ProductsController, ModifierGroupsController],
  providers: [CategoriesService, ProductsService, ModifiersService],
  exports: [ProductsService],
})
export class CatalogModule {}
