import { writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { buildOpenApi, setupApp } from './setup-app.js';

/** Menulis openapi.json untuk generate client TypeScript (web) dan Dart (Flutter). */
const app = await NestFactory.create(AppModule, { logger: false });
setupApp(app);
await app.init();
writeFileSync(process.argv[2] ?? 'openapi.json', JSON.stringify(buildOpenApi(app), null, 2));
await app.close();
