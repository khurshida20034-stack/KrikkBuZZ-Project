import { useEffect, useRef } from "react";
import { Radio, RefreshCw } from "lucide-react";
import type { ConnectionStatus } from "../hooks/useMatchSocket";
import { getBallOutcomeLabel, getBallToneClass } from "../lib/format";
import type { BallRecord, MatchSummary } from "../types";

interface ScoreboardBannerProps {
  match: MatchSummary;
  balls: BallRecord[];
  connectionStatus: ConnectionStatus;
  onRefresh: () => void;
  refreshing: boolean;
}

const STATUS_STYLES: Record<ConnectionStatus, { label: string; className: string }> = {
  live: {
    label: "Live",
    className: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  },
  connecting: {
    label: "Connecting",
    className: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  },
  reconnecting: {
    label: "Reconnecting",
    className: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  },
  offline: {
    label: "Offline",
    className: "border-slate-700 bg-slate-800 text-slate-300",
  },
};

export function ScoreboardBanner({
  match,
  balls,
  connectionStatus,
  onRefresh,
  refreshing,
}: ScoreboardBannerProps) {
  const { scoreboard } = match;
  const statusMeta = STATUS_STYLES[connectionStatus];
  const stripRef = useRef<HTMLDivElement | null>(null);

  const recentBalls = balls
    .filter((ball) => Number(ball.innings) === Number(scoreboard.innings))
    .slice(-10);

  // Keep the latest delivery visible on the right edge of the mobile pill strip
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
  }, [scoreboard.lastSeq, recentBalls.length]);

  return (
    <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium sm:px-2.5 sm:text-xs ${statusMeta.className}`}
            >
              <Radio
                className={`h-3 w-3 ${connectionStatus === "live" ? "animate-pulse" : ""}`}
              />
              {statusMeta.label}
            </span>
            <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[11px] font-medium text-slate-300 sm:px-2.5 sm:text-xs">
              Inn {scoreboard.innings}
            </span>
            <span className="truncate text-[11px] text-slate-400 sm:text-xs">
              {match.title}
            </span>
          </div>

          <h1 className="mt-2 truncate text-lg font-semibold tracking-tight text-white sm:mt-2.5 sm:text-2xl">
            {match.team_a} <span className="text-slate-500">vs</span> {match.team_b}
          </h1>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Sync match"
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition active:scale-95 hover:bg-slate-700 disabled:opacity-60 sm:px-3"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          <span className="hidden sm:inline">Sync</span>
        </button>
      </div>

      <div className="mt-3.5 flex flex-col gap-3.5 border-t border-slate-800 pt-3.5 sm:mt-5 sm:flex-row sm:items-end sm:justify-between sm:gap-6 sm:pt-5">
        <div className="flex items-baseline justify-between gap-4 sm:justify-start sm:gap-5">
          <div className="text-3xl font-bold tracking-tight text-white tabular-nums sm:text-5xl">
            {scoreboard.runs}
            <span className="text-slate-500">/</span>
            {scoreboard.wickets}
          </div>
          <div className="text-right text-xs text-slate-300 tabular-nums sm:text-left sm:text-sm">
            <div>
              <span className="font-semibold text-white">{scoreboard.overs}</span> overs
            </div>
            <div className="text-[11px] text-slate-400 sm:text-xs">
              RR <span className="font-medium text-slate-200">{scoreboard.runRate.toFixed(2)}</span>
              {" · "}#{scoreboard.lastSeq}
            </div>
          </div>
        </div>

        <div className="min-w-0 sm:max-w-[55%]">
          <div className="mb-1.5 flex items-center justify-between gap-2 sm:justify-end">
            <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400 sm:text-[11px]">
              Recent balls
            </span>
          </div>
          <div
            ref={stripRef}
            className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:justify-end"
          >
            {recentBalls.length === 0 ? (
              <span className="text-xs text-slate-500">Waiting for first ball</span>
            ) : (
              recentBalls.map((ball) => (
                <span
                  key={ball.seq}
                  title={`Ball #${ball.seq}: ${ball.bowler} to ${ball.batter}`}
                  className={`inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full border px-2 text-[11px] font-semibold tabular-nums sm:h-8 sm:min-w-8 sm:text-xs ${getBallToneClass(
                    ball
                  )}`}
                >
                  {getBallOutcomeLabel(ball)}
                </span>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}