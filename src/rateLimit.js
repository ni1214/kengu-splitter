'use strict';

const MODEL_CONFIGS = {
  'gemini-2.5-flash-lite': { intervalMs: 8000 },
  'gemini-2.5-flash':      { intervalMs: 16000 },
  'gemini-2.5-pro':        { intervalMs: 16000 },
  'claude-sonnet-4-20250514': { intervalMs: 1000 },
};

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

class RateLimiter {
  constructor(model) {
    this.config = MODEL_CONFIGS[model] || { intervalMs: 8000 };
    this.lastRequestTime = 0;
    this.aborted = false;
  }

  abort() {
    this.aborted = true;
  }

  async _countdown(ms, onCountdown) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (this.aborted) throw new Error('ABORTED');
      const remaining = Math.ceil((end - Date.now()) / 1000);
      if (onCountdown) onCountdown(remaining);
      await sleep(500);
    }
  }

  async wait(onCountdown) {
    if (this.aborted) throw new Error('ABORTED');
    const elapsed = Date.now() - this.lastRequestTime;
    const wait = Math.max(0, this.config.intervalMs - elapsed);
    if (wait > 0) await this._countdown(wait, onCountdown);
    this.lastRequestTime = Date.now();
  }

  _extractRetryAfter(message) {
    const m = message.match(/retry[_ ]in\s+([\d.]+)\s*s/i);
    if (m) return parseFloat(m[1]);
    const m2 = message.match(/retry after\s+(\d+)/i);
    if (m2) return parseInt(m2[1]);
    return 0;
  }

  async executeWithRetry(fn, onCountdown, maxRetries = 4) {
    let attempt = 0;
    while (true) {
      try {
        await this.wait(onCountdown);
        return await fn();
      } catch (err) {
        if (this.aborted || err.message === 'ABORTED') throw err;

        const is429 = err.status === 429 ||
          (err.message && err.message.includes('429')) ||
          (err.message && err.message.includes('RESOURCE_EXHAUSTED'));

        if (is429 && attempt < maxRetries) {
          const waitSec = this._extractRetryAfter(err.message || '') ||
            this._extractRetryAfter(JSON.stringify(err) || '');

          if (waitSec > 120) {
            throw new Error('QUOTA_EXCEEDED');
          }

          const waitMs = (waitSec > 0 ? waitSec * 1000 + 2000 : 30000);
          await this._countdown(waitMs, onCountdown);
          attempt++;
          continue;
        }

        throw err;
      }
    }
  }
}

module.exports = { RateLimiter, sleep };
