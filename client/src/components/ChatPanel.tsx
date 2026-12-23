import { useEffect, useRef, useState, type FormEvent } from "react";
import { MessageSquare, Send, Trash2 } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { formatTime } from "../lib/format";
import type { AuthUser, ChatMessage } from "../types";

interface ChatPanelProps {
  matchId: string;
  token: string | null;
  user: AuthUser | null;
  messages: ChatMessage[];
  onMessageSent: (message: ChatMessage) => void;
  onMessageDeleted: (messageId: number) => void;
  onRequireAuth: () => void;
}

export function ChatPanel({
  matchId,
  token,
  user,
  messages,
  onMessageSent,
  onMessageDeleted,
  onRequireAuth,
}: ChatPanelProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || !user) {
      onRequireAuth();
      return;
    }

    const trimmed = text.trim();
    if (!trimmed) return;

    setError(null);
    setSending(true);
    try {
      const response = await api.sendChat(matchId, token, trimmed);
      onMessageSent(response.message);
      setText("");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to send message."
      );
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (messageId: number) => {
    if (!token || user?.role !== "admin") return;
    setError(null);
    setDeletingId(messageId);

    try {
      await api.deleteChat(matchId, token, messageId);
      onMessageDeleted(messageId);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete message."
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Fan chat</h2>
        </div>
        <span className="text-[11px] text-slate-400 sm:text-xs">
          Moderated · 5 msgs / 10s
        </span>
      </div>

      <div
        ref={listRef}
        className="mt-3 h-[48dvh] min-h-[260px] max-h-[420px] space-y-2 overflow-y-auto pr-1 lg:h-72"
      >
        {messages.length === 0 ? (
          <p className="py-12 text-center text-xs text-slate-500">
            No messages yet. Start the discussion.
          </p>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className="rounded-xl border border-slate-800/80 bg-slate-950/70 px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-slate-100">
                    {msg.user_name}
                  </span>
                  {msg.user_role === "admin" && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-300">
                      Admin
                    </span>
                  )}
                  <span className="text-[10px] text-slate-500 tabular-nums">
                    {formatTime(msg.created_at)}
                  </span>
                </div>

                {user?.role === "admin" && (
                  <button
                    type="button"
                    disabled={deletingId === msg.id}
                    onClick={() => void handleDelete(msg.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition active:scale-95 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-50"
                    title="Delete message"
                    aria-label="Delete message"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-1 break-words text-sm text-slate-200">{msg.text}</p>
            </div>
          ))
        )}
      </div>

      {error && (
        <p className="mt-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="mt-3 space-y-1.5">
        <div className="flex gap-2">
          <input
            type="text"
            maxLength={300}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (error) setError(null);
            }}
            placeholder={
              user ? "Share your take (no links or spam)..." : "Sign in to join fan chat"
            }
            disabled={!user || sending}
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-base text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
          />
          <button
            type={user ? "submit" : "button"}
            onClick={!user ? onRequireAuth : undefined}
            disabled={sending || (Boolean(user) && text.trim().length === 0)}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition active:scale-95 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {user ? "Send" : "Sign in"}
          </button>
        </div>
        {user && (
          <div className="text-right text-[10px] text-slate-500 tabular-nums">
            {text.length}/300
          </div>
        )}
      </form>
    </section>
  );
}