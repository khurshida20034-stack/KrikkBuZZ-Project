import "dotenv/config";
import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import authRouter from "./routes/auth.js";
import matchesRouter from "./routes/matches.js";
import http from "node:http";
import { attachWebSocketHub } from "./ws/hub.js";
import {
  startDemoSimulator,
  stopDemoSimulator,
} from "./services/ballSimulator.js";
import predictionsRouter from "./routes/predictions.js";
import chatRouter from "./routes/chat.js";
import aiRouter from "./routes/ai.js";
const app = express();
const PORT = Number(process.env.PORT ?? 4000);

app.use(cors());
app.use(express.json());

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ status: "ok" });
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

server.listen(PORT, () => {
  console.log(`Krikbuzz server listening on http://localhost:${PORT} (WS at /ws)`);
  startDemoSimulator();
});
server.on("close", () => {
  stopDemoSimulator();
});