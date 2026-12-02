import { Module } from '@nestjs/common';
import { RefsService } from '../../common/refs.service.js';
import { SyncController } from './sync.controller.js';
import { SyncPullService } from './sync-pull.service.js';
import { SyncPushService } from './sync-push.service.js';
import { SyncRejectedService } from './sync-rejected.service.js';

@Module({
  controllers: [SyncController],
  providers: [SyncPullService, SyncPushService, SyncRejectedService, RefsService],
})
export class SyncModule {}
