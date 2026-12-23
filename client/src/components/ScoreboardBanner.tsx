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
  const recentBalls = balls
    .filter((ball) => Number(ball.innings) === Number(scoreboard.innings))
    .slice(-8);

  return (
    <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.className}`}
            >
              <Radio
                className={`h-3 w-3 ${connectionStatus === "live" ? "animate-pulse" : ""}`}
              />
              {statusMeta.label}
            </span>
            <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-xs font-medium text-slate-300">
              Innings {scoreboard.innings}
            </span>
            <span className="text-xs text-slate-400">{match.title}</span>
          </div>

          <h1 className="mt-2.5 text-xl font-semibold tracking-tight text-white sm:text-2xl">
            {match.team_a} <span className="text-slate-500">vs</span> {match.team_b}
          </h1>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          Sync
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-end justify-between gap-6 border-t border-slate-800 pt-5">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <div className="text-4xl font-bold tracking-tight text-white tabular-nums sm:text-5xl">
            {scoreboard.runs}
            <span className="text-slate-500">/</span>
            {scoreboard.wickets}
          </div>
          <div className="space-y-0.5 text-sm text-slate-300 tabular-nums">
            <div>
              <span className="font-semibold text-white">{scoreboard.overs}</span> overs
            </div>
            <div className="text-xs text-slate-400">
              Run rate <span className="font-medium text-slate-200">{scoreboard.runRate.toFixed(2)}</span>
              {" · "}Seq #{scoreboard.lastSeq}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-start gap-2 sm:items-end">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Recent deliveries
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {recentBalls.length === 0 ? (
              <span className="text-xs text-slate-500">Waiting for first ball</span>
            ) : (
              recentBalls.map((ball) => (
                <span
                  key={ball.seq}
                  title={`Ball #${ball.seq}: ${ball.bowler} to ${ball.batter}`}
                  className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full border px-2 text-xs font-semibold tabular-nums ${getBallToneClass(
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