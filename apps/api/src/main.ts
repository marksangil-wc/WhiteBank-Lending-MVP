import 'reflect-metadata';
import { loadEnv } from './config';
loadEnv();
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  // Hosts like Render assign the port through PORT; API_PORT is the local default.
  await app.listen(Number(process.env.PORT ?? process.env.API_PORT ?? 4000));
}
bootstrap();
