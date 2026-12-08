import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** Konfigurasi yang dipakai bersama oleh main.ts, e2e test, dan ekspor OpenAPI. */
// Uang disimpan BigInt (rupiah bulat) dan selalu aman sebagai Number di JSON (< 2^53).
(BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function (this: bigint) {
  return Number(this);
};

export function setupApp(app: INestApplication) {
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'r/:token', 'photos/:file'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
}

export function buildOpenApi(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('POS SaaS API')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, config);
}
