import { ConnectionOptions } from 'bullmq';

/**
 * Turns REDIS_URL into BullMQ connection options.
 *
 *   Upstash:  rediss://default:<password>@<endpoint>.upstash.io:6379
 *   Local:    redis://localhost:6379
 *
 *
 */
export function redisConnectionFromUrl(url: string): ConnectionOptions {
  const parsed = new URL(url);

  return {
    host: parsed.hostname,
    port: Number(parsed.port) || 6379,
    username: decodeURIComponent(parsed.username) || undefined,
    password: decodeURIComponent(parsed.password) || undefined,
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
  };
}
