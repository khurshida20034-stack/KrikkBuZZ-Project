import type http from "node:http";
import { randomUUID } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { createClient } from "redis";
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

interface RedisEnvelope {
  sourceId: string;
  matchId: string;
  event: BroadcastEvent;
}

interface ClientState {
  ws: WebSocket;
  matchId: string;
  isAlive: boolean;
  isReplaying: boolean;
  lastSentSeq: number;
  pendingQueue: BroadcastEvent[];
}

const INSTANCE_ID = process.env.INSTANCE_ID?.trim() || randomUUID();
const REDIS_CHANNEL =
  process.env.REDIS_CHANNEL?.trim() || "krikbuzz:match-events";

// One room (Set of connected clients) per matchId
const rooms = new Map<string, Set<ClientState>>();

interface RedisSubClient {
  readonly isReady: boolean;
  readonly isOpen: boolean;
  quit(): Promise<unknown>;
}

interface RedisPubClient extends RedisSubClient {
  publish(channel: string, message: string): Promise<unknown>;
}

let pubClient: RedisPubClient | null = null;
let subClient: RedisSubClient | null = null;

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

// Deliver an event strictly to sockets connected to THIS instance
function broadcastLocal(matchId: string, event: BroadcastEvent) {
  const room = rooms.get(matchId);
  if (!room) return;

  for (const client of room) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;

    // During DB replay, buffer live events so nothing arrives out of order
    if (client.isReplaying) {
      client.pendingQueue.push(event);
      continue;
    }

    if (event.type === "match_reset") {
      client.lastSentSeq = 0;
    }

    if (event.type === "ball") {
      if (event.seq <= client.lastSentSeq) continue;
      client.lastSentSeq = event.seq;
    }

    sendJson(client.ws, event);
  }
}

function publishToRedis(matchId: string, event: BroadcastEvent) {
  if (!pubClient?.isReady) return;

  const envelope: RedisEnvelope = {
    sourceId: INSTANCE_ID,
    matchId,
    event,
  };

  void pubClient
    .publish(REDIS_CHANNEL, JSON.stringify(envelope))
    .catch((err: unknown) => {
      console.warn("[redis] Publish failed:", (err as Error).message);
    });
}

function handleRedisMessage(rawMessage: string) {
  try {
    const parsed = JSON.parse(rawMessage) as Partial<RedisEnvelope>;
    if (
      typeof parsed.sourceId !== "string" ||
      typeof parsed.matchId !== "string" ||
      !parsed.event ||
      typeof parsed.event.type !== "string"
    ) {
      return;
    }

    // Skip our own echo since local clients already received the event
    if (parsed.sourceId === INSTANCE_ID) return;

    broadcastLocal(parsed.matchId, parsed.event);
  } catch (err) {
    console.warn("[redis] Ignored malformed pub/sub message:", err);
  }
}

export async function initRedisPubSub(): Promise<void> {
  if (pubClient || subClient) return;

  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    console.log(
      "[redis] REDIS_URL not set; running WebSocket hub in single-instance mode"
    );
    return;
  }

  const pub = createClient({ url: redisUrl });
  const sub = pub.duplicate();

  // Attach error listeners before connecting so transient drops don't crash Node
  pub.on("error", (err: Error) => {
    console.warn("[redis] Publisher error:", err.message);
  });
  sub.on("error", (err: Error) => {
    console.warn("[redis] Subscriber error:", err.message);
  });

  try {
    await Promise.all([pub.connect(), sub.connect()]);
    await sub.subscribe(REDIS_CHANNEL, (message: string) => {
      handleRedisMessage(message);
    });

    pubClient = pub;
    subClient = sub;
    console.log(
      `[redis] Pub/sub connected on channel "${REDIS_CHANNEL}" (instance=${INSTANCE_ID})`
    );
  } catch (err) {
    console.warn(
      "[redis] Connection failed; continuing in single-instance mode:",
      (err as Error).message
    );
    await Promise.allSettled([
      sub.isOpen ? sub.disconnect() : Promise.resolve(),
      pub.isOpen ? pub.disconnect() : Promise.resolve(),
    ]);
    pubClient = null;
    subClient = null;
  }
}

export async function closeRedisPubSub(): Promise<void> {
  const clients = [subClient, pubClient].filter(
    (client): client is RedisSubClient => client !== null
  );
  subClient = null;
  pubClient = null;

  await Promise.allSettled(
    clients.map(async (client) => {
      if (client.isOpen) {
        await client.quit();
      }
    })
  );
}

export function getInstanceId(): string {
  return INSTANCE_ID;
}

export function getRedisStatus(): "connected" | "disabled" | "disconnected" {
  if (!process.env.REDIS_URL?.trim()) return "disabled";
  return pubClient?.isReady && subClient?.isReady ? "connected" : "disconnected";
}

// Fan out locally right away and publish to peer instances via Redis
export function broadcastToMatch(matchId: string, event: BroadcastEvent) {
  broadcastLocal(matchId, event);
  publishToRedis(matchId, event);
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
      if (queued.type === "match_reset") {
        client.lastSentSeq = 0;
      }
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