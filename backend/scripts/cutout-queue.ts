import { Queue } from "bullmq";
import IORedis from "ioredis";

const url = process.env.REDIS_URL || "redis://localhost:6379";
const connection = new IORedis(url, { maxRetriesPerRequest: null });
const q = new Queue("cutout", { connection });

async function main() {
  const [waiting, active, completed, failed, delayed] = await Promise.all([
    q.getWaitingCount(),
    q.getActiveCount(),
    q.getCompletedCount(),
    q.getFailedCount(),
    q.getDelayedCount(),
  ]);
  console.log({ waiting, active, completed, failed, delayed });
  const activeJobs = await q.getJobs(["active"], 0, 10);
  for (const j of activeJobs) {
    console.log("active", j.id, j.name, j.timestamp, j.processedOn);
  }
  const waitingJobs = await q.getJobs(["waiting"], 0, 5);
  for (const j of waitingJobs) {
    console.log("waiting", j.id, j.name);
  }
  await q.close();
  connection.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
