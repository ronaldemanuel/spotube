import type { ApiError, ApiErrorCode } from '../../shared/api.js';

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  bad_request: 400,
  invalid_url: 400,
  not_found: 404,
  upstream_changed: 502,
  upstream_blocked: 502,
  upstream_unavailable: 502,
  internal: 500,
};

export function errorResponse(code: ApiErrorCode, message: string): Response {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, { status: STATUS_BY_CODE[code] });
}
