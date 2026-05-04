import { RateLimiter } from "../../src/rateLimit";

describe("RateLimiter", () => {
  let limiter: RateLimiter;

  afterEach(() => {
    limiter?.destroy();
  });

  it("allows requests under the limit", () => {
    limiter = new RateLimiter({ windowMs: 60_000, maxRequests: 5 });

    for (let i = 0; i < 5; i++) {
      const result = limiter.consume("test-key");
      expect(result.allowed).toBe(true);
    }
  });

  it("blocks requests over the limit", () => {
    limiter = new RateLimiter({ windowMs: 60_000, maxRequests: 3 });

    for (let i = 0; i < 3; i++) {
      expect(limiter.consume("test-key").allowed).toBe(true);
    }

    const blocked = limiter.consume("test-key");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(blocked.retryAfterMs).toBeLessThanOrEqual(60_000);
  });

  it("tracks separate keys independently", () => {
    limiter = new RateLimiter({ windowMs: 60_000, maxRequests: 1 });

    expect(limiter.consume("ip-a").allowed).toBe(true);
    expect(limiter.consume("ip-b").allowed).toBe(true);

    expect(limiter.consume("ip-a").allowed).toBe(false);
    expect(limiter.consume("ip-b").allowed).toBe(false);
  });

  it("allows requests again after the window expires", async () => {
    limiter = new RateLimiter({ windowMs: 100, maxRequests: 1 });

    expect(limiter.consume("test").allowed).toBe(true);
    expect(limiter.consume("test").allowed).toBe(false);

    await new Promise((r) => setTimeout(r, 150));

    expect(limiter.consume("test").allowed).toBe(true);
  });

  it("reset clears a specific key", () => {
    limiter = new RateLimiter({ windowMs: 60_000, maxRequests: 1 });

    expect(limiter.consume("key-a").allowed).toBe(true);
    expect(limiter.consume("key-a").allowed).toBe(false);

    limiter.reset("key-a");

    expect(limiter.consume("key-a").allowed).toBe(true);
  });

  it("retryAfterMs decreases over time", async () => {
    limiter = new RateLimiter({ windowMs: 500, maxRequests: 1 });

    limiter.consume("test");
    const first = limiter.consume("test");
    expect(first.allowed).toBe(false);

    await new Promise((r) => setTimeout(r, 200));

    const second = limiter.consume("test");
    expect(second.allowed).toBe(false);
    expect(second.retryAfterMs).toBeLessThan(first.retryAfterMs);
  });

  it("handles maxRequests of 1 as a strict single-request limit", () => {
    limiter = new RateLimiter({ windowMs: 60_000, maxRequests: 1 });

    expect(limiter.consume("k").allowed).toBe(true);
    expect(limiter.consume("k").allowed).toBe(false);
    expect(limiter.consume("k").allowed).toBe(false);
  });

  it("destroy clears all state", () => {
    limiter = new RateLimiter({ windowMs: 60_000, maxRequests: 1 });

    limiter.consume("test");
    limiter.destroy();

    const fresh = new RateLimiter({ windowMs: 60_000, maxRequests: 1 });
    expect(fresh.consume("test").allowed).toBe(true);
    fresh.destroy();
  });
});
