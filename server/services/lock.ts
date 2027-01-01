import crypto from "node:crypto";
import { Redis } from "ioredis";

let redisClient: Redis | null = null;
let redisReady = false;

const RELEASE_LOCK_LUA = `
  if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
  else
    return 0
  end
`;

export function initRedis(): Redis | null {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  if (redisClient) return redisClient;

  redisClient = new Redis(url, {
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
    lazyConnect: false,
  });

  redisClient.on("ready", () => {
    redisReady = true;
    console.log("[Redis] Connected and ready for distributed locks.");
  });

  redisClient.on("error", (err: Error) => {
    redisReady = false;
    console.warn("[Redis] Connection warning:", err.message);
  });

  redisClient.on("close", () => {
    redisReady = false;
  });

  return redisClient;
}

// In-process fallback mutex per userId when Redis is unavailable (e.g., local dev / unit tests)
const localQueues = new Map<string, Promise<void>>();

async function withLocalLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = localQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  localQueues.set(key, chained);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (localQueues.get(key) === chained) {
      localQueues.delete(key);
    }
  }
}

export async function withUserLock<T>(
  userId: string,
  fn: () => Promise<T>,
  ttlMs = 5000,
): Promise<T> {
  const lockKey = `lock:user:${userId}`;

  if (!redisClient || !redisReady) {
    return withLocalLock(lockKey, fn);
  }

  const token = crypto.randomUUID();
  let acquired = false;
  const maxRetries = 40;

  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await redisClient.set(lockKey, token, "PX", ttlMs, "NX");
      if (res === "OK") {
        acquired = true;
        break;
      }
    } catch {
      // Redis hiccup: gracefully fall back to local queue lock
      return withLocalLock(lockKey, fn);
    }
    await new Promise((r) => setTimeout(r, 50));
  }

  if (!acquired) {
    throw new Error("يوجد أمر قيد التنفيذ حالياً لحسابك. يرجى المحاولة بعد لحظات.");
  }

  try {
    return await fn();
  } finally {
    try {
      await redisClient.eval(RELEASE_LOCK_LUA, 1, lockKey, token);
    } catch {
      // Key will expire automatically via PX TTL
    }
  }
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit().catch(() => {});
    redisClient = null;
    redisReady = false;
  }
}
