import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  LogIn,
  LogOut,
  MessageSquare,
  Moon,
  Radio,
  Shield,
  Sparkles,
  Sun,
  Target,
  Zap,
} from "lucide-react";
import { AskAiPanel } from "./components/AskAiPanel";
import { AuthModal } from "./components/AuthModal";
import { ChatPanel } from "./components/ChatPanel";
import { CommentaryFeed } from "./components/CommentaryFeed";
import { InningsSummaryCard } from "./components/InningsSummaryCard";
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
  InningsSummary,
  LeaderboardEntry,
  MatchSummary,
  Prediction,
  WsServerEvent,
} from "./types";

type MobileTab = "live" | "predict" | "chat" | "ai";
type Theme = "dark" | "light";

const THEME_STORAGE_KEY = "krikbuzz_theme";

function getInitialTheme(): Theme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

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

function upsertSummary(
  list: InningsSummary[],
  incoming: InningsSummary
): InningsSummary[] {
  return [
    ...list.filter((item) => Number(item.innings) !== Number(incoming.innings)),
    incoming,
  ].sort((a, b) => Number(a.innings) - Number(b.innings));
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [mobileTab, setMobileTab] = useState<MobileTab>("live");
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState("demo");

  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [myPredictions, setMyPredictions] = useState<Prediction[]>([]);

  const [loadingMatch, setLoadingMatch] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [simulating, setSimulating] = useState(false);
  const [simFeedback, setSimFeedback] = useState<string | null>(null);

  const lastSeqRef = useRef(0);
  const mobileTabRef = useRef<MobileTab>(mobileTab);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Keep the selected theme for this session when storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    mobileTabRef.current = mobileTab;
    if (mobileTab === "chat") {
      setUnreadChatCount(0);
    }
  }, [mobileTab]);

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
      api.getSummaries(selectedMatchId),
    ])
      .then(([matchRes, ballsRes, lbRes, chatRes, summariesRes]) => {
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
        setSummaries(summariesRes.summaries);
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
      const [matchRes, ballsRes, lbRes, chatRes, summariesRes] =
        await Promise.all([
          api.getMatch(targetMatchId),
          api.getBalls(targetMatchId, 0),
          api.getLeaderboard(targetMatchId),
          api.getChat(targetMatchId, 50),
          api.getSummaries(targetMatchId),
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
      setSummaries(summariesRes.summaries);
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
        setMessages((prev) => {
          if (prev.some((msg) => msg.id === event.message.id)) {
            return prev;
          }
          if (mobileTabRef.current !== "chat") {
            setUnreadChatCount((count) => Math.min(99, count + 1));
          }
          return [...prev, event.message];
        });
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

      if (event.type === "innings_summary") {
        setSummaries((prev) => upsertSummary(prev, event.summary));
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
    setSummaries([]);
    setLeaderboard([]);
    setMessages([]);
    setMyPredictions([]);
    setUnreadChatCount(0);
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
    <div className="min-h-dvh bg-slate-950 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 sm:h-9 sm:w-9">
              <Radio className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-white">
                Krikbuzz Live
              </div>
              <div className="hidden text-[11px] text-slate-400 sm:block">
                Real-time match centre
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {matches.length > 1 && (
              <select
                value={selectedMatchId}
                onChange={(e) => handleSelectMatch(e.target.value)}
                className="min-h-9 max-w-[125px] truncate rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 focus:border-emerald-500 focus:outline-none sm:max-w-none sm:px-3"
                aria-label="Select match"
              >
                {matches.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.team_a} vs {item.team_b}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() =>
                setTheme((current) => (current === "dark" ? "light" : "dark"))
              }
              aria-label={`Switch to ${theme === "dark" ? "day" : "dark"} mode`}
              title={`Switch to ${theme === "dark" ? "day" : "dark"} mode`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 sm:px-3"
            >
              {theme === "dark" ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {theme === "dark" ? "Day mode" : "Dark mode"}
              </span>
            </button>

            {user?.role === "admin" && (
              <button
                type="button"
                disabled={simulating || !match}
                onClick={() => void handleSimulateBall()}
                aria-label="Bowl next ball"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-semibold text-amber-300 transition active:scale-95 hover:bg-amber-500/25 disabled:opacity-50 sm:px-3"
              >
                <Zap className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {simulating ? "Bowling..." : "Bowl next ball"}
                </span>
                <span className="sm:hidden">{simulating ? "..." : "Bowl"}</span>
              </button>
            )}

            {user ? (
              <div className="flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1 sm:gap-2 sm:px-3">
                <div className="flex items-center gap-1.5 text-xs">
                  {user.role === "admin" && (
                    <Shield className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  )}
                  <span className="max-w-[76px] truncate font-medium text-slate-100 sm:max-w-[140px]">
                    {user.name}
                  </span>
                  <span className="hidden rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-400 sm:inline">
                    {user.role}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex h-7 items-center gap-1 rounded-lg px-1.5 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-white"
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Sign out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition active:scale-95 hover:bg-emerald-400 sm:px-3.5"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-3 pt-3 sm:px-6 sm:pt-6">
        {simFeedback && (
          <div className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200 sm:mb-4">
            {simFeedback}
          </div>
        )}

        {loadingMatch ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-10 text-center text-sm text-slate-400 sm:p-12">
            Loading live match centre...
          </div>
        ) : loadError || !match ? (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center sm:p-8">
            <p className="text-sm text-rose-200">
              {loadError || "Match not found."}
            </p>
            <button
              type="button"
              onClick={() => void refreshMatchSnapshot(selectedMatchId)}
              className="mt-4 min-h-10 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-700"
            >
              Retry connection
            </button>
          </div>
        ) : (
          <div>
            <ScoreboardBanner
              match={match}
              balls={balls}
              connectionStatus={connectionStatus}
              onRefresh={() => void refreshMatchSnapshot(selectedMatchId)}
              refreshing={refreshing}
            />

            {/* Sticky mobile-only section switcher */}
            <nav
              aria-label="Match centre sections"
              className="sticky top-14 z-20 -mx-3 mt-3 border-y border-slate-800/90 bg-slate-950/95 px-3 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden"
            >
              <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-slate-900 p-1">
                <button
                  type="button"
                  onClick={() => setMobileTab("live")}
                  className={`flex min-h-10 items-center justify-center gap-1 rounded-lg px-1.5 text-xs font-semibold transition ${
                    mobileTab === "live"
                      ? "bg-slate-800 text-emerald-300 shadow-xs"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Activity className="h-3.5 w-3.5 shrink-0" />
                  <span>Live</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMobileTab("predict")}
                  className={`flex min-h-10 items-center justify-center gap-1 rounded-lg px-1.5 text-xs font-semibold transition ${
                    mobileTab === "predict"
                      ? "bg-slate-800 text-emerald-300 shadow-xs"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Target className="h-3.5 w-3.5 shrink-0" />
                  <span>Predict</span>
                  <span className="rounded bg-emerald-500/15 px-1 text-[10px] tabular-nums text-emerald-300">
                    {nextOpenOver}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setMobileTab("chat")}
                  className={`flex min-h-10 items-center justify-center gap-1 rounded-lg px-1.5 text-xs font-semibold transition ${
                    mobileTab === "chat"
                      ? "bg-slate-800 text-emerald-300 shadow-xs"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                  <span>Chat</span>
                  {unreadChatCount > 0 && (
                    <span className="rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold tabular-nums text-slate-950">
                      {unreadChatCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setMobileTab("ai")}
                  className={`flex min-h-10 items-center justify-center gap-1 rounded-lg px-1.5 text-xs font-semibold transition ${
                    mobileTab === "ai"
                      ? "bg-slate-800 text-sky-300 shadow-xs"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>Ask AI</span>
                </button>
              </div>
            </nav>

            {/* Mobile shows active tab; desktop (lg+) shows full 12-col dashboard */}
            <div className="mt-3.5 lg:mt-5 lg:grid lg:grid-cols-12 lg:gap-5">
              <div className="space-y-5 lg:col-span-7">
                <div className={mobileTab === "live" ? "block" : "hidden lg:block"}>
                  <InningsSummaryCard
                    matchId={selectedMatchId}
                    token={token}
                    user={user}
                    currentInnings={currentInnings}
                    summaries={summaries}
                    onSummaryGenerated={(summary) =>
                      setSummaries((prev) => upsertSummary(prev, summary))
                    }
                  />
                  <CommentaryFeed balls={balls} />
                </div>
                <div className={mobileTab === "ai" ? "block" : "hidden lg:block"}>
                  <AskAiPanel matchId={selectedMatchId} />
                </div>
              </div>

              <div className="space-y-5 lg:col-span-5">
                <div className={mobileTab === "predict" ? "block" : "hidden lg:block"}>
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
                </div>
                <div className={mobileTab === "chat" ? "block" : "hidden lg:block"}>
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