import "dotenv/config";
import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";

const app = express();
const PORT = Number(process.env.PORT ?? 4000);

// Pre-request middleware: allow frontend calls and parse JSON request bodies
app.use(cors());
app.use(express.json());

// Required contract endpoint: GET /api/health
app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ status: "ok" });
});

// Express 5 automatically forwards rejected async route errors here
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Unhandled server error:", err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`Krikbuzz server listening on http://localhost:${PORT}`);
});