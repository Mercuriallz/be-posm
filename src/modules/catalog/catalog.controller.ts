import type { AuthUser } from '../../common/auth/auth-user.js';
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../../generated/prisma/client.js';
import { CurrentUser, Roles } from '../../common/auth/decorators.js';
import { CursorQuery } from '../../common/pagination.js';
import { CategoriesService } from './categories.service.js';
import { ModifiersService } from './modifiers.service.js';
import { ProductsService } from './products.service.js';
import {
  CreateCategoryDto, CreateModifierGroupDto, CreateProductDto, CreateVariantDto, ModifierOptionInput, ProductListQuery,
  SetAvailabilityDto, SetOutletPricesDto, SetProductModifierGroupsDto, UpdateCategoryDto, UpdateModifierGroupDto, UpdateModifierOptionDto,
  UpdateProductDto, UpdateVariantDto,
} from './catalog.dto.js';

const uuid = () => new ParseUUIDPipe();

// Baca: semua peran. Tulis: hanya owner (manajer hanya melihat, sesuai PRD Web).

@ApiTags('Katalog') @ApiBearerAuth()
@Idempotent()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly s: CategoriesService) {}
  @Get() list() { return this.s.list(); }
  @Get(':id') get(@Param('id', uuid()) id: string) { return this.s.get(id); }
  @Post() @Roles(Role.OWNER) create(@Body() dto: CreateCategoryDto) { return this.s.create(dto); }
  @Patch(':id') @Roles(Role.OWNER) update(@Param('id', uuid()) id: string, @Body() dto: UpdateCategoryDto) { return this.s.update(id, dto); }
  @Delete(':id') @Roles(Role.OWNER) remove(@Param('id', uuid()) id: string) { return this.s.remove(id); }
}

@ApiTags('Katalog') @ApiBearerAuth()
@Idempotent()
@Controller('products')
export class ProductsController {
  constructor(private readonly s: ProductsService) {}

  @Get() list(@Query() q: ProductListQuery) { return this.s.list(q); }
  @Get(':id') get(@Param('id', uuid()) id: string) { return this.s.get(id); }
  @Post() @Roles(Role.OWNER) create(@Body() dto: CreateProductDto) { return this.s.create(dto); }
  @Patch(':id') @Roles(Role.OWNER) update(@Param('id', uuid()) id: string, @Body() dto: UpdateProductDto) { return this.s.update(id, dto); }
  @Delete(':id') @Roles(Role.OWNER) remove(@Param('id', uuid()) id: string) { return this.s.remove(id); }

  @Get(':id/variants') variants(@Param('id', uuid()) id: string) { return this.s.listVariants(id); }
  @Post(':id/variants') @Roles(Role.OWNER)
  addVariant(@Param('id', uuid()) id: string, @Body() dto: CreateVariantDto) { return this.s.addVariant(id, dto); }
  @Patch(':id/variants/:variantId') @Roles(Role.OWNER)
  updateVariant(@Param('id', uuid()) id: string, @Param('variantId', uuid()) variantId: string, @Body() dto: UpdateVariantDto) {
    return this.s.updateVariant(id, variantId, dto);
  }
  @Delete(':id/variants/:variantId') @Roles(Role.OWNER)
  removeVariant(@Param('id', uuid()) id: string, @Param('variantId', uuid()) variantId: string) {
    return this.s.removeVariant(id, variantId);
  }

  @Put(':id/modifier-groups') @Roles(Role.OWNER)
  setGroups(@Param('id', uuid()) id: string, @Body() dto: SetProductModifierGroupsDto) {
    return this.s.setModifierGroups(id, dto.groupIds);
  }
  // Semua peran, termasuk kasir: dibatasi ke outlet tugasnya di service.
  @Put(':id/availability')
  setAvailability(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string, @Body() dto: SetAvailabilityDto) {
    return this.s.setAvailability(u, id, dto.outletId, dto.isAvailable);
  }
  @Put(':id/outlet-prices') @Roles(Role.OWNER)
  setPrices(@Param('id', uuid()) id: string, @Body() dto: SetOutletPricesDto) {
    return this.s.setOutletPrices(id, dto.prices);
  }
}

@ApiTags('Katalog') @ApiBearerAuth()
@Idempotent()
@Controller('modifier-groups')
export class ModifierGroupsController {
  constructor(private readonly s: ModifiersService) {}

  @Get() list(@Query() q: CursorQuery) { return this.s.list(q); }
  @Get(':id') get(@Param('id', uuid()) id: string) { return this.s.get(id); }
  @Post() @Roles(Role.OWNER) create(@Body() dto: CreateModifierGroupDto) { return this.s.create(dto); }
  @Patch(':id') @Roles(Role.OWNER) update(@Param('id', uuid()) id: string, @Body() dto: UpdateModifierGroupDto) { return this.s.update(id, dto); }
  @Delete(':id') @Roles(Role.OWNER) remove(@Param('id', uuid()) id: string) { return this.s.remove(id); }

  @Post(':id/options') @Roles(Role.OWNER)
  addOption(@Param('id', uuid()) id: string, @Body() dto: ModifierOptionInput) { return this.s.addOption(id, dto); }
  @Patch(':id/options/:optionId') @Roles(Role.OWNER)
  updateOption(@Param('id', uuid()) id: string, @Param('optionId', uuid()) optionId: string, @Body() dto: UpdateModifierOptionDto) {
    return this.s.updateOption(id, optionId, dto);
  }
  @Delete(':id/options/:optionId') @Roles(Role.OWNER)
  removeOption(@Param('id', uuid()) id: string, @Param('optionId', uuid()) optionId: string) {
    return this.s.removeOption(id, optionId);
  }
}
