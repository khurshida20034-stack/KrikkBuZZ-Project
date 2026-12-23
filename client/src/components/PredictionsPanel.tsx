import { useState, type FormEvent } from "react";
import { Minus, Plus, Target, Trophy } from "lucide-react";
import { api, ApiError } from "../lib/api";
import type {
  AuthUser,
  LeaderboardEntry,
  Prediction,
  RunBucket,
} from "../types";

interface PredictionsPanelProps {
  matchId: string;
  token: string | null;
  user: AuthUser | null;
  currentInnings: number;
  nextOpenOver: number;
  predictions: Prediction[];
  leaderboard: LeaderboardEntry[];
  onPredictionCreated: (prediction: Prediction) => void;
  onRequireAuth: () => void;
}

const BUCKETS: { value: RunBucket; label: string }[] = [
  { value: "0-5", label: "0–5 runs" },
  { value: "6-10", label: "6–10 runs" },
  { value: "11+", label: "11+ runs" },
];

export function PredictionsPanel({
  matchId,
  token,
  user,
  currentInnings,
  nextOpenOver,
  predictions,
  leaderboard,
  onPredictionCreated,
  onRequireAuth,
}: PredictionsPanelProps) {
  const [selectedOver, setSelectedOver] = useState<number | null>(null);
  const [bucket, setBucket] = useState<RunBucket>("6-10");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeOver =
    selectedOver !== null && selectedOver >= nextOpenOver
      ? selectedOver
      : nextOpenOver;

  const alreadyPredicted = predictions.some(
    (p) => Number(p.innings) === Number(currentInnings) && Number(p.over) === activeOver
  );

  const updateOver = (next: number) => {
    const clamped = Math.max(nextOpenOver, Math.min(50, next));
    setSelectedOver(clamped);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || !user) {
      onRequireAuth();
      return;
    }

    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      const response = await api.createPrediction(matchId, token, {
        over: activeOver,
        bucket,
      });
      onPredictionCreated(response.prediction);
      setNotice(`Saved pick for over ${activeOver}: ${bucket} runs.`);
      setSelectedOver(Math.min(50, activeOver + 1));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not save prediction."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">Over predictions</h2>
          </div>
          <span className="text-xs text-slate-400">Open: Over {nextOpenOver}</span>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="prediction-over" className="text-xs font-medium text-slate-300">
              Target over (Inn {currentInnings})
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={activeOver <= nextOpenOver}
                onClick={() => updateOver(activeOver - 1)}
                aria-label="Decrease target over"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-950 text-slate-300 transition active:scale-95 hover:border-slate-600 hover:text-white disabled:opacity-40"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                id="prediction-over"
                type="number"
                inputMode="numeric"
                min={nextOpenOver}
                max={50}
                value={activeOver}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  updateOver(Number.isInteger(value) ? value : nextOpenOver);
                }}
                className="h-10 w-16 rounded-xl border border-slate-700 bg-slate-950 px-2 text-center text-base font-semibold text-white tabular-nums focus:border-emerald-500 focus:outline-none sm:text-sm"
              />
              <button
                type="button"
                disabled={activeOver >= 50}
                onClick={() => updateOver(activeOver + 1)}
                aria-label="Increase target over"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-950 text-slate-300 transition active:scale-95 hover:border-slate-600 hover:text-white disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setBucket(option.value);
                  setError(null);
                  setNotice(null);
                }}
                className={`min-h-11 rounded-xl border px-2 py-2.5 text-xs font-semibold transition active:scale-[0.98] ${
                  bucket === option.value
                    ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                    : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600 hover:text-white"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          {error && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}
          {notice && (
            <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              {notice}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || (Boolean(user) && alreadyPredicted)}
            className="min-h-11 w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 transition active:scale-[0.99] hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {!user
              ? "Sign in to lock prediction"
              : alreadyPredicted
                ? `Already predicted over ${activeOver}`
                : submitting
                  ? "Locking pick..."
                  : `Lock pick for over ${activeOver}`}
          </button>
        </form>

        {user && predictions.length > 0 && (
          <div className="mt-4 border-t border-slate-800 pt-3">
            <h3 className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Your picks
            </h3>
            <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto pr-1">
              {predictions.map((prediction) => {
                const statusClass =
                  prediction.points === null
                    ? "bg-slate-800 text-slate-300"
                    : prediction.points > 0
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-rose-500/15 text-rose-300";

                const statusLabel =
                  prediction.points === null
                    ? "Pending"
                    : prediction.points > 0
                      ? `+${prediction.points} pts`
                      : "0 pts";

                return (
                  <li
                    key={prediction.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                  >
                    <span className="text-slate-300 tabular-nums">
                      Inn {prediction.innings} · Over {prediction.over} ·{" "}
                      <span className="font-semibold text-white">{prediction.bucket}</span>
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusClass}`}>
                      {statusLabel}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5">
        <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
          <Trophy className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-white">Leaderboard</h2>
        </div>

        {leaderboard.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No scored predictions yet.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-2 pr-2 font-medium">#</th>
                  <th className="pb-2 pr-2 font-medium">Fan</th>
                  <th className="pb-2 pr-2 text-right font-medium">Hits</th>
                  <th className="pb-2 text-right font-medium">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {leaderboard.map((entry) => (
                  <tr
                    key={entry.user_id}
                    className={
                      user?.id === entry.user_id ? "bg-emerald-500/5 text-white" : "text-slate-300"
                    }
                  >
                    <td className="py-2.5 pr-2 font-medium tabular-nums text-slate-400">
                      {entry.rank}
                    </td>
                    <td className="py-2.5 pr-2 font-medium text-slate-100">{entry.name}</td>
                    <td className="py-2.5 pr-2 text-right tabular-nums text-slate-400">
                      {entry.correct_predictions}/{entry.total_predictions}
                    </td>
                    <td className="py-2.5 text-right font-semibold tabular-nums text-emerald-300">
                      {entry.total_points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}