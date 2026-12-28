export const HTTP_OK = 200;
export const HTTP_ACCEPTED = 202;
export const HTTP_PAYLOAD_TOO_LARGE = 413;
export const HTTP_TOO_MANY_REQUESTS = 429;
export const HTTP_INTERNAL_SERVER_ERROR = 500;
export const HTTP_SERVICE_UNAVAILABLE = 503;

export const HTTP_STATUS = {
  ok: HTTP_OK,
  accepted: HTTP_ACCEPTED,
  noContent: 204,
  badRequest: 400,
  unauthorized: 401,
  forbidden: 403,
  notFound: 404,
  payloadTooLarge: HTTP_PAYLOAD_TOO_LARGE,
  unsupportedMediaType: 415,
  tooManyRequests: HTTP_TOO_MANY_REQUESTS,
  internalServerError: HTTP_INTERNAL_SERVER_ERROR,
  badGateway: 502,
  serviceUnavailable: HTTP_SERVICE_UNAVAILABLE,
} as const;
