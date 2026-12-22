import { Router, type Request, type Response } from "express";
import { pool } from "../db/pool.js";
import { computeScoreboard, type BallRecord } from "../services/cricketEngine.js";

const router = Router();

interface MatchRow {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  status: string;
  current_innings: number;
  created_at: string;
}

// Required contract: GET /api/matches
router.get("/", async (_req: Request, res: Response) => {
  const matchesResult = await pool.query<MatchRow>(
    `SELECT id, title, team_a, team_b, status, current_innings, created_at
     FROM matches
     ORDER BY created_at DESC`
  );

  const matches = await Promise.all(
    matchesResult.rows.map(async (match) => {
      const ballsResult = await pool.query<BallRecord>(
        `SELECT * FROM balls
         WHERE match_id = $1
         ORDER BY seq ASC`,
        [match.id]
      );

      return {
        ...match,
        scoreboard: computeScoreboard(ballsResult.rows, match.current_innings),
      };
    })
  );

  res.json({ matches });
});

// Helper endpoint for single match details + live scoreboard: GET /api/matches/:id
router.get("/:id", async (req: Request, res: Response) => {
  const matchId = String(req.params.id);

  const matchResult = await pool.query<MatchRow>(
    `SELECT id, title, team_a, team_b, status, current_innings, created_at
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
    `SELECT * FROM balls
     WHERE match_id = $1
     ORDER BY seq ASC`,
    [matchId]
  );

  res.json({
    match: {
      ...match,
      scoreboard: computeScoreboard(ballsResult.rows, match.current_innings),
    },
  });
});

// Required contract: GET /api/matches/:id/balls?since=<seq>
router.get("/:id/balls", async (req: Request, res: Response) => {
  const matchId = String(req.params.id);

  // Validate match exists first so typos return 404 instead of a misleading empty list
  const matchCheck = await pool.query(
    `SELECT id FROM matches WHERE id = $1`,
    [matchId]
  );
  if (matchCheck.rowCount === 0) {
    res.status(404).json({ error: "Match not found" });
    return;
  }

  // Parse optional ?since=<seq> (defaults to 0, returning all balls from seq 1 onward)
  let since = 0;
  if (req.query.since !== undefined) {
    const parsed = Number(req.query.since);
    if (!Number.isInteger(parsed) || parsed < 0) {
      res.status(400).json({ error: "Query parameter 'since' must be a non-negative integer" });
      return;
    }
    since = parsed;
  }

  const ballsResult = await pool.query<BallRecord>(
    `SELECT id, match_id, seq, innings, over, ball_in_over,
            batter, bowler, runs, extras, extra_type,
            is_legal, is_wicket, wicket_type, commentary, created_at
     FROM balls
     WHERE match_id = $1 AND seq > $2
     ORDER BY seq ASC`,
    [matchId, since]
  );

  res.json({ balls: ballsResult.rows });
});

export default router;