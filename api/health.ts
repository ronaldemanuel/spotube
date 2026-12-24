import type { HealthResponse } from '../shared/types.js';

export function GET(): Response {
  const body: HealthResponse = { ok: true };
  return Response.json(body);
}
