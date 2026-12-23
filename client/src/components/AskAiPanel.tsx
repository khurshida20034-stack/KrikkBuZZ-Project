import { useState, type FormEvent } from "react";
import { Send, Sparkles } from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { AskAnswerResult } from "../types";

interface AskAiPanelProps {
  matchId: string;
}

const SUGGESTIONS = [
  "What is the current score and run rate?",
  "Who is the top scorer and best bowler so far?",
  "Who won the toss and which stadium is this at?",
];

export function AskAiPanel({ matchId }: AskAiPanelProps) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AskAnswerResult | null>(null);

  const runQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (trimmed.length < 2) return;

    setError(null);
    setLoading(true);
    try {
      const response = await api.askMatch(matchId, trimmed);
      setResult(response);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not get an answer right now."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runQuestion(question);
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-white">Ask match AI</h2>
        </div>
        <span className="text-[11px] text-slate-400">Grounded in live feed</span>
      </div>

      <form onSubmit={handleSubmit} className="mt-3.5 flex gap-2">
        <input
          type="text"
          maxLength={300}
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value);
            if (error) setError(null);
          }}
          placeholder="Ask about score, batters, bowlers, or recent overs..."
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || question.trim().length < 2}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          {loading ? "Thinking..." : "Ask"}
        </button>
      </form>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((item) => (
          <button
            key={item}
            type="button"
            disabled={loading}
            onClick={() => {
              setQuestion(item);
              void runQuestion(item);
            }}
            className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-slate-600 hover:text-white disabled:opacity-50"
          >
            {item}
          </button>
        ))}
      </div>

      {error && (
        <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      {result && (
        <div className="mt-3.5 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
            {result.answer}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
            <span
              className={`rounded-full px-2 py-0.5 font-medium ${
                result.source === "gemini"
                  ? "bg-sky-500/15 text-sky-300"
                  : "bg-slate-800 text-slate-300"
              }`}
            >
              {result.source === "gemini"
                ? `Gemini${result.model ? ` (${result.model})` : ""}`
                : "Local fallback"}
            </span>
            <span className="tabular-nums">
              Grounded at {result.groundedAt.runs}/{result.groundedAt.wickets} (
              {result.groundedAt.overs} ov, #{result.groundedAt.lastSeq})
            </span>
          </div>
        </div>
      )}
    </section>
  );
}