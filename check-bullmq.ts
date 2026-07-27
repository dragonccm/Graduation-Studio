import { Queue } from "bullmq";

const connection = { url: process.env.REDIS_URL ?? "redis://localhost:6379" };

async function main() {
  const queue = new Queue("image-generation", { connection });
  try {
    const counts = await queue.getJobCounts();
    console.log("📊 BullMQ Job Counts:", counts);

    const activeJobs = await queue.getActive();
    console.log(`🔥 Active Jobs count: ${activeJobs.length}`);
    for (const job of activeJobs) {
      console.log(`  - Job ID: ${job.id}`);
      console.log(`    Name: ${job.name}`);
      console.log(`    State: active`);
      console.log(`    Data:`, JSON.stringify(job.data));
      console.log(`    Processed At: ${job.processedOn ? new Date(job.processedOn).toISOString() : 'N/A'}`);
    }

    const waitingJobs = await queue.getWaiting();
    console.log(`⏳ Waiting Jobs count: ${waitingJobs.length}`);
    if (waitingJobs.length > 0) {
      console.log(`    First waiting job ID: ${waitingJobs[0].id}`);
    }
  } catch (err: any) {
    console.error("Error reading BullMQ:", err.message);
  } finally {
    await queue.close();
  }
}

main().catch(console.error);
