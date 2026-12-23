import { useState } from "react";
import { Sparkles } from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { AuthUser, InningsSummary } from "../types";

interface InningsSummaryCardProps {
  matchId: string;
  token: string | null;
  user: AuthUser | null;
  currentInnings: number;
  summaries: InningsSummary[];
  onSummaryGenerated: (summary: InningsSummary) => void;
}

export function InningsSummaryCard({
  matchId,
  token,
  user,
  currentInnings,
  summaries,
  onSummaryGenerated,
}: InningsSummaryCardProps) {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = user?.role === "admin";
  if (summaries.length === 0 && !isAdmin) return null;

  const handleGenerate = async () => {
    if (!token || !isAdmin) return;
    setError(null);
    setGenerating(true);
    try {
      const response = await api.generateSummary(matchId, token, {
        innings: currentInnings,
        force: true,
      });
      onSummaryGenerated(response.summary);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not generate innings summary."
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-white">
            Innings highlights
          </h2>
        </div>

        {isAdmin && (
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate()}
            className="min-h-8 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300 transition active:scale-95 hover:bg-sky-500/25 disabled:opacity-50"
          >
            {generating ? "Summarizing..." : "Generate summary"}
          </button>
        )}
      </div>

      {error && (
        <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      {summaries.length === 0 ? (
        <p className="mt-3 text-xs text-slate-400">
          Highlights generate automatically when the innings ends, or tap
          Generate summary to preview now.
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {summaries.map((summary) => (
            <div
              key={`${summary.match_id}-${summary.innings}`}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-white tabular-nums">
                  Innings {summary.innings} · {summary.runs}/{summary.wickets} (
                  {summary.overs} ov)
                </span>
              </div>

              <ol className="mt-2.5 space-y-2 text-sm text-slate-200">
                {summary.highlights.slice(0, 3).map((point, index) => (
                  <li key={index} className="flex gap-2.5 leading-snug">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-bold text-emerald-300">
                      {index + 1}
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
