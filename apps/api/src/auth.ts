import type { MiddlewareHandler } from "hono";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";

export interface AuthUser {
  id: string;
  email: string | null;
  /** The raw access token, passed on to Supabase so row-level security applies. */
  accessToken: string;
}

export interface AuthConfig {
  /** Supabase project URL, e.g. http://127.0.0.1:54321. Used for asymmetric (JWKS) keys. */
  supabaseUrl?: string;
  /** Legacy shared secret (HS256). Used when set. */
  jwtSecret?: string;
}

type Verifier = (token: string) => Promise<JWTPayload>;

export function makeVerifier(config: AuthConfig): Verifier {
  if (config.jwtSecret) {
    const key = new TextEncoder().encode(config.jwtSecret);
    return async (token) => (await jwtVerify(token, key, { audience: "authenticated" })).payload;
  }
  if (config.supabaseUrl) {
    const base = config.supabaseUrl.replace(/\/$/, "");
    const jwks = createRemoteJWKSet(new URL(`${base}/auth/v1/.well-known/jwks.json`));
    return async (token) =>
      (await jwtVerify(token, jwks, { audience: "authenticated", issuer: `${base}/auth/v1` })).payload;
  }
  throw new Error("Set SUPABASE_JWT_SECRET or SUPABASE_URL so the API can check logins");
}

/** Rejects requests without a valid Supabase access token; sets `c.get("user")`. */
export function requireAuth(verify: Verifier): MiddlewareHandler<{ Variables: { user: AuthUser } }> {
  return async (c, next) => {
    const header = c.req.header("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match?.[1]) return c.json({ error: "unauthorized", message: "Sign in required" }, 401);
    try {
      const payload = await verify(match[1]);
      if (typeof payload.sub !== "string") throw new Error("Token has no subject");
      c.set("user", {
        id: payload.sub,
        email: typeof payload.email === "string" ? payload.email : null,
        accessToken: match[1],
      });
    } catch {
      return c.json({ error: "unauthorized", message: "Invalid or expired session" }, 401);
    }
    await next();
  };
}
