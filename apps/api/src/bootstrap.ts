import { webOrigins } from './config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

/** HTTP hardening shared by the server and the integration tests, so tests run the real configuration. */
export function configureApp(app: INestApplication) {
  // Behind a hosting proxy (Render, a load balancer) the client IP is in X-Forwarded-For. Without this every request
  // looks like it comes from the proxy, so all users would share one rate limit. Only enable behind a trusted proxy.
  if (process.env.TRUST_PROXY === '1') app.getHttpAdapter().getInstance().set('trust proxy', 1);
  app.use(helmet());
  app.enableCors({ origin: webOrigins() });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  if (process.env.NODE_ENV !== 'production') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('WhiteBank Lending API').addBearerAuth().build());
    SwaggerModule.setup('docs', app, doc);
  }
}
