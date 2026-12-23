import type { BallRecord } from "../types";

export function formatOverLabel(ball: BallRecord): string {
  const overBase = Math.max(0, Number(ball.over) - 1);
  return `${overBase}.${ball.ball_in_over}`;
}

export function getBallOutcomeLabel(ball: BallRecord): string {
  if (ball.is_wicket) return "W";
  const runs = Number(ball.runs);
  const extras = Number(ball.extras);
  const total = runs + extras;

  if (ball.extra_type === "wide") return total > 1 ? `${total}Wd` : "Wd";
  if (ball.extra_type === "no_ball") return runs > 0 ? `${runs}Nb` : "Nb";
  if (ball.extra_type === "bye") return `${extras}B`;
  if (ball.extra_type === "leg_bye") return `${extras}Lb`;
  return String(runs);
}

export function getBallToneClass(ball: BallRecord): string {
  if (ball.is_wicket) return "border-rose-500/40 bg-rose-500/20 text-rose-300";
  if (Number(ball.runs) === 6) return "border-emerald-500/40 bg-emerald-500/20 text-emerald-300";
  if (Number(ball.runs) === 4) return "border-sky-500/40 bg-sky-500/20 text-sky-300";
  if (ball.extra_type) return "border-amber-500/40 bg-amber-500/20 text-amber-300";
  if (Number(ball.runs) === 0) return "border-slate-700 bg-slate-800/90 text-slate-400";
  return "border-slate-600 bg-slate-800 text-slate-100";
}

export function formatTime(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}