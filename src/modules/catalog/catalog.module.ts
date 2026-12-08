import { Module } from '@nestjs/common';
import { CategoriesController, ModifierGroupsController, ProductsController } from './catalog.controller.js';
import { CategoriesService } from './categories.service.js';
import { ModifiersService } from './modifiers.service.js';
import { PhotosController, ProductImagesController } from './product-images.controller.js';
import { ProductImagesService } from './product-images.service.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [CategoriesController, ProductsController, ModifierGroupsController, ProductImagesController, PhotosController],
  providers: [CategoriesService, ProductsService, ModifiersService, ProductImagesService],
  exports: [ProductsService],
})
export class CatalogModule {}
