import { describe, it, expect } from "bun:test";
import { TokenBucketRateLimiter } from "../runner.service";

describe("TokenBucketRateLimiter", () => {
  it("should allow acquisition when tokens are available", async () => {
    const rateLimiter = new TokenBucketRateLimiter(5, 1); // 5 tokens, 1 token/second refill
    
    // Should be able to acquire immediately
    const startTime = Date.now();
    await rateLimiter.acquire();
    const duration = Date.now() - startTime;
    
    expect(duration).toBeLessThan(100); // Should be very fast
  });

  it("should limit acquisitions when tokens are exhausted", async () => {
    const rateLimiter = new TokenBucketRateLimiter(2, 0.5); // 2 tokens, 0.5 token/second refill
    
    // Acquire all tokens
    await rateLimiter.acquire();
    await rateLimiter.acquire();
    
    // Next acquisition should be delayed
    const startTime = Date.now();
    await rateLimiter.acquire();
    const duration = Date.now() - startTime;
    
    expect(duration).toBeGreaterThan(1000); // Should wait for refill
  });

  it("should refill tokens over time", async () => {
    const rateLimiter = new TokenBucketRateLimiter(1, 2); // 1 token, 2 tokens/second refill
    
    // Acquire the only token
    await rateLimiter.acquire();
    
    // Wait for refill
    await new Promise(resolve => setTimeout(resolve, 600));
    
    // Should be able to acquire again
    const startTime = Date.now();
    await rateLimiter.acquire();
    const duration = Date.now() - startTime;
    
    expect(duration).toBeLessThan(100); // Should be fast after refill
  });

  it("should handle multiple concurrent requests", async () => {
    const rateLimiter = new TokenBucketRateLimiter(2, 1); // 2 tokens, 1 token/second refill
    
    // Start multiple acquisitions
    const promises = [];
    for (let i = 0; i < 4; i++) {
      promises.push(rateLimiter.acquire());
    }
    
    // Should complete all eventually
    await Promise.all(promises);
    
    // If we got here without hanging, the rate limiter works
    expect(true).toBe(true);
  });
});
