import { pool } from "../db/pool.js";
import { computeScoreboard, type BallRecord } from "./cricketEngine.js";
import {
  generateRandomDelivery,
  ingestBall,
  resetMatchBalls,
} from "./ballIngestion.js";
import { generateInningsSummaryById } from "./ai.js";

const DEMO_MATCH_ID = "demo";
const TICK_INTERVAL_MS = 3_000;
const MAX_LEGAL_BALLS = 120; // 20 overs (~6 min loop at 1 ball / 3s)
const MAX_WICKETS = 10;

let timer: NodeJS.Timeout | null = null;
let isTicking = false;

async function runDemoTick() {
  if (isTicking) return;
  isTicking = true;

  try {
    const matchCheck = await pool.query<{ current_innings: number }>(
      `SELECT current_innings FROM matches WHERE id = $1`,
      [DEMO_MATCH_ID]
    );
    if (matchCheck.rowCount === 0) return;

    const innings = Number(matchCheck.rows[0].current_innings);
    const ballsResult = await pool.query<BallRecord>(
      `SELECT id, match_id, seq, innings, over, ball_in_over,
              batter, bowler, runs, extras, extra_type,
              is_legal, is_wicket, wicket_type, commentary, created_at
       FROM balls
       WHERE match_id = $1
       ORDER BY seq ASC`,
      [DEMO_MATCH_ID]
    );

    const scoreboard = computeScoreboard(ballsResult.rows, innings);

    if (
      scoreboard.legalBalls >= MAX_LEGAL_BALLS ||
      scoreboard.wickets >= MAX_WICKETS
    ) {
      await generateInningsSummaryById(DEMO_MATCH_ID, scoreboard.innings);
      await resetMatchBalls(DEMO_MATCH_ID);
      console.log(`[simulator] Reset '${DEMO_MATCH_ID}' match for next loop.`);
      return;
    }

    const result = await ingestBall(DEMO_MATCH_ID, generateRandomDelivery());
    if (result) {
      console.log(
        `[simulator] ${DEMO_MATCH_ID} seq=${result.ball.seq} ${result.scoreboard.runs}/${result.scoreboard.wickets} (${result.scoreboard.overs})`
      );
    }
  } catch (err) {
    // Log and continue so one transient DB blip never kills the live feed
    console.error("[simulator] Tick error:", err);
  } finally {
    isTicking = false;
  }
}

export function startDemoSimulator() {
  if (timer) return;
  console.log(
    `[simulator] Starting '${DEMO_MATCH_ID}' ball feed (1 ball every ${
      TICK_INTERVAL_MS / 1000
    }s)`
  );
  timer = setInterval(() => {
    void runDemoTick();
  }, TICK_INTERVAL_MS);
}

export function stopDemoSimulator() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}