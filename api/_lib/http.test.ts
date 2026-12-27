import { describe, expect, it } from 'vitest';
import { apiErrorSchema } from '../../shared/api.js';
import { errorResponse } from './http.js';

describe('errorResponse', () => {
  it.each([
    ['bad_request', 400],
    ['invalid_url', 400],
    ['not_found', 404],
    ['upstream_changed', 502],
    ['upstream_blocked', 502],
    ['upstream_unavailable', 502],
    ['internal', 500],
  ] as const)('%s → %s', async (code, status) => {
    const response = errorResponse(code, 'Algo deu errado.');

    expect(response.status).toBe(status);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(apiErrorSchema.parse(await response.json())).toEqual({
      error: { code, message: 'Algo deu errado.' },
    });
  });
});
