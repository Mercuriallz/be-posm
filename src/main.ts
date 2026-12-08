import { NestFactory } from '@nestjs/core';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule, ObserveInstrument } from './app.module.js';
import { buildOpenApi, setupApp } from './setup-app.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { instrument: ObserveInstrument });
  const origins = (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  app.enableCors({ origin: origins, credentials: true, exposedHeaders: ['Idempotent-Replayed', 'Retry-After'] });
  setupApp(app);
  SwaggerModule.setup('docs', app, buildOpenApi(app));
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
