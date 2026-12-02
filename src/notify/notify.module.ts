import { Global, Module } from '@nestjs/common';
import { ConsoleMessageProvider, MessageProvider } from './message.provider.js';

@Global()
@Module({
  providers: [{ provide: MessageProvider, useClass: ConsoleMessageProvider }],
  exports: [MessageProvider],
})
export class NotifyModule {}
