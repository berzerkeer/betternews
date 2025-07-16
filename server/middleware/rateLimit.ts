import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";

import type { Context } from "~/context.ts";

interface RateLimitStore {
  [key: string]: {
    count: number;
    resetTime: number;
  };
}

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (c: never) => string;
}

const store: RateLimitStore = {};

function cleanupExpiredEntries() {
  const now = Date.now();
  for (const key in store) {
    if (store[key].resetTime < now) {
      delete store[key];
    }
  }
}

setInterval(cleanupExpiredEntries, 60000);

export function createRateLimit(options: RateLimitOptions) {
  const {
    windowMs,
    maxRequests,
    keyGenerator = (c) =>
      c.req.header("x-forwarded-for") || c.req.header("x-real-ip") || "unknown",
  } = options;

  return createMiddleware<Context>(async (c, next) => {
    const key = keyGenerator(c);
    const now = Date.now();
    const resetTime = now + windowMs;

    if (!store[key] || store[key].resetTime < now) {
      store[key] = {
        count: 1,
        resetTime,
      };
    } else {
      store[key].count++;
    }

    if (store[key].count > maxRequests) {
      const retryAfter = Math.ceil((store[key].resetTime - now) / 1000);
      c.header("Retry-After", retryAfter.toString());
      c.header("X-RateLimit-Limit", maxRequests.toString());
      c.header("X-RateLimit-Remaining", "0");
      c.header("X-RateLimit-Reset", store[key].resetTime.toString());

      throw new HTTPException(429, {
        message: "Too many requests. Please try again later.",
      });
    }

    c.header("X-RateLimit-Limit", maxRequests.toString());
    c.header(
      "X-RateLimit-Remaining",
      (maxRequests - store[key].count).toString(),
    );
    c.header("X-RateLimit-Reset", store[key].resetTime.toString());

    await next();
  });
}

export const authRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
});
