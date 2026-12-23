import "dotenv/config";
import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import http from "node:http";
import authRouter from "./routes/auth.js";
import matchesRouter from "./routes/matches.js";
import predictionsRouter from "./routes/predictions.js";
import chatRouter from "./routes/chat.js";
import aiRouter from "./routes/ai.js";
import {
  attachWebSocketHub,
  closeRedisPubSub,
  getInstanceId,
  getRedisStatus,
  initRedisPubSub,
} from "./ws/hub.js";
import {
  startDemoSimulator,
  stopDemoSimulator,
} from "./services/ballSimulator.js";

const app = express();
const PORT = Number(process.env.PORT ?? 4000);
const RUN_SIMULATOR =
  (process.env.RUN_SIMULATOR ?? "true").toLowerCase() !== "false";

const allowedOrigins = (process.env.CLIENT_ORIGIN ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
  })
);
app.use(express.json());

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    instanceId: getInstanceId(),
    redis: getRedisStatus(),
  });
});

app.use("/api/auth", authRouter);
app.use("/api/matches", matchesRouter);
app.use("/api/matches", predictionsRouter);
app.use("/api/matches", chatRouter);
app.use("/api/matches", aiRouter);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Unhandled server error:", err);
  res.status(500).json({ error: "Internal server error" });
});

const server = http.createServer(app);
attachWebSocketHub(server);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nReceived ${signal}, shutting down...`);

  stopDemoSimulator();
  await closeRedisPubSub();

  const forceExit = setTimeout(() => process.exit(0), 2000);
  forceExit.unref();

  server.close(() => {
    clearTimeout(forceExit);
    process.exit(0);
  });
}

server.on("close", () => {
  stopDemoSimulator();
});

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

async function startServer() {
  await initRedisPubSub();

  server.listen(PORT, () => {
    console.log(
      `Krikbuzz server [${getInstanceId()}] listening on http://localhost:${PORT} (WS at /ws, simulator=${RUN_SIMULATOR})`
    );
    if (RUN_SIMULATOR) {
      startDemoSimulator();
    } else {
      console.log("[simulator] Disabled on this instance (RUN_SIMULATOR=false)");
    }
  });
}

void startServer();