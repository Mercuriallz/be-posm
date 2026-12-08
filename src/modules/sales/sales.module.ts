import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { RefundsService } from './refunds.service.js';
import { OrdersController, ShiftsController } from './sales.controller.js';
import { RefsService } from '../../common/refs.service.js';
import { OrdersService } from './orders.service.js';
import { ShiftsService } from './shifts.service.js';

@Module({
  imports: [InventoryModule],
  controllers: [OrdersController, ShiftsController],
  providers: [OrdersService, ShiftsService, RefsService, RefundsService],
  exports: [RefundsService],
})
export class SalesModule {}
