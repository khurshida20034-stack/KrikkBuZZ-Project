import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import {
  checkMessageModeration,
  checkRateLimit,
  stripInvisibleChars,
} from "../services/chatModeration.js";
import { broadcastToMatch } from "../ws/hub.js";

const router = Router();

const sendChatSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(300, "Message must be 300 characters or fewer"),
});

interface ChatRow {
  id: number;
  match_id: string;
  user_id: number;
  user_name: string;
  user_role: "fan" | "admin";
  text: string;
  created_at: string;
}

// GET /api/matches/:id/chat?limit=50 (public)
router.get("/:id/chat", async (req: Request, res: Response) => {
  const matchId = String(req.params.id);

  const matchCheck = await pool.query(`SELECT id FROM matches WHERE id = $1`, [
    matchId,
  ]);
  if (matchCheck.rowCount === 0) {
    res.status(404).json({ error: "Match not found" });
    return;
  }

  let limit = 50;
  if (req.query.limit !== undefined) {
    const parsed = Number(req.query.limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      res
        .status(400)
        .json({ error: "Query parameter 'limit' must be an integer from 1 to 100" });
      return;
    }
    limit = parsed;
  }

  // Pull the newest N rows, then reverse so clients render oldest -> newest
  const result = await pool.query<ChatRow>(
    `SELECT
       c.id,
       c.match_id,
       c.user_id,
       u.name AS user_name,
       u.role AS user_role,
       c.text,
       c.created_at
     FROM chat_messages c
     JOIN users u ON u.id = c.user_id
     WHERE c.match_id = $1
     ORDER BY c.created_at DESC, c.id DESC
     LIMIT $2`,
    [matchId, limit]
  );

  const messages = result.rows.reverse().map((row) => ({
    ...row,
    id: Number(row.id),
    user_id: Number(row.user_id),
  }));

  res.json({ messages });
});

// POST /api/matches/:id/chat (logged-in users only)
router.post("/:id/chat", requireAuth, async (req: Request, res: Response) => {
  const matchId = String(req.params.id);
  const parsed = sendChatSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: "Invalid chat message",
      details: z.flattenError(parsed.error).fieldErrors,
    });
    return;
  }

  const matchCheck = await pool.query(`SELECT id FROM matches WHERE id = $1`, [
    matchId,
  ]);
  if (matchCheck.rowCount === 0) {
    res.status(404).json({ error: "Match not found" });
    return;
  }

  const user = req.user!;

  // Rate limit before moderation so floods are rejected early
  const rateLimit = checkRateLimit(user.id);
  if (!rateLimit.allowed) {
    res.setHeader("Retry-After", String(rateLimit.retryAfterSec ?? 1));
    res.status(429).json({
      error: `Slow down — try again in ${rateLimit.retryAfterSec ?? 1}s.`,
    });
    return;
  }

  const cleanedText = stripInvisibleChars(parsed.data.text);
  const moderation = checkMessageModeration(cleanedText);
  if (!moderation.allowed) {
    res.status(400).json({
      error: "Message blocked by moderation",
      reason: moderation.reason,
    });
    return;
  }

  const insertResult = await pool.query<{
    id: number;
    match_id: string;
    user_id: number;
    text: string;
    created_at: string;
  }>(
    `INSERT INTO chat_messages (match_id, user_id, text)
     VALUES ($1, $2, $3)
     RETURNING id, match_id, user_id, text, created_at`,
    [matchId, user.id, cleanedText]
  );

  const row = insertResult.rows[0];
  const message: ChatRow = {
    id: Number(row.id),
    match_id: row.match_id,
    user_id: Number(row.user_id),
    user_name: user.name,
    user_role: user.role,
    text: row.text,
    created_at: row.created_at,
  };

  // Broadcast ONLY after the Postgres INSERT succeeds
  broadcastToMatch(matchId, { type: "chat", message });
  res.status(201).json({ message });
});

// DELETE /api/matches/:id/chat/:messageId (admin moderation only)
router.delete(
  "/:id/chat/:messageId",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response) => {
    const matchId = String(req.params.id);
    const messageId = Number(req.params.messageId);

    if (!Number.isInteger(messageId) || messageId <= 0) {
      res.status(400).json({ error: "Invalid message ID" });
      return;
    }

    const result = await pool.query(
      `DELETE FROM chat_messages
       WHERE id = $1 AND match_id = $2
       RETURNING id`,
      [messageId, matchId]
    );

    if (result.rowCount === 0) {
      res.status(404).json({ error: "Message not found" });
      return;
    }

    broadcastToMatch(matchId, { type: "chat_deleted", messageId });
    res.json({ deleted: true, messageId });
  }
);

export default router;