import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./src/app.module";
import { GenerationRecoveryService } from "./src/modules/generations/generation-recovery.service";

async function run() {
  console.log("🚀 Starting standalone recovery context...");
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const recoveryService = app.get(GenerationRecoveryService);
    console.log("⏳ Triggering recovery service...");
    const result = await recoveryService.recover({ includeFailed: true });
    console.log("✅ Recovery complete! Result:", result);
  } catch (err: any) {
    console.error("❌ Recovery failed:", err.message);
  } finally {
    await app.close();
    console.log("👋 Context closed.");
  }
}

run().catch(console.error);
