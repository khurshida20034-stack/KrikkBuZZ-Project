import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LogIn, LogOut, Radio, Shield, Zap } from "lucide-react";
import { AskAiPanel } from "./components/AskAiPanel";
import { AuthModal } from "./components/AuthModal";
import { ChatPanel } from "./components/ChatPanel";
import { CommentaryFeed } from "./components/CommentaryFeed";
import { PredictionsPanel } from "./components/PredictionsPanel";
import { ScoreboardBanner } from "./components/ScoreboardBanner";
import { useMatchSocket } from "./hooks/useMatchSocket";
import {
  api,
  clearStoredToken,
  getStoredToken,
  setStoredToken,
} from "./lib/api";
import type {
  AuthUser,
  BallRecord,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  Prediction,
  WsServerEvent,
} from "./types";

function sortBallsAsc(list: BallRecord[]): BallRecord[] {
  return [...list].sort((a, b) => Number(a.seq) - Number(b.seq));
}

function mergeBall(list: BallRecord[], incoming: BallRecord): BallRecord[] {
  const incomingSeq = Number(incoming.seq);
  if (list.some((ball) => Number(ball.seq) === incomingSeq)) {
    return list;
  }
  return sortBallsAsc([...list, incoming]);
}

function upsertPrediction(list: Prediction[], incoming: Prediction): Prediction[] {
  const filtered = list.filter((item) => item.id !== incoming.id);
  return [incoming, ...filtered].sort(
    (a, b) => Number(b.innings) - Number(a.innings) || Number(b.over) - Number(a.over)
  );
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState("demo");

  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [myPredictions, setMyPredictions] = useState<Prediction[]>([]);

  const [loadingMatch, setLoadingMatch] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [simulating, setSimulating] = useState(false);
  const [simFeedback, setSimFeedback] = useState<string | null>(null);

  const lastSeqRef = useRef(0);

  // Restore saved session token on startup
  useEffect(() => {
    if (!token) return;
    let active = true;
    api
      .me(token)
      .then((res) => {
        if (active) setUser(res.user);
      })
      .catch(() => {
        if (!active) return;
        clearStoredToken();
        setToken(null);
        setUser(null);
      });
    return () => {
      active = false;
    };
  }, [token]);

  // Fetch available matches for the switcher
  useEffect(() => {
    let active = true;
    api
      .listMatches()
      .then((res) => {
        if (!active) return;
        setMatches(res.matches);
        if (res.matches.length > 0 && !res.matches.some((m) => m.id === "demo")) {
          setSelectedMatchId(res.matches[0].id);
        }
      })
      .catch(() => {
        // Primary match fetch below surfaces connection errors
      });
    return () => {
      active = false;
    };
  }, []);

  // Load initial REST snapshot whenever selectedMatchId changes
  useEffect(() => {
    let active = true;
    Promise.all([
      api.getMatch(selectedMatchId),
      api.getBalls(selectedMatchId, 0),
      api.getLeaderboard(selectedMatchId),
      api.getChat(selectedMatchId, 50),
    ])
      .then(([matchRes, ballsRes, lbRes, chatRes]) => {
        if (!active) return;
        const sorted = sortBallsAsc(ballsRes.balls);
        lastSeqRef.current = sorted.reduce(
          (max, ball) => Math.max(max, Number(ball.seq)),
          0
        );
        setMatch(matchRes.match);
        setBalls(sorted);
        setLeaderboard(lbRes.leaderboard);
        setMessages(chatRes.messages);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : "Could not load match from server."
        );
      })
      .finally(() => {
        if (active) setLoadingMatch(false);
      });

    return () => {
      active = false;
    };
  }, [selectedMatchId]);

  // Load logged-in user's predictions
  useEffect(() => {
    if (!token || !selectedMatchId) return;
    let active = true;
    api
      .getMyPredictions(selectedMatchId, token)
      .then((res) => {
        if (active) setMyPredictions(res.predictions);
      })
      .catch(() => {
        // Ignore transient prediction load failures
      });
    return () => {
      active = false;
    };
  }, [selectedMatchId, token]);

  const refreshMatchSnapshot = useCallback(async (targetMatchId: string) => {
    setRefreshing(true);
    try {
      const [matchRes, ballsRes, lbRes, chatRes] = await Promise.all([
        api.getMatch(targetMatchId),
        api.getBalls(targetMatchId, 0),
        api.getLeaderboard(targetMatchId),
        api.getChat(targetMatchId, 50),
      ]);
      const sorted = sortBallsAsc(ballsRes.balls);
      lastSeqRef.current = sorted.reduce(
        (max, ball) => Math.max(max, Number(ball.seq)),
        0
      );
      setMatch(matchRes.match);
      setBalls(sorted);
      setLeaderboard(lbRes.leaderboard);
      setMessages(chatRes.messages);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Sync failed. Check server status."
      );
    } finally {
      setRefreshing(false);
    }
  }, []);

  const refreshMyPredictions = useCallback(() => {
    if (!token) return;
    api
      .getMyPredictions(selectedMatchId, token)
      .then((res) => setMyPredictions(res.predictions))
      .catch(() => {
        // Ignore background refresh failures
      });
  }, [selectedMatchId, token]);

  const handleWsEvent = useCallback(
    (event: WsServerEvent) => {
      if (event.type === "ball") {
        lastSeqRef.current = Math.max(lastSeqRef.current, Number(event.ball.seq));
        setBalls((prev) => mergeBall(prev, event.ball));
        if (event.scoreboard) {
          setMatch((prev) =>
            prev ? { ...prev, scoreboard: event.scoreboard! } : prev
          );
        }
        if (event.ball.is_legal && Number(event.ball.ball_in_over) === 6) {
          refreshMyPredictions();
        }
        return;
      }

      if (event.type === "commentary") {
        setBalls((prev) =>
          prev.map((ball) =>
            Number(ball.seq) === Number(event.seq)
              ? { ...ball, commentary: event.commentary }
              : ball
          )
        );
        return;
      }

      if (event.type === "chat") {
        setMessages((prev) =>
          prev.some((msg) => msg.id === event.message.id)
            ? prev
            : [...prev, event.message]
        );
        return;
      }

      if (event.type === "chat_deleted") {
        setMessages((prev) => prev.filter((msg) => msg.id !== event.messageId));
        return;
      }

      if (event.type === "leaderboard") {
        setLeaderboard(event.leaderboard);
        refreshMyPredictions();
        return;
      }

      if (event.type === "match_reset") {
        lastSeqRef.current = 0;
        setBalls([]);
        void refreshMatchSnapshot(selectedMatchId);
        refreshMyPredictions();
      }
    },
    [refreshMatchSnapshot, refreshMyPredictions, selectedMatchId]
  );

  const connectionStatus = useMatchSocket({
    matchId: selectedMatchId,
    enabled: Boolean(match) && !loadError,
    getLastSeq: () => lastSeqRef.current,
    onEvent: handleWsEvent,
  });

  const currentInnings = match?.scoreboard.innings ?? 1;
  const nextOpenOver = useMemo(() => {
    const maxStartedOver = balls.reduce(
      (max, ball) =>
        Number(ball.innings) === Number(currentInnings)
          ? Math.max(max, Number(ball.over))
          : max,
      0
    );
    return Math.max(1, maxStartedOver + 1);
  }, [balls, currentInnings]);

  const handleSelectMatch = (nextId: string) => {
    if (nextId === selectedMatchId) return;
    lastSeqRef.current = 0;
    setSelectedMatchId(nextId);
    setMatch(null);
    setBalls([]);
    setLeaderboard([]);
    setMessages([]);
    setMyPredictions([]);
    setLoadError(null);
    setSimFeedback(null);
    setLoadingMatch(true);
  };

  const handleAuthSuccess = (newToken: string, loggedInUser: AuthUser) => {
    setStoredToken(newToken);
    setToken(newToken);
    setUser(loggedInUser);
    setAuthModalOpen(false);
    setSimFeedback(null);
  };

  const handleLogout = () => {
    clearStoredToken();
    setToken(null);
    setUser(null);
    setMyPredictions([]);
    setSimFeedback(null);
  };

  const handleSimulateBall = async () => {
    if (!token || user?.role !== "admin") return;
    setSimulating(true);
    setSimFeedback(null);
    try {
      const response = await api.simulateBall(selectedMatchId, token, {});
      lastSeqRef.current = Math.max(lastSeqRef.current, Number(response.ball.seq));
      setBalls((prev) => mergeBall(prev, response.ball));
      setMatch((prev) =>
        prev ? { ...prev, scoreboard: response.scoreboard } : prev
      );
      setSimFeedback(`Bowled delivery #${response.ball.seq}.`);
    } catch (err) {
      setSimFeedback(
        err instanceof Error ? err.message : "Simulation failed."
      );
    } finally {
      setSimulating(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">
                Krikbuzz Live
              </div>
              <div className="text-[11px] text-slate-400">
                Real-time match centre
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {matches.length > 1 && (
              <select
                value={selectedMatchId}
                onChange={(e) => handleSelectMatch(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 focus:border-emerald-500 focus:outline-none"
                aria-label="Select match"
              >
                {matches.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.team_a} vs {item.team_b}
                  </option>
                ))}
              </select>
            )}

            {user?.role === "admin" && (
              <button
                type="button"
                disabled={simulating || !match}
                onClick={() => void handleSimulateBall()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-50"
              >
                <Zap className="h-3.5 w-3.5" />
                {simulating ? "Bowling..." : "Bowl next ball"}
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5">
                <div className="flex items-center gap-1.5 text-xs">
                  {user.role === "admin" && (
                    <Shield className="h-3.5 w-3.5 text-amber-400" />
                  )}
                  <span className="font-medium text-slate-100">{user.name}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                    {user.role}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="ml-1 inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-white"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {simFeedback && (
          <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
            {simFeedback}
          </div>
        )}

        {loadingMatch ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-12 text-center text-sm text-slate-400">
            Loading live match centre...
          </div>
        ) : loadError || !match ? (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-8 text-center">
            <p className="text-sm text-rose-200">
              {loadError || "Match not found."}
            </p>
            <button
              type="button"
              onClick={() => void refreshMatchSnapshot(selectedMatchId)}
              className="mt-4 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-700"
            >
              Retry connection
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <ScoreboardBanner
              match={match}
              balls={balls}
              connectionStatus={connectionStatus}
              onRefresh={() => void refreshMatchSnapshot(selectedMatchId)}
              refreshing={refreshing}
            />

            <div className="grid gap-5 lg:grid-cols-12">
              <div className="space-y-5 lg:col-span-7">
                <CommentaryFeed balls={balls} />
                <AskAiPanel matchId={selectedMatchId} />
              </div>

              <div className="space-y-5 lg:col-span-5">
                <PredictionsPanel
                  matchId={selectedMatchId}
                  token={token}
                  user={user}
                  currentInnings={currentInnings}
                  nextOpenOver={nextOpenOver}
                  predictions={myPredictions}
                  leaderboard={leaderboard}
                  onPredictionCreated={(prediction) =>
                    setMyPredictions((prev) => upsertPrediction(prev, prediction))
                  }
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
                <ChatPanel
                  matchId={selectedMatchId}
                  token={token}
                  user={user}
                  messages={messages}
                  onMessageSent={(message) =>
                    setMessages((prev) =>
                      prev.some((item) => item.id === message.id)
                        ? prev
                        : [...prev, message]
                    )
                  }
                  onMessageDeleted={(messageId) =>
                    setMessages((prev) =>
                      prev.filter((item) => item.id !== messageId)
                    )
                  }
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              </div>
            </div>
          </div>
        )}
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}