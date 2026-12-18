import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  CodeChallengeMethod,
  OAuth2Client,
  type TokenPayload,
} from "google-auth-library";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import type { QueryResultRow } from "pg";
import { getDatabasePool } from "../Database/database.ts";
import type { User } from "../Types/UserTypes.ts";
import { getOrCreateGoogleUser } from "./UserService.ts";

export const ACCESS_TOKEN_COOKIE = "access_token";
export const REFRESH_TOKEN_COOKIE = "refresh_token";
export const OAUTH_STATE_COOKIE = "google_oauth_state";
export const OAUTH_VERIFIER_COOKIE = "google_oauth_verifier";
export const OAUTH_NONCE_COOKIE = "google_oauth_nonce";

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

const jwtIssuer = "test-app-api";
const jwtAudience = "test-app-api";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RefreshTokenRecord extends QueryResultRow {
  userId: number;
  userName: string | null;
  email: string | null;
  familyId: string;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
}

export interface AuthSession {
  user: User;
  token: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
}

export interface OAuthTransaction {
  codeVerifier: string;
  nonce: string;
}

export class AuthConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigurationError";
  }
}

export class GoogleAuthenticationError extends Error {
  constructor() {
    super("Google authentication could not be completed");
    this.name = "GoogleAuthenticationError";
  }
}

function getOAuthClient(): { client: OAuth2Client; clientId: string } {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const callbackUrl = process.env.GOOGLE_CALLBACK_URL;

  if (!clientId || !clientSecret || !callbackUrl) {
    throw new AuthConfigurationError(
      "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_CALLBACK_URL must be configured",
    );
  }

  let callback: URL;
  try {
    callback = new URL(callbackUrl);
  } catch {
    throw new AuthConfigurationError("GOOGLE_CALLBACK_URL must be a valid URL");
  }

  const isLocalHttp =
    callback.protocol === "http:" &&
    (callback.hostname === "localhost" || callback.hostname === "127.0.0.1");
  if (callback.protocol !== "https:" && !isLocalHttp) {
    throw new AuthConfigurationError(
      "GOOGLE_CALLBACK_URL must use HTTPS except for localhost development",
    );
  }

  return {
    client: new OAuth2Client(clientId, clientSecret, callbackUrl),
    clientId,
  };
}

function getJwtKey(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new AuthConfigurationError("JWT_SECRET must be at least 32 bytes");
  }

  return new TextEncoder().encode(secret);
}

export function createGoogleAuthorizationRequest(): {
  url: string;
  state: string;
  nonce: string;
  codeVerifier: string;
} {
  getJwtKey();
  const { client } = getOAuthClient();
  const state = randomBytes(32).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  const url = client.generateAuthUrl({
    access_type: "online",
    scope: ["openid", "email", "profile"],
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: CodeChallengeMethod.S256,
    prompt: "select_account",
  });

  return { url, state, nonce, codeVerifier };
}

export async function storeOAuthTransaction(
  state: string,
  codeVerifier: string,
  nonce: string,
): Promise<void> {
  const pool = getDatabasePool();
  await pool.query(`
    DELETE FROM "OAuthTransaction"
    WHERE "ExpiresAt" <= NOW()
  `);
  await pool.query(
    `
      INSERT INTO "OAuthTransaction" ("StateHash", "CodeVerifier", "Nonce", "ExpiresAt")
      VALUES ($1, $2, $3, $4)
    `,
    [
      hashToken(state),
      codeVerifier,
      nonce,
      new Date(Date.now() + 10 * 60 * 1000),
    ],
  );
}

export async function consumeOAuthTransaction(
  state: string,
): Promise<OAuthTransaction | null> {
  const result = await getDatabasePool().query<
    QueryResultRow & OAuthTransaction
  >(
    `
      DELETE FROM "OAuthTransaction"
      WHERE "StateHash" = $1 AND "ExpiresAt" > NOW()
      RETURNING "CodeVerifier" AS "codeVerifier", "Nonce" AS "nonce"
    `,
    [hashToken(state)],
  );

  return result.rows[0] ?? null;
}

export async function completeGoogleLogin(
  code: string,
  codeVerifier: string,
  expectedNonce: string,
): Promise<AuthSession> {
  const signingKey = getJwtKey();
  const { client, clientId } = getOAuthClient();

  let payload: TokenPayload | undefined;
  try {
    const { tokens } = await client.getToken({ code, codeVerifier });
    if (!tokens.id_token) {
      throw new GoogleAuthenticationError();
    }

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: clientId,
    });
    payload = ticket.getPayload();
  } catch (error) {
    if (error instanceof GoogleAuthenticationError) {
      throw error;
    }

    throw new GoogleAuthenticationError();
  }

  if (
    !payload?.sub ||
    !payload.email ||
    payload.email_verified !== true ||
    payload.nonce !== expectedNonce
  ) {
    throw new GoogleAuthenticationError();
  }

  const userName = (payload.name?.trim() || payload.email.split("@")[0] || "")
    .slice(0, 50);
  if (!userName) {
    throw new GoogleAuthenticationError();
  }

  const user = await getOrCreateGoogleUser(
    payload.sub,
    payload.email,
    userName,
  );
  const familyId = randomUUID();
  const refreshExpiresAt = new Date(
    Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000,
  );
  const refreshToken = createRefreshToken();
  const token = await createAccessToken(
    user,
    payload.email,
    signingKey,
    familyId,
  );

  await storeRefreshToken(
    refreshToken,
    user.userId,
    familyId,
    refreshExpiresAt,
  );

  return {
    user,
    token,
    refreshToken,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    refreshExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
  };
}

async function createAccessToken(
  user: User,
  email: string,
  signingKey: Uint8Array,
  familyId: string,
): Promise<string> {
  const jti = randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL_SECONDS;

  return new SignJWT({ email, sid: familyId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(jwtIssuer)
    .setAudience(jwtAudience)
    .setSubject(String(user.userId))
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(signingKey);
}

function createRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function storeRefreshToken(
  token: string,
  userId: number,
  familyId: string,
  expiresAt: Date,
): Promise<void> {
  const pool = getDatabasePool();
  await pool.query(`
    DELETE FROM "RefreshToken"
    WHERE "ExpiresAt" < NOW() - INTERVAL '16 minutes'
  `);
  await pool.query(
    `
      INSERT INTO "RefreshToken" ("TokenHash", "FamilyId", "UserId", "ExpiresAt")
      VALUES ($1, $2, $3, $4)
    `,
    [hashToken(token), familyId, userId, expiresAt],
  );
}

async function verifyAccessToken(token: string): Promise<JWTPayload | null> {
  const signingKey = getJwtKey();
  try {
    const { payload } = await jwtVerify(token, signingKey, {
      algorithms: ["HS256"],
      issuer: jwtIssuer,
      audience: jwtAudience,
    });
    return payload;
  } catch {
    return null;
  }
}

function isValidAccessPayload(
  payload: JWTPayload | null,
): payload is JWTPayload & {
  sub: string;
  jti: string;
  exp: number;
  sid: string;
} {
  return (
    typeof payload?.sub === "string" &&
    /^[1-9]\d*$/.test(payload.sub) &&
    typeof payload.jti === "string" &&
    uuidPattern.test(payload.jti) &&
    typeof payload.exp === "number" &&
    typeof payload.sid === "string" &&
    uuidPattern.test(payload.sid)
  );
}

async function isAccessSessionRevoked(
  jti: string,
  familyId: string,
): Promise<boolean> {
  const result = await getDatabasePool().query(
    `
      SELECT 1
      WHERE EXISTS (
        SELECT 1
        FROM "RevokedJwt"
        WHERE "Jti" = $1 AND "ExpiresAt" > NOW()
      )
      OR NOT EXISTS (
        SELECT 1
        FROM "RefreshToken"
        WHERE "FamilyId" = $2
          AND "ExpiresAt" > NOW()
          AND "UsedAt" IS NULL
          AND "RevokedAt" IS NULL
      )
      LIMIT 1
    `,
    [jti, familyId],
  );

  return result.rows.length > 0;
}

export async function isAccessTokenActive(token: string): Promise<boolean> {
  const payload = await verifyAccessToken(token);
  if (!isValidAccessPayload(payload)) {
    return false;
  }

  return !(await isAccessSessionRevoked(payload.jti, payload.sid));
}

/**
 * Verify the token's signature and check it is not revoked, returning the
 * decoded payload. Returns null when the token is invalid or revoked.
 */
export async function getActiveAccessTokenPayload(
  token: string,
): Promise<JWTPayload | null> {
  const payload = await verifyAccessToken(token);
  if (!isValidAccessPayload(payload)) {
    return null;
  }

  return (await isAccessSessionRevoked(payload.jti, payload.sid))
    ? null
    : payload;
}

export async function rotateRefreshToken(
  refreshToken: string,
): Promise<AuthSession | null> {
  const signingKey = getJwtKey();
  const client = await getDatabasePool().connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    const result = await client.query<RefreshTokenRecord>(
      `
        SELECT
          rt."UserId" AS "userId",
          u."UserName" AS "userName",
          u."Email" AS "email",
          rt."FamilyId" AS "familyId",
          rt."ExpiresAt" AS "expiresAt",
          rt."UsedAt" AS "usedAt",
          rt."RevokedAt" AS "revokedAt"
        FROM "RefreshToken" AS rt
        INNER JOIN "User" AS u ON u."UserId" = rt."UserId"
        WHERE rt."TokenHash" = $1
        FOR UPDATE OF rt
      `,
      [hashToken(refreshToken)],
    );
    const currentToken = result.rows[0];

    if (!currentToken) {
      await client.query("COMMIT");
      transactionStarted = false;
      return null;
    }

    const isExpired = currentToken.expiresAt.getTime() <= Date.now();
    if (currentToken.usedAt || isExpired) {
      await client.query(
        `
          UPDATE "RefreshToken"
          SET "RevokedAt" = COALESCE("RevokedAt", NOW())
          WHERE "FamilyId" = $1
        `,
        [currentToken.familyId],
      );
      await client.query("COMMIT");
      transactionStarted = false;
      return null;
    }

    if (currentToken.revokedAt) {
      await client.query("COMMIT");
      transactionStarted = false;
      return null;
    }
    if (!currentToken.email) {
      throw new Error("Refresh token user is missing an email address");
    }

    const refreshExpiresIn = Math.floor(
      (currentToken.expiresAt.getTime() - Date.now()) / 1000,
    );
    if (refreshExpiresIn <= 0) {
      await client.query(
        `
          UPDATE "RefreshToken"
          SET "RevokedAt" = COALESCE("RevokedAt", NOW())
          WHERE "FamilyId" = $1
        `,
        [currentToken.familyId],
      );
      await client.query("COMMIT");
      transactionStarted = false;
      return null;
    }

    const user: User = {
      userId: currentToken.userId,
      userName: currentToken.userName,
    };
    const nextRefreshToken = createRefreshToken();
    const nextAccessToken = await createAccessToken(
      user,
      currentToken.email,
      signingKey,
      currentToken.familyId,
    );
    const consumed = await client.query(
      `
        UPDATE "RefreshToken"
        SET "UsedAt" = NOW()
        WHERE "TokenHash" = $1
          AND "UsedAt" IS NULL
          AND "RevokedAt" IS NULL
      `,
      [hashToken(refreshToken)],
    );
    if (consumed.rowCount !== 1) {
      throw new Error("Refresh token was not consumed exactly once");
    }

    await client.query(
      `
        INSERT INTO "RefreshToken" ("TokenHash", "FamilyId", "UserId", "ExpiresAt")
        VALUES ($1, $2, $3, $4)
      `,
      [
        hashToken(nextRefreshToken),
        currentToken.familyId,
        currentToken.userId,
        currentToken.expiresAt,
      ],
    );
    await client.query("COMMIT");
    transactionStarted = false;

    return {
      user,
      token: nextAccessToken,
      refreshToken: nextRefreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      refreshExpiresIn,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          "Refresh token rotation and rollback both failed",
        );
      }
    }

    throw error;
  } finally {
    client.release();
  }
}

export async function revokeAccessToken(token: string): Promise<void> {
  const payload = await verifyAccessToken(token);
  if (
    typeof payload?.jti !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      payload.jti,
    ) ||
    typeof payload.exp !== "number"
  ) {
    return;
  }

  await getDatabasePool().query(
    `
      WITH expired AS (
        DELETE FROM "RevokedJwt"
        WHERE "ExpiresAt" <= NOW()
        RETURNING "Jti"
      )
      INSERT INTO "RevokedJwt" ("Jti", "ExpiresAt")
      VALUES ($1, to_timestamp($2))
      ON CONFLICT ("Jti") DO NOTHING
    `,
    [payload.jti, payload.exp],
  );
}

export async function revokeRefreshToken(token: string): Promise<void> {
  await getDatabasePool().query(
    `
      UPDATE "RefreshToken"
      SET "RevokedAt" = COALESCE("RevokedAt", NOW())
      WHERE "FamilyId" = (
        SELECT "FamilyId"
        FROM "RefreshToken"
        WHERE "TokenHash" = $1
      )
    `,
    [hashToken(token)],
  );
}
