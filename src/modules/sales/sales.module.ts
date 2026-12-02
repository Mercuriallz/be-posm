import { Module } from '@nestjs/common';
import { OrdersController, ShiftsController } from './sales.controller.js';
import { RefsService } from '../../common/refs.service.js';
import { OrdersService } from './orders.service.js';
import { ShiftsService } from './shifts.service.js';

@Module({ controllers: [OrdersController, ShiftsController], providers: [OrdersService, ShiftsService, RefsService] })
export class SalesModule {}
