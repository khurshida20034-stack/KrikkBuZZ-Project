import type http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { pool } from "../db/pool.js";
import type { BallRecord, Scoreboard } from "../services/cricketEngine.js";
import type { InningsSummaryRecord } from "../services/ai.js";

export type BroadcastEvent =
  | { type: "ball"; seq: number; ball: BallRecord; scoreboard?: Scoreboard }
  | { type: "commentary"; seq: number; commentary: string }
  | { type: "chat"; message: unknown }
  | { type: "chat_deleted"; messageId: number }
  | { type: "leaderboard"; leaderboard: unknown }
  | { type: "innings_summary"; summary: InningsSummaryRecord }
  | { type: "match_reset"; matchId: string; currentInnings: number };

interface ClientState {
  ws: WebSocket;
  matchId: string;
  isAlive: boolean;
  isReplaying: boolean;
  lastSentSeq: number;
  pendingQueue: BroadcastEvent[];
}

// One room (Set of connected clients) per matchId
const rooms = new Map<string, Set<ClientState>>();

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function addClient(client: ClientState) {
  let room = rooms.get(client.matchId);
  if (!room) {
    room = new Set<ClientState>();
    rooms.set(client.matchId, room);
  }
  room.add(client);
}

function removeClient(client: ClientState) {
  const room = rooms.get(client.matchId);
  if (!room) return;

  room.delete(client);
  // Delete empty room keys so old matchIds don't leak memory
  if (room.size === 0) {
    rooms.delete(client.matchId);
  }
}

// Fan out an event to every connected client watching this match
export function broadcastToMatch(matchId: string, event: BroadcastEvent) {
  const room = rooms.get(matchId);
  if (!room) return;

  for (const client of room) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;

    // During DB replay, buffer live events so nothing arrives out of order
    if (client.isReplaying) {
      client.pendingQueue.push(event);
      continue;
    }

    if (event.type === "ball") {
      if (event.seq <= client.lastSentSeq) continue;
      client.lastSentSeq = event.seq;
    }

    sendJson(client.ws, event);
  }
}

export function getConnectedCount(matchId: string): number {
  return rooms.get(matchId)?.size ?? 0;
}

async function replayMissedBalls(client: ClientState, since: number) {
  try {
    const result = await pool.query<BallRecord>(
      `SELECT id, match_id, seq, innings, over, ball_in_over,
              batter, bowler, runs, extras, extra_type,
              is_legal, is_wicket, wicket_type, commentary, created_at
       FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC`,
      [client.matchId, since]
    );

    if (client.ws.readyState !== WebSocket.OPEN) return;

    // 1. Send missed balls from Postgres in strict ascending order
    for (const ball of result.rows) {
      const seq = Number(ball.seq);
      if (seq > client.lastSentSeq) {
        sendJson(client.ws, { type: "ball", seq, ball });
        client.lastSentSeq = seq;
      }
    }

    // 2. Flush live events that arrived while Postgres was running
    for (const queued of client.pendingQueue) {
      if (queued.type === "ball") {
        if (queued.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = queued.seq;
      }
      sendJson(client.ws, queued);
    }

    client.pendingQueue = [];
    client.isReplaying = false;
  } catch (err) {
    console.error(`Replay failed for match=${client.matchId}:`, err);
    // Close with 1011 so the client reconnects and retries from its old `since`
    client.pendingQueue = [];
    client.isReplaying = false;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.close(1011, "Failed to replay missed balls");
    }
  }
}

export function attachWebSocketHub(server: http.Server) {
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws: WebSocket, req: http.IncomingMessage) => {
    const url = new URL(req.url ?? "/ws", "http://localhost");
    const matchId = url.searchParams.get("matchId")?.trim();
    const sinceRaw = url.searchParams.get("since");

    if (!matchId) {
      ws.close(1008, "Query parameter 'matchId' is required");
      return;
    }

    let since: number | null = null;
    if (sinceRaw !== null && sinceRaw !== "") {
      const parsed = Number(sinceRaw);
      if (!Number.isInteger(parsed) || parsed < 0) {
        ws.close(1008, "Query parameter 'since' must be a non-negative integer");
        return;
      }
      since = parsed;
    }

    const client: ClientState = {
      ws,
      matchId,
      isAlive: true,
      isReplaying: since !== null,
      lastSentSeq: since ?? 0,
      pendingQueue: [],
    };

    // Add to room synchronously BEFORE any await so no live ball slips through
    addClient(client);

    ws.on("pong", () => {
      client.isAlive = true;
    });

    ws.on("close", () => {
      removeClient(client);
    });

    ws.on("error", () => {
      removeClient(client);
    });

    sendJson(ws, { type: "connected", matchId, since });

    if (since !== null) {
      void replayMissedBalls(client, since);
    }
  });

  // Drop silently disconnected sockets every 30 seconds
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          removeClient(client);
          client.ws.terminate();
          continue;
        }
        client.isAlive = false;
        client.ws.ping();
      }
    }
  }, 30_000);

  wss.on("close", () => {
    clearInterval(heartbeat);
  });

  return wss;
}