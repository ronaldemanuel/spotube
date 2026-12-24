import { describe, expect, it } from 'vitest';
import { GET } from './health.js';

describe('GET /api/health', () => {
  it('responde ok', async () => {
    const res = GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
