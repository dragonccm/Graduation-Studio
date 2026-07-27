import { existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

const wait = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

function dockerIsReady() {
  return (
    spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
      stdio: "ignore",
      timeout: 5000,
      windowsHide: true,
    }).status === 0
  );
}

function startDockerDesktopOnWindows() {
  const candidates = [
    process.env.ProgramFiles &&
      join(process.env.ProgramFiles, "Docker", "Docker", "Docker Desktop.exe"),
    process.env.LOCALAPPDATA &&
      join(process.env.LOCALAPPDATA, "Docker", "Docker Desktop.exe"),
  ].filter(Boolean);
  const executable = candidates.find((candidate) => existsSync(candidate));
  if (!executable) return false;

  spawn(executable, [], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  }).unref();
  return true;
}

async function ensureDocker() {
  if (dockerIsReady()) return;
  console.log("Docker đang tắt. Đang mở Docker Desktop...");
  if (process.platform !== "win32" || !startDockerDesktopOnWindows()) {
    throw new Error(
      "Không tự mở được Docker Desktop. Hãy mở Docker Desktop rồi chạy lại npm run dev.",
    );
  }

  for (let attempt = 1; attempt <= 30; attempt += 1) {
    await wait(2000);
    if (dockerIsReady()) return;
  }
  throw new Error(
    "Docker Desktop chưa sẵn sàng sau 60 giây. Hãy kiểm tra Docker rồi chạy lại.",
  );
}

async function main() {
  await ensureDocker();
  const compose = spawnSync("docker", ["compose", "up", "-d", "redis"], {
    stdio: "inherit",
    windowsHide: true,
  });
  if (compose.status !== 0) {
    throw new Error("Không khởi động được Redis bằng Docker Compose.");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
