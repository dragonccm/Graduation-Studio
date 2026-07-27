import { Queue } from "bullmq";

const queueName = `queue-recovery-smoke-${Date.now()}`;
const connection = { url: process.env.REDIS_URL ?? "redis://localhost:6379" };

async function main() {
  const firstClient = new Queue(queueName, { connection });
  await firstClient.add("generate", { generationId: "smoke" }, { jobId: "generation-smoke" });
  await firstClient.add("generate", { generationId: "smoke" }, { jobId: "generation-smoke" });
  const beforeRestart = await firstClient.getJobCounts("waiting");
  await firstClient.close();

  const restartedClient = new Queue(queueName, { connection });
  const recovered = await restartedClient.getJob("generation-smoke");
  const afterRestart = await restartedClient.getJobCounts("waiting");
  if (!recovered || beforeRestart.waiting !== 1 || afterRestart.waiting !== 1) {
    throw new Error(`Queue không phục hồi đúng: before=${beforeRestart.waiting}, after=${afterRestart.waiting}`);
  }
  console.log(JSON.stringify({ status: "ok", idempotentJobs: beforeRestart.waiting, recoveredAfterReconnect: Boolean(recovered) }));
  await restartedClient.obliterate({ force: true });
  await restartedClient.close();
}

void main();
