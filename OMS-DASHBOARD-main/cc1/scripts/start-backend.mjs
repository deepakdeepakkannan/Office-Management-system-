import { spawn } from "node:child_process";
import { createServer } from "node:net";

const port = Number(process.env.PORT ?? "5000");
const host = "0.0.0.0";
const healthUrl = `http://127.0.0.1:${port}/api/healthz`;

async function isApiServerRunning() {
  try {
    const response = await fetch(healthUrl, {
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return false;

    const body = await response.json();
    return body.status === "ok";
  } catch {
    return false;
  }
}

function isPortAvailable() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", (error) => {
      if (error.code === "EADDRINUSE") {
        resolve(false);
      } else {
        reject(error);
      }
    });
    probe.listen({ port, host, exclusive: true }, () => {
      probe.close((error) => {
        if (error) reject(error);
        else resolve(true);
      });
    });
  });
}

if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error(`Invalid PORT value: "${process.env.PORT}"`);
}

if (await isApiServerRunning()) {
  console.log(`Backend API is already running on port ${port}; reusing it.`);
} else if (!(await isPortAvailable())) {
  console.error(
    `Port ${port} is already in use by a service that did not respond as this backend. ` +
      "No additional backend was started.",
  );
  process.exitCode = 1;
} else {
  const command = process.platform === "win32" ? "corepack.cmd" : "corepack";
  const child = spawn(
    command,
    ["pnpm", "--filter", "@workspace/api-server", "run", "dev"],
    {
      cwd: process.cwd(),
      shell: process.platform === "win32",
      stdio: "inherit",
    },
  );

  child.once("error", (error) => {
    console.error("Failed to start the backend API:", error);
    process.exitCode = 1;
  });
  child.once("exit", (code, signal) => {
    process.exitCode = code ?? (signal ? 1 : 0);
  });
}
