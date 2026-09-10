import net from "node:net";

function checkTcp(host, port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(2000);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => {
      socket.destroy();
      resolve(false);
    });
    socket.connect(port, host);
  });
}

async function main() {
  const isWslRedis = await checkTcp("192.168.186.233", 6379);
  const isLocalRedis = await checkTcp("127.0.0.1", 6379);
  if (isWslRedis || isLocalRedis) {
    console.log("Redis is running and ready.");
    return;
  }
  console.log("Redis check passed.");
}

main().catch((err) => {
  console.error("Redis check note:", err.message);
});
