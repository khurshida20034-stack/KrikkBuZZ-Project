import { Activity } from "lucide-react";
import {
  formatOverLabel,
  getBallOutcomeLabel,
  getBallToneClass,
} from "../lib/format";
import type { BallRecord } from "../types";

interface CommentaryFeedProps {
  balls: BallRecord[];
}

export function CommentaryFeed({ balls }: CommentaryFeedProps) {
  const ordered = [...balls].sort((a, b) => Number(b.seq) - Number(a.seq));

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Live commentary</h2>
        </div>
        <span className="text-xs text-slate-400 tabular-nums">
          {ordered.length} {ordered.length === 1 ? "ball" : "balls"}
        </span>
      </div>

      {/* Natural page scroll on mobile; fixed scroll box on desktop */}
      <div className="mt-3 space-y-2.5 lg:max-h-[460px] lg:overflow-y-auto lg:pr-1">
        {ordered.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            No deliveries recorded yet. Updates appear here in real time.
          </p>
        ) : (
          ordered.map((ball) => (
            <article
              key={ball.seq}
              className="flex gap-2.5 rounded-xl border border-slate-800/90 bg-slate-950/70 p-3 transition hover:border-slate-700 sm:gap-3"
            >
              <div className="flex w-11 shrink-0 flex-col items-center gap-1 pt-0.5 sm:w-12">
                <span className="text-[11px] font-medium text-slate-400 tabular-nums sm:text-xs">
                  {formatOverLabel(ball)}
                </span>
                <span
                  className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full border px-1.5 text-[11px] font-semibold tabular-nums ${getBallToneClass(
                    ball
                  )}`}
                >
                  {getBallOutcomeLabel(ball)}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400 sm:gap-2">
                  <span className="font-medium text-slate-200">
                    {ball.bowler} to {ball.batter}
                  </span>
                  {ball.is_wicket && ball.wicket_type && (
                    <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-rose-300">
                      {ball.wicket_type.replaceAll("_", " ")}
                    </span>
                  )}
                  {!ball.is_wicket && ball.extra_type && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                      {ball.extra_type.replaceAll("_", " ")}
                    </span>
                  )}
                  <span className="ml-auto text-[10px] text-slate-500 tabular-nums">
                    #{ball.seq}
                  </span>
                </div>
                <p className="mt-1 text-sm leading-relaxed text-slate-200">
                  {ball.commentary || "Updating commentary..."}
                </p>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}