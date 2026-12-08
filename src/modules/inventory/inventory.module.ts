import { Module } from '@nestjs/common';
import { IngredientsController, OpnamesController, RecipeController, StocksController } from './inventory.controller.js';
import { IngredientsService } from './ingredients.service.js';
import { OpnamesService } from './opnames.service.js';
import { StockLedgerService } from './stock-ledger.service.js';
import { StocksService } from './stocks.service.js';

@Module({
  controllers: [IngredientsController, RecipeController, StocksController, OpnamesController],
  providers: [IngredientsService, StocksService, OpnamesService, StockLedgerService],
  exports: [StockLedgerService],
})
export class InventoryModule {}
