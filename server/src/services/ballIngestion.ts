import { pool } from "../db/pool.js";
import {
  computeScoreboard,
  type BallRecord,
  type Scoreboard,
} from "./cricketEngine.js";
import { broadcastToMatch } from "../ws/hub.js";
import { getLeaderboard, resolveCompletedOver } from "./predictions.js";
import {
  enhanceBallCommentaryAsync,
  maybeGenerateInningsSummaryAsync,
} from "./ai.js";

export type ExtraType = "wide" | "no_ball" | "bye" | "leg_bye";

export interface BallInput {
  batter?: string;
  bowler?: string;
  runs?: number;
  extras?: number;
  extra_type?: ExtraType | null;
  is_wicket?: boolean;
  wicket_type?: string | null;
  commentary?: string | null;
}

export interface IngestBallResult {
  ball: BallRecord;
  scoreboard: Scoreboard;
}

const BATTERS = [
  "Rohit Sharma",
  "Virat Kohli",
  "Suryakumar Yadav",
  "Hardik Pandya",
  "KL Rahul",
  "Rishabh Pant",
];

const BOWLERS = [
  "Mitchell Starc",
  "Pat Cummins",
  "Josh Hazlewood",
  "Adam Zampa",
  "Glenn Maxwell",
];

const WICKET_TYPES = ["caught", "bowled", "lbw", "run_out"];

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function buildFallbackCommentary(
  batter: string,
  bowler: string,
  runs: number,
  extraType: ExtraType | null,
  isWicket: boolean,
  wicketType: string | null
): string {
  if (isWicket) {
    return `WICKET! ${batter} is out (${wicketType ?? "dismissed"}) off ${bowler}.`;
  }
  if (extraType === "wide") {
    return `Wide ball from ${bowler} — extra run added, ball to be re-bowled.`;
  }
  if (extraType === "no_ball") {
    return `No ball! ${bowler} oversteps — extra run awarded.`;
  }
  if (extraType === "bye" || extraType === "leg_bye") {
    return `${runs} ${extraType.replace("_", " ")}(s) taken off ${bowler}.`;
  }
  if (runs === 6) {
    return `SIX! ${batter} launches ${bowler} cleanly over the ropes.`;
  }
  if (runs === 4) {
    return `FOUR! ${batter} punches ${bowler} through the gap to the boundary.`;
  }
  if (runs === 0) {
    return `Dot ball — ${bowler} keeps it tight against ${batter}.`;
  }
  return `${batter} works ${bowler} for ${runs} run${runs === 1 ? "" : "s"}.`;
}

// Weighted T20-style random ball generator for the live demo match
export function generateRandomDelivery(): BallInput {
  const batter = pickRandom(BATTERS);
  const bowler = pickRandom(BOWLERS);
  const roll = Math.random();

  if (roll < 0.06) {
    return {
      batter,
      bowler,
      runs: 0,
      extras: 0,
      extra_type: null,
      is_wicket: true,
      wicket_type: pickRandom(WICKET_TYPES),
    };
  }
  if (roll < 0.12) {
    return { batter, bowler, runs: 0, extras: 1, extra_type: "wide" };
  }
  if (roll < 0.15) {
    return { batter, bowler, runs: 0, extras: 1, extra_type: "no_ball" };
  }
  if (roll < 0.35) {
    return { batter, bowler, runs: 0, extras: 0, extra_type: null };
  }
  if (roll < 0.68) {
    return { batter, bowler, runs: 1, extras: 0, extra_type: null };
  }
  if (roll < 0.80) {
    return { batter, bowler, runs: 2, extras: 0, extra_type: null };
  }
  if (roll < 0.92) {
    return { batter, bowler, runs: 4, extras: 0, extra_type: null };
  }
  return { batter, bowler, runs: 6, extras: 0, extra_type: null };
}

export async function ingestBall(
  matchId: string,
  input: BallInput
): Promise<IngestBallResult | null> {
  const client = await pool.connect();
  let committedResult: IngestBallResult | null = null;

  try {
    await client.query("BEGIN");

    // Row lock serializes concurrent writes (timer + admin simulate) for this match
    const matchResult = await client.query<{
      id: string;
      current_innings: number;
    }>(
      `SELECT id, current_innings
       FROM matches
       WHERE id = $1
       FOR UPDATE`,
      [matchId]
    );

    const match = matchResult.rows[0];
    if (!match) {
      await client.query("ROLLBACK");
      return null;
    }

    const innings = Number(match.current_innings);

    const existingResult = await client.query<BallRecord>(
      `SELECT id, match_id, seq, innings, over, ball_in_over,
              batter, bowler, runs, extras, extra_type,
              is_legal, is_wicket, wicket_type, commentary, created_at
       FROM balls
       WHERE match_id = $1
       ORDER BY seq ASC`,
      [matchId]
    );

    const existingBalls = existingResult.rows;
    const before = computeScoreboard(existingBalls, innings);

    const nextSeq = before.lastSeq + 1;
    const over = Math.floor(before.legalBalls / 6) + 1;
    const ballInOver = (before.legalBalls % 6) + 1;

    const batter = input.batter?.trim() || pickRandom(BATTERS);
    const bowler = input.bowler?.trim() || pickRandom(BOWLERS);
    const extraType = input.extra_type ?? null;
    const isLegal = extraType !== "wide" && extraType !== "no_ball";
    const runs = input.runs ?? 0;
    const extras =
      input.extras !== undefined
        ? input.extras
        : extraType === "wide" || extraType === "no_ball"
        ? 1
        : 0;
    const isWicket = input.is_wicket ?? false;
    const wicketType = isWicket ? input.wicket_type ?? "caught" : null;
    const commentary =
      input.commentary?.trim() ||
      buildFallbackCommentary(
        batter,
        bowler,
        runs,
        extraType,
        isWicket,
        wicketType
      );

    const insertResult = await client.query<BallRecord>(
      `INSERT INTO balls (
         match_id, seq, innings, over, ball_in_over,
         batter, bowler, runs, extras, extra_type,
         is_legal, is_wicket, wicket_type, commentary
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id, match_id, seq, innings, over, ball_in_over,
                 batter, bowler, runs, extras, extra_type,
                 is_legal, is_wicket, wicket_type, commentary, created_at`,
      [
        matchId,
        nextSeq,
        innings,
        over,
        ballInOver,
        batter,
        bowler,
        runs,
        extras,
        extraType,
        isLegal,
        isWicket,
        wicketType,
        commentary,
      ]
    );

    const insertedBall: BallRecord = {
      ...insertResult.rows[0],
      seq: Number(insertResult.rows[0].seq),
    };

    // Reuse existingBalls in memory instead of making a second SELECT round-trip
    const scoreboard = computeScoreboard(
      [...existingBalls, insertedBall],
      innings
    );

    const allBalls = [...existingBalls, insertedBall];
    const overCompleted = insertedBall.is_legal && insertedBall.ball_in_over === 6;
    if (overCompleted) {
      await resolveCompletedOver(
        client,
        matchId,
        innings,
        Number(insertedBall.over),
        allBalls
      );
    }

    await client.query("COMMIT");
    committedResult = { ball: insertedBall, scoreboard };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    // Always release the checked-out client back to the Neon pool
    client.release();
  }

  // Broadcast ONLY after Postgres COMMIT succeeds
  broadcastToMatch(matchId, {
    type: "ball",
    seq: committedResult.ball.seq,
    ball: committedResult.ball,
    scoreboard: committedResult.scoreboard,
  });

  void enhanceBallCommentaryAsync(
    matchId,
    committedResult.ball,
    committedResult.scoreboard
  );

  void maybeGenerateInningsSummaryAsync(
    matchId,
    committedResult.scoreboard
  );

  if (
    committedResult.ball.is_legal &&
    committedResult.ball.ball_in_over === 6
  ) {
    try {
      const leaderboard = await getLeaderboard(matchId);
      broadcastToMatch(matchId, { type: "leaderboard", leaderboard });
    } catch (err) {
      console.error("Failed to broadcast leaderboard update:", err);
    }
  }

  return committedResult;
}

export async function resetMatchBalls(matchId: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`DELETE FROM balls WHERE match_id = $1`, [matchId]);
    await client.query(`DELETE FROM predictions WHERE match_id = $1`, [matchId]);
    await client.query(
      `UPDATE matches SET current_innings = 1, status = 'live' WHERE id = $1`,
      [matchId]
    );
    await client.query("COMMIT");

  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  broadcastToMatch(matchId, {
    type: "match_reset",
    matchId,
    currentInnings: 1,
  });
  broadcastToMatch(matchId, { type: "leaderboard", leaderboard: [] });
}