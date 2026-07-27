import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "./app.module";
import { resolveUploadsRoot } from "./common/storage/storage-path";

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ logger: true }),
  );

  app.setGlobalPrefix("api");
  app.enableShutdownHooks();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  // Frontend dùng PATCH khi người vận hành gắn nhãn ảnh. Khai báo method rõ
  // ràng vì cấu hình mặc định của Fastify CORS ở một số phiên bản không đưa
  // PATCH vào response preflight, khiến trình duyệt chặn trước khi đến API.
  app.enableCors({
    origin: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });
  await app.register(multipart, {
    limits: { fileSize: 20 * 1024 * 1024, files: 100 },
  });
  const config = app.get(ConfigService);
  await app.register(fastifyStatic, {
    root: resolveUploadsRoot(config.get<string>("UPLOADS_DIR")),
    prefix: "/files/",
  });

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("Graduation Banner API")
      .setVersion("0.1")
      .build(),
  );
  SwaggerModule.setup("docs", app, document);
  await app.listen(Number(process.env.PORT ?? 3001), "0.0.0.0");
}

void bootstrap();
