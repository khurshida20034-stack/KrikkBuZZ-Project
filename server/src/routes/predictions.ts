import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";
import { getLeaderboard } from "../services/predictions.js";

const router = Router();

const createPredictionSchema = z.object({
  over: z.number().int().min(1, "Over must be at least 1").max(50),
  bucket: z.enum(["0-5", "6-10", "11+"]),
});

// POST /api/matches/:id/predictions (logged-in users only)
router.post("/:id/predictions", requireAuth, async (req: Request, res: Response) => {
  const matchId = String(req.params.id);
  const parsed = createPredictionSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: "Invalid prediction payload",
      details: z.flattenError(parsed.error).fieldErrors,
    });
    return;
  }

  const { over, bucket } = parsed.data;
  const userId = req.user!.id; // Always derive identity from verified JWT, never req.body

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // FOR SHARE allows parallel fan predictions while blocking ingestBall's FOR UPDATE
    const matchResult = await client.query<{ id: string; current_innings: number }>(
      `SELECT id, current_innings
       FROM matches
       WHERE id = $1
       FOR SHARE`,
      [matchId]
    );

    const match = matchResult.rows[0];
    if (!match) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Match not found" });
      return;
    }

    const innings = Number(match.current_innings);

    // Lock an over once ANY delivery in that over (or a later over) has been bowled
    const startedCheck = await client.query<{ started: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM balls
         WHERE match_id = $1 AND innings = $2 AND over >= $3
       ) AS started`,
      [matchId, innings, over]
    );

    if (startedCheck.rows[0]?.started) {
      await client.query("ROLLBACK");
      res.status(409).json({
        error: `Predictions for over ${over} are locked because it has already started.`,
      });
      return;
    }

    const insertResult = await client.query(
      `INSERT INTO predictions (match_id, user_id, innings, over, bucket)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, match_id, user_id, innings, over, bucket, points, created_at`,
      [matchId, userId, innings, over, bucket]
    );

    await client.query("COMMIT");
    res.status(201).json({ prediction: insertResult.rows[0] });
  } catch (err) {
    await client.query("ROLLBACK");
    if ((err as { code?: string }).code === "23505") {
      res.status(409).json({
        error: `You already submitted a prediction for over ${over}.`,
      });
      return;
    }
    throw err;
  } finally {
    client.release();
  }
});

// GET /api/matches/:id/predictions/me (logged-in user's predictions for this match)
router.get("/:id/predictions/me", requireAuth, async (req: Request, res: Response) => {
  const matchId = String(req.params.id);
  const userId = req.user!.id;

  const result = await pool.query(
    `SELECT id, match_id, user_id, innings, over, bucket, points, created_at
     FROM predictions
     WHERE match_id = $1 AND user_id = $2
     ORDER BY innings DESC, over DESC`,
    [matchId, userId]
  );

  res.json({ predictions: result.rows });
});

// GET /api/matches/:id/leaderboard (public)
router.get("/:id/leaderboard", async (req: Request, res: Response) => {
  const matchId = String(req.params.id);

  const matchCheck = await pool.query(`SELECT id FROM matches WHERE id = $1`, [matchId]);
  if (matchCheck.rowCount === 0) {
    res.status(404).json({ error: "Match not found" });
    return;
  }

  const leaderboard = await getLeaderboard(matchId);
  res.json({ matchId, leaderboard });
});

export default router;