import type { RequestHandler } from "express";

export interface CorsOptions {
  allowedOrigin?: string;
}

function resolveAllowedOrigin(
  configured: string | undefined,
  requestOrigin: string | undefined,
): { allowOrigin: string | null; varyOrigin: boolean } {
  const trimmed = configured?.trim();
  if (!trimmed || trimmed === "*") {
    return { allowOrigin: "*", varyOrigin: false };
  }

  const allowedList = trimmed
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (allowedList.includes("*")) {
    return { allowOrigin: "*", varyOrigin: false };
  }

  if (requestOrigin && allowedList.includes(requestOrigin)) {
    return { allowOrigin: requestOrigin, varyOrigin: true };
  }

  return { allowOrigin: null, varyOrigin: true };
}

export function createCorsMiddleware(options: CorsOptions = {}): RequestHandler {
  return (request, response, next) => {
    const requestOrigin = request.get("origin");
    const { allowOrigin, varyOrigin } = resolveAllowedOrigin(
      options.allowedOrigin,
      requestOrigin,
    );

    if (varyOrigin) {
      response.vary("Origin");
    }

    if (allowOrigin) {
      response.set("Access-Control-Allow-Origin", allowOrigin);
      response.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      response.set(
        "Access-Control-Allow-Headers",
        "Content-Type, Accept, X-Request-Id",
      );
      response.set("Access-Control-Expose-Headers", "X-Request-Id");
    }

    if (request.method === "OPTIONS") {
      response.status(204).end();
      return;
    }

    next();
  };
}
