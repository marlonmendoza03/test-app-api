import { timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { isAllowedCorsOrigin } from "../Config/cors.ts";
import { GoogleAccountLinkError, getUserInformation } from "../Services/UserService.ts";
import {
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_TTL_SECONDS,
  AuthConfigurationError,
  GoogleAuthenticationError,
  OAUTH_NONCE_COOKIE,
  OAUTH_STATE_COOKIE,
  OAUTH_VERIFIER_COOKIE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_TTL_SECONDS,
  completeGoogleLogin,
  createGoogleAuthorizationRequest,
  getActiveAccessTokenPayload,
  isAccessTokenActive,
  revokeAccessToken,
  revokeRefreshToken,
  rotateRefreshToken,
} from "../Services/AuthService.ts";

type GoogleCallbackRequest = FastifyRequest<{
  Querystring: {
    code?: string;
    state?: string;
    error?: string;
  };
}>;

const oauthCookieOptions = {
  path: "/",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: 10 * 60,
};

const legacyOauthCookieOptions = {
  ...oauthCookieOptions,
  path: "/auth/google/callback",
};

const accessCookieOptions = {
  path: "/",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite:
    process.env.NODE_ENV === "production" ? ("none" as const) : ("lax" as const),
  maxAge: ACCESS_TOKEN_TTL_SECONDS,
};

const refreshCookieOptions = {
  path: "/",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite:
    process.env.NODE_ENV === "production" ? ("none" as const) : ("lax" as const),
  maxAge: REFRESH_TOKEN_TTL_SECONDS,
};

function statesMatch(expected: string, actual: string): boolean {
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);
  return (
    expectedBuffer.length === actualBuffer.length &&
    timingSafeEqual(expectedBuffer, actualBuffer)
  );
}

function clearOAuthCookies(
  reply: FastifyReply,
  options: typeof oauthCookieOptions,
): void {
  reply.clearCookie(OAUTH_STATE_COOKIE, options);
  reply.clearCookie(OAUTH_VERIFIER_COOKIE, options);
  reply.clearCookie(OAUTH_NONCE_COOKIE, options);
}

function clearAllOAuthCookies(reply: FastifyReply): void {
  clearOAuthCookies(reply, oauthCookieOptions);
  clearOAuthCookies(reply, legacyOauthCookieOptions);
}

function clearSessionCookies(reply: FastifyReply): void {
  reply.clearCookie(ACCESS_TOKEN_COOKIE, accessCookieOptions);
  reply.clearCookie(REFRESH_TOKEN_COOKIE, refreshCookieOptions);
}

export async function googleLoginController(
  _request: FastifyRequest,
  reply: FastifyReply,
) {
  try {
    const authorization = createGoogleAuthorizationRequest();

    clearOAuthCookies(reply, legacyOauthCookieOptions);
    reply.setCookie(OAUTH_STATE_COOKIE, authorization.state, oauthCookieOptions);
    reply.setCookie(
      OAUTH_VERIFIER_COOKIE,
      authorization.codeVerifier,
      oauthCookieOptions,
    );
    reply.setCookie(OAUTH_NONCE_COOKIE, authorization.nonce, oauthCookieOptions);

    return reply.redirect(authorization.url);
  } catch (error) {
    if (error instanceof AuthConfigurationError) {
      return reply.code(503).send({ message: error.message });
    }

    throw error;
  }
}

export async function googleCallbackController(
  request: GoogleCallbackRequest,
  reply: FastifyReply,
) {
  const stateCookie = request.cookies[OAUTH_STATE_COOKIE];
  const codeVerifier = request.cookies[OAUTH_VERIFIER_COOKIE];
  const nonce = request.cookies[OAUTH_NONCE_COOKIE];
  const { code, state, error: providerError } = request.query;
  clearAllOAuthCookies(reply);

  if (!stateCookie || !state || !statesMatch(stateCookie, state)) {
    return reply.code(400).send({ message: "Invalid OAuth state" });
  }
  if (providerError) {
    return reply.code(401).send({ message: "Google sign-in was not completed" });
  }
  if (!code || !codeVerifier || !nonce) {
    return reply.code(400).send({ message: "Google callback is missing required values" });
  }

  try {
    const session = await completeGoogleLogin(code, codeVerifier, nonce);
    reply.setCookie(ACCESS_TOKEN_COOKIE, session.token, accessCookieOptions);
    reply.setCookie(
      REFRESH_TOKEN_COOKIE,
      session.refreshToken,
      refreshCookieOptions,
    );

    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
    return reply.redirect(`${frontendUrl}/forms`);
  } catch (error) {
    if (error instanceof GoogleAuthenticationError) {
      return reply.code(401).send({ message: error.message });
    }
    if (error instanceof GoogleAccountLinkError) {
      return reply.code(409).send({ message: error.message });
    }
    if (error instanceof AuthConfigurationError) {
      return reply.code(503).send({ message: error.message });
    }

    throw error;
  }
}

export async function refreshSessionController(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const refreshToken = request.cookies[REFRESH_TOKEN_COOKIE];
  if (!refreshToken) {
    clearSessionCookies(reply);
    return reply.code(401).send({ message: "Refresh token required" });
  }

  const session = await rotateRefreshToken(refreshToken);
  if (!session) {
    clearSessionCookies(reply);
    return reply.code(401).send({ message: "Refresh token is invalid or expired" });
  }

  reply.setCookie(ACCESS_TOKEN_COOKIE, session.token, {
    ...accessCookieOptions,
    maxAge: session.expiresIn,
  });
  reply.setCookie(REFRESH_TOKEN_COOKIE, session.refreshToken, {
    ...refreshCookieOptions,
    maxAge: session.refreshExpiresIn,
  });
  return reply.code(204).send();
}

export async function logoutController(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const accessToken = request.cookies[ACCESS_TOKEN_COOKIE];
  const refreshToken = request.cookies[REFRESH_TOKEN_COOKIE];
  if (accessToken) {
    await revokeAccessToken(accessToken);
  }
  if (refreshToken) {
    await revokeRefreshToken(refreshToken);
  }

  clearSessionCookies(reply);
  return reply.code(204).send();
}

export async function requireAuthentication(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<unknown> {
  const origin = request.headers.origin;
  if (origin && !isAllowedCorsOrigin(origin)) {
    return reply.code(403).send({ message: "Origin not allowed" });
  }

  const accessToken = request.cookies[ACCESS_TOKEN_COOKIE];
  if (!accessToken || !(await isAccessTokenActive(accessToken))) {
    reply.clearCookie(ACCESS_TOKEN_COOKIE, accessCookieOptions);
    return reply.code(401).send({ message: "Authentication required" });
  }
}

export async function requireAllowedOrigin(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<unknown> {
  const origin = request.headers.origin;
  if (origin && !isAllowedCorsOrigin(origin)) {
    return reply.code(403).send({ message: "Origin not allowed" });
  }
}

export async function getMeController(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const accessToken = request.cookies.access_token;
  if (!accessToken) {
    return reply.code(401).send({ message: "Authentication required" });
  }

  // Decode the token's user id, then fetch the current user.
  const payload = await getActiveAccessTokenPayload(accessToken);
  if (!payload?.sub) {
    return reply.code(401).send({ message: "Invalid token" });
  }

  const user = await getUserInformation(Number(payload.sub));
  if (!user) {
    return reply.code(401).send({ message: "User not found" });
  }

  return reply.code(200).send(user);
}
