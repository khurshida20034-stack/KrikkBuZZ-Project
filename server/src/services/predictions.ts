import type { PoolClient } from "pg";
import { pool } from "../db/pool.js";
import { getRunBucket, type BallRecord, type RunBucket } from "./cricketEngine.js";

export const POINTS_PER_CORRECT_PREDICTION = 10;

export interface LeaderboardEntry {
  rank: number;
  user_id: number;
  name: string;
  total_points: number;
  total_predictions: number;
  correct_predictions: number;
}

export interface OverResolutionResult {
  over: number;
  runsInOver: number;
  actualBucket: RunBucket;
  resolvedCount: number;
}

// Runs INSIDE the same Postgres transaction as the 6th legal ball of an over
export async function resolveCompletedOver(
  client: PoolClient,
  matchId: string,
  innings: number,
  completedOver: number,
  allBalls: BallRecord[]
): Promise<OverResolutionResult> {
  // Include extras (wides/no-balls/byes/leg-byes) bowled in this over
  let runsInOver = 0;
  for (const ball of allBalls) {
    if (ball.innings === innings && Number(ball.over) === completedOver) {
      runsInOver += Number(ball.runs) + Number(ball.extras);
    }
  }

  const actualBucket = getRunBucket(runsInOver);

  // points IS NULL means the prediction has not been scored yet
  const updateResult = await client.query(
    `UPDATE predictions
     SET points = CASE WHEN bucket = $4 THEN $5 ELSE 0 END
     WHERE match_id = $1
       AND innings = $2
       AND over = $3
       AND points IS NULL`,
    [matchId, innings, completedOver, actualBucket, POINTS_PER_CORRECT_PREDICTION]
  );

  return {
    over: completedOver,
    runsInOver,
    actualBucket,
    resolvedCount: updateResult.rowCount ?? 0,
  };
}

export async function getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const result = await pool.query<Omit<LeaderboardEntry, "rank">>(
    `SELECT
       u.id AS user_id,
       u.name,
       COALESCE(SUM(p.points), 0)::int AS total_points,
       COUNT(*) FILTER (WHERE p.points IS NOT NULL)::int AS total_predictions,
       COUNT(*) FILTER (WHERE p.points > 0)::int AS correct_predictions
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY u.id, u.name
     ORDER BY total_points DESC, correct_predictions DESC, u.name ASC
     LIMIT 20`,
    [matchId]
  );

  return result.rows.map((row, idx) => ({
    rank: idx + 1,
    ...row,
  }));
}