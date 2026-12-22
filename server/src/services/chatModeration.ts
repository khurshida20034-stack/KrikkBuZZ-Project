const RATE_LIMIT_WINDOW_MS = 10_000;
const RATE_LIMIT_MAX_MESSAGES = 5;

const BLOCKED_TERMS = [
  "idiot",
  "stupid",
  "bastard",
  "asshole",
  "bitch",
  "fuck",
  "shit",
  "scam",
  "free crypto",
  "fixed match",
  "match fixing",
];

// Tracks recent message timestamps per userId (in-memory for single-server dev)
const userMessageTimestamps = new Map<number, number[]>();

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec?: number;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const BLOCKED_PATTERNS = BLOCKED_TERMS.map(
  (term) => new RegExp(`\\b${escapeRegex(term)}\\b`, "i")
);

const SPAM_LINK_PATTERN = /(https?:\/\/|www\.|t\.me\/|bit\.ly\/)/i;

export function stripInvisibleChars(text: string): string {
  return text.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
}

function normalizeForFilter(text: string): string {
  return text
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/@/g, "a")
    .replace(/\$/g, "s")
    // Collapse stretched letters like "stuuupid" -> "stupid" while keeping "classic" intact
    .replace(/([a-z])\1{2,}/g, "$1");
}

export function checkMessageModeration(rawText: string): ModerationResult {
  const cleaned = stripInvisibleChars(rawText);

  if (cleaned.length === 0) {
    return { allowed: false, reason: "Message cannot be empty." };
  }

  if (SPAM_LINK_PATTERN.test(cleaned)) {
    return { allowed: false, reason: "External links are not allowed in fan chat." };
  }

  const normalized = normalizeForFilter(cleaned);
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        reason: "Message violates community guidelines.",
      };
    }
  }

  return { allowed: true };
}

// Sliding-window rate limit: max 5 messages per 10 seconds per user
export function checkRateLimit(userId: number): RateLimitResult {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  const recent = (userMessageTimestamps.get(userId) ?? []).filter(
    (timestamp) => timestamp > windowStart
  );

  if (recent.length >= RATE_LIMIT_MAX_MESSAGES) {
    userMessageTimestamps.set(userId, recent);
    const oldest = recent[0];
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  userMessageTimestamps.set(userId, recent);
  return { allowed: true };
}