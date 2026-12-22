export interface BallRecord {
  id?: number;
  match_id: string;
  seq: number;
  innings: number;
  over: number;
  ball_in_over: number;
  batter: string;
  bowler: string;
  runs: number;
  extras: number;
  extra_type: string | null;
  is_legal: boolean;
  is_wicket: boolean;
  wicket_type: string | null;
  commentary: string | null;
  created_at?: string;
}

export interface Scoreboard {
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  currentOver: number;
  lastSeq: number;
}

export type RunBucket = "0-5" | "6-10" | "11+";

// Converts total legal balls into standard cricket over notation:
// 0 -> "0.0", 5 -> "0.5", 6 -> "1.0", 7 -> "1.1"
export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInCurrentOver = legalBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

// Runs per over = (totalRuns / legalBalls) * 6, guarded against divide-by-zero
export function calculateRunRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls === 0) return 0;
  return Number(((totalRuns / legalBalls) * 6).toFixed(2));
}

// Maps total runs scored in an over to the required prediction bucket (used on Day 3)
export function getRunBucket(runsInOver: number): RunBucket {
  if (runsInOver <= 5) return "0-5";
  if (runsInOver <= 10) return "6-10";
  return "11+";
}

// Pure function: builds an exact scoreboard from stored ball records
export function computeScoreboard(
  balls: BallRecord[],
  innings: number
): Scoreboard {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let lastSeq = 0;

  for (const ball of balls) {
    if (ball.seq > lastSeq) {
      lastSeq = ball.seq;
    }

    if (ball.innings !== innings) {
      continue;
    }

    runs += Number(ball.runs) + Number(ball.extras);

    if (ball.is_legal) {
      legalBalls += 1;
    }

    if (ball.is_wicket) {
      wickets += 1;
    }
  }

  return {
    innings,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    currentOver: Math.floor(legalBalls / 6) + 1,
    lastSeq,
  };
}