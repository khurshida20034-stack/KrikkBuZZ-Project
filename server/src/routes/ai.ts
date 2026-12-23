import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import type { BallRecord } from "../services/cricketEngine.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import {
  answerMatchQuestion,
  generateInningsSummaryById,
  getInningsSummaries,
  type MatchInfo,
} from "../services/ai.js";


const router = Router();

const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Question must be at least 2 characters")
    .max(300, "Question must be 300 characters or fewer"),
});

// Simple per-IP sliding window: max 10 AI questions per minute
const ASK_WINDOW_MS = 60_000;
const ASK_MAX_REQUESTS = 10;
const askTimestamps = new Map<string, number[]>();

function checkAskRateLimit(key: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const recent = (askTimestamps.get(key) ?? []).filter(
    (ts) => ts > now - ASK_WINDOW_MS
  );

  if (recent.length >= ASK_MAX_REQUESTS) {
    askTimestamps.set(key, recent);
    const retryAfterSec = Math.max(
      1,
      Math.ceil((recent[0] + ASK_WINDOW_MS - now) / 1000)
    );
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  askTimestamps.set(key, recent);
  return { allowed: true };
}

// POST /api/matches/:id/ask (public for demo usability, rate-limited per IP)
router.post("/:id/ask", async (req: Request, res: Response) => {
  const matchId = String(req.params.id);
  const parsed = askSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: "Invalid question payload",
      details: z.flattenError(parsed.error).fieldErrors,
    });
    return;
  }

  const rateLimit = checkAskRateLimit(req.ip || "unknown");
  if (!rateLimit.allowed) {
    res.setHeader("Retry-After", String(rateLimit.retryAfterSec ?? 1));
    res.status(429).json({
      error: `Too many questions — try again in ${rateLimit.retryAfterSec ?? 1}s.`,
    });
    return;
  }

  const matchResult = await pool.query<MatchInfo>(
    `SELECT id, title, team_a, team_b, status, current_innings
     FROM matches
     WHERE id = $1`,
    [matchId]
  );

  const match = matchResult.rows[0];
  if (!match) {
    res.status(404).json({ error: "Match not found" });
    return;
  }

  const ballsResult = await pool.query<BallRecord>(
    `SELECT id, match_id, seq, innings, over, ball_in_over,
            batter, bowler, runs, extras, extra_type,
            is_legal, is_wicket, wicket_type, commentary, created_at
     FROM balls
     WHERE match_id = $1
     ORDER BY seq ASC`,
    [matchId]
  );

  const result = await answerMatchQuestion(
    match,
    ballsResult.rows,
    parsed.data.question
  );

  res.json(result);
});

const generateSummarySchema = z.object({
  innings: z.number().int().min(1).max(4).optional(),
  force: z.boolean().optional(),
});

// GET /api/matches/:id/summaries (public)
router.get("/:id/summaries", async (req: Request, res: Response) => {
  const matchId = String(req.params.id);
  const matchCheck = await pool.query(`SELECT id FROM matches WHERE id = $1`, [
    matchId,
  ]);
  if (!matchCheck.rows[0]) {
    res.status(404).json({ error: "Match not found" });
    return;
  }

  const summaries = await getInningsSummaries(matchId);
  res.json({ summaries });
});

// POST /api/matches/:id/summaries/generate (admin-only)
router.post(
  "/:id/summaries/generate",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response) => {
    const matchId = String(req.params.id);
    const parsed = generateSummarySchema.safeParse(req.body ?? {});

    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid summary payload",
        details: z.flattenError(parsed.error).fieldErrors,
      });
      return;
    }

    const summary = await generateInningsSummaryById(
      matchId,
      parsed.data.innings,
      { force: parsed.data.force ?? true }
    );

    if (!summary) {
      res.status(400).json({
        error: "Match not found or no deliveries recorded for that innings yet.",
      });
      return;
    }

    res.json({ summary });
  }
);

export default router;