import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { KEY_HEADER } from '../../common/idempotency/key-header.js';
import { Role } from '../../generated/prisma/client.js';
import { CurrentUser, Roles } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { IngredientsService } from './ingredients.service.js';
import { StocksService } from './stocks.service.js';
import { OpnamesService } from './opnames.service.js';
import {
  CreateIngredientDto, CreateOpnameDto, CreateStockInDto, IngredientListQuery, MovementListQuery, OpnameListQuery,
  ProductStatusQuery, SetRecipeDto, StockListQuery, UpdateIngredientDto, UpdateOpnameDto,
} from './inventory.dto.js';

const uuid = () => new ParseUUIDPipe();

// Baca: semua peran (dibatasi ke outlet yang ditugaskan). Master bahan & resep: owner. Stok masuk & opname: owner/manajer.

@ApiTags('Inventori') @ApiBearerAuth()
@Idempotent()
@Controller('ingredients')
export class IngredientsController {
  constructor(private readonly s: IngredientsService) {}
  @Get() list(@Query() q: IngredientListQuery) { return this.s.list(q); }
  @Get(':id') get(@Param('id', uuid()) id: string) { return this.s.get(id); }
  @Post() @Roles(Role.OWNER) create(@Body() dto: CreateIngredientDto) { return this.s.create(dto); }
  @Patch(':id') @Roles(Role.OWNER) update(@Param('id', uuid()) id: string, @Body() dto: UpdateIngredientDto) { return this.s.update(id, dto); }
  @Delete(':id') @Roles(Role.OWNER) remove(@Param('id', uuid()) id: string) { return this.s.remove(id); }
}

@ApiTags('Inventori') @ApiBearerAuth()
@Idempotent()
@Controller('products/:id/recipe')
export class RecipeController {
  constructor(private readonly s: IngredientsService) {}
  @Get() get(@Param('id', uuid()) id: string) { return this.s.getRecipe(id); }
  @Put() @Roles(Role.OWNER) set(@Param('id', uuid()) id: string, @Body() dto: SetRecipeDto) { return this.s.setRecipe(id, dto.items); }
}

@ApiTags('Inventori') @ApiBearerAuth()
@Controller()
export class StocksController {
  constructor(private readonly s: StocksService) {}
  @Get('stocks') stocks(@CurrentUser() u: AuthUser, @Query() q: StockListQuery) { return this.s.list(u, q); }
  @Get('stocks/product-status') productStatus(@CurrentUser() u: AuthUser, @Query() q: ProductStatusQuery) {
    return this.s.productStatus(u, q.outletId);
  }
  @Get('stock-movements') movements(@CurrentUser() u: AuthUser, @Query() q: MovementListQuery) { return this.s.movements(u, q); }
  @Post('stock-ins') @Idempotent({ required: true }) @ApiHeader(KEY_HEADER) @Roles(Role.OWNER, Role.MANAGER)
  stockIn(@CurrentUser() u: AuthUser, @Body() dto: CreateStockInDto) { return this.s.stockIn(u, dto); }
}

@ApiTags('Inventori') @ApiBearerAuth()
@Idempotent()
@Controller('stock-opnames')
export class OpnamesController {
  constructor(private readonly s: OpnamesService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: OpnameListQuery) { return this.s.list(u, q); }
  @Get(':id') get(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.s.get(u, id); }
  @Post() @Roles(Role.OWNER, Role.MANAGER) create(@CurrentUser() u: AuthUser, @Body() dto: CreateOpnameDto) { return this.s.create(u, dto); }
  @Patch(':id') @Roles(Role.OWNER, Role.MANAGER)
  update(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string, @Body() dto: UpdateOpnameDto) { return this.s.update(u, id, dto); }
  @Delete(':id') @Roles(Role.OWNER, Role.MANAGER) remove(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.s.remove(u, id); }
  @Post(':id/finalize') @Roles(Role.OWNER, Role.MANAGER)
  finalize(@CurrentUser() u: AuthUser, @Param('id', uuid()) id: string) { return this.s.finalize(u, id); }
}
