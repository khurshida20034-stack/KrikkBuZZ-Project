import type {
  AskAnswerResult,
  AuthUser,
  BallRecord,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchSummary,
  Prediction,
  RunBucket,
  Scoreboard,
} from "../types";

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";
const TOKEN_KEY = "krikbuzz_token";

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function clearStoredToken() {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
  token?: string | null;
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await response.json().catch(() => null)) as
    | { error?: string; reason?: string }
    | null;

  if (!response.ok) {
    const message =
      data?.reason || data?.error || `Request failed (${response.status})`;
    throw new ApiError(message, response.status, data);
  }

  return data as T;
}

export const api = {
  signup: (payload: { name: string; email: string; password: string }) =>
    apiRequest<{ token: string; user: AuthUser }>("/api/auth/signup", {
      method: "POST",
      body: payload,
    }),

  login: (payload: { email: string; password: string }) =>
    apiRequest<{ token: string; user: AuthUser }>("/api/auth/login", {
      method: "POST",
      body: payload,
    }),

  me: (token: string) =>
    apiRequest<{ user: AuthUser }>("/api/auth/me", { token }),

  listMatches: () =>
    apiRequest<{ matches: MatchSummary[] }>("/api/matches"),

  getMatch: (matchId: string) =>
    apiRequest<{ match: MatchSummary }>(`/api/matches/${encodeURIComponent(matchId)}`),

  getBalls: (matchId: string, since = 0) =>
    apiRequest<{ balls: BallRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
    ),

  simulateBall: (
    matchId: string,
    token: string,
    payload: Record<string, unknown> = {}
  ) =>
    apiRequest<{ ball: BallRecord; scoreboard: Scoreboard }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: "POST", body: payload, token }
    ),

  createPrediction: (
    matchId: string,
    token: string,
    payload: { over: number; bucket: RunBucket }
  ) =>
    apiRequest<{ prediction: Prediction }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      { method: "POST", body: payload, token }
    ),

  getMyPredictions: (matchId: string, token: string) =>
    apiRequest<{ predictions: Prediction[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      { token }
    ),

  getLeaderboard: (matchId: string) =>
    apiRequest<{ matchId: string; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    ),

  getChat: (matchId: string, limit = 50) =>
    apiRequest<{ messages: ChatMessage[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`
    ),

  sendChat: (matchId: string, token: string, text: string) =>
    apiRequest<{ message: ChatMessage }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      { method: "POST", body: { text }, token }
    ),

  deleteChat: (matchId: string, token: string, messageId: number) =>
    apiRequest<{ deleted: boolean; messageId: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat/${messageId}`,
      { method: "DELETE", token }
    ),

  askMatch: (matchId: string, question: string) =>
    apiRequest<AskAnswerResult>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      { method: "POST", body: { question } }
    ),

  getSummaries: (matchId: string) =>
    apiRequest<{ summaries: InningsSummary[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/summaries`
    ),

  generateSummary: (
    matchId: string,
    token: string,
    payload: { innings?: number; force?: boolean } = {}
  ) =>
    apiRequest<{ summary: InningsSummary }>(
      `/api/matches/${encodeURIComponent(matchId)}/summaries/generate`,
      { method: "POST", body: payload, token }
    ),
};