import { useEffect, useRef, useState } from "react";
import type { WsServerEvent } from "../types";

export type ConnectionStatus = "connecting" | "live" | "reconnecting" | "offline";

interface UseMatchSocketOptions {
  matchId: string;
  enabled: boolean;
  getLastSeq: () => number;
  onEvent: (event: WsServerEvent) => void;
}

function buildWsUrl(matchId: string, since: number): string {
  const configuredBase = (import.meta.env.VITE_WS_URL as string | undefined)?.replace(
    /\/$/,
    ""
  );
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const base = configuredBase || `${protocol}//${window.location.host}`;
  const params = new URLSearchParams({ matchId, since: String(since) });
  return `${base}/ws?${params.toString()}`;
}

export function useMatchSocket({
  matchId,
  enabled,
  getLastSeq,
  onEvent,
}: UseMatchSocketOptions): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>("offline");
  const getLastSeqRef = useRef(getLastSeq);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    getLastSeqRef.current = getLastSeq;
    onEventRef.current = onEvent;
  }, [getLastSeq, onEvent]);

  useEffect(() => {
    if (!enabled || !matchId) {
      setStatus("offline");
      return;
    }

    let disposed = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;

      setStatus(attempt === 0 ? "connecting" : "reconnecting");
      const since = getLastSeqRef.current();
      socket = new WebSocket(buildWsUrl(matchId, since));

      socket.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setStatus("live");
      };

      socket.onmessage = (msgEvent) => {
        if (disposed) return;
        try {
          const parsed = JSON.parse(String(msgEvent.data)) as WsServerEvent;
          onEventRef.current(parsed);
        } catch {
          // Ignore malformed frames
        }
      };

      socket.onerror = () => {
        socket?.close();
      };

      socket.onclose = () => {
        if (disposed) return;
        attempt += 1;
        setStatus("reconnecting");
        // Exponential backoff capped at 10s
        const delayMs = Math.min(1000 * 2 ** Math.min(attempt - 1, 4), 10_000);
        retryTimer = window.setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      socket?.close();
    };
  }, [matchId, enabled]);

  return status;
}