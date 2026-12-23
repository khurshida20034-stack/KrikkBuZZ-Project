export type UserRole = "fan" | "admin";

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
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

export interface MatchSummary {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  status: string;
  current_innings: number;
  created_at: string;
  scoreboard: Scoreboard;
}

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

export type RunBucket = "0-5" | "6-10" | "11+";

export interface Prediction {
  id: number;
  match_id: string;
  user_id: number;
  innings: number;
  over: number;
  bucket: RunBucket;
  points: number | null;
  created_at: string;
}

export interface LeaderboardEntry {
  rank: number;
  user_id: number;
  name: string;
  total_points: number;
  total_predictions: number;
  correct_predictions: number;
}

export interface InningsSummary {
  id: number;
  match_id: string;
  innings: number;
  runs: number;
  wickets: number;
  overs: string;
  highlights: string[];
  source: "gemini" | "fallback";
  model: string | null;
  created_at: string;
}

export interface ChatMessage {
  id: number;
  match_id: string;
  user_id: number;
  user_name: string;
  user_role: UserRole;
  text: string;
  created_at: string;
}

export interface AskAnswerResult {
  answer: string;
  source: "gemini" | "fallback";
  model?: string;
  groundedAt: {
    runs: number;
    wickets: number;
    overs: string;
    lastSeq: number;
  };
}

export type WsServerEvent =
  | { type: "connected"; matchId: string; since: number | null }
  | { type: "ball"; seq: number; ball: BallRecord; scoreboard?: Scoreboard }
  | { type: "commentary"; seq: number; commentary: string }
  | { type: "chat"; message: ChatMessage }
  | { type: "chat_deleted"; messageId: number }
  | { type: "leaderboard"; leaderboard: LeaderboardEntry[] }
  | { type: "innings_summary"; summary: InningsSummary }
  | { type: "match_reset"; matchId: string; currentInnings: number };