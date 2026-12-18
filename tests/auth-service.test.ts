import {
  createHash,
  randomUUID,
} from "node:crypto";
import {
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { jwtVerify, SignJWT } from "jose";

interface GooglePayload {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  nonce?: string;
  name?: string;
}

const mockGenerateAuthUrl = jest.fn<(...args: unknown[]) => string>();
const mockGetToken = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockVerifyIdToken = jest.fn<
  (...args: unknown[]) => Promise<{ getPayload: () => GooglePayload | undefined }>
>();
type MockQueryResult = {
  rows: Array<Record<string, unknown>>;
  rowCount?: number | null;
};
const mockDbQuery = jest.fn<
  (sql: string, parameters?: unknown[]) => Promise<MockQueryResult>
>();
const mockTransactionQuery = jest.fn<
  (sql: string, parameters?: unknown[]) => Promise<MockQueryResult>
>();
const mockClient = {
  query: mockTransactionQuery,
  release: jest.fn(),
};
const mockGetDatabasePool = jest.fn<
  () => {
    query: typeof mockDbQuery;
    connect: () => Promise<typeof mockClient>;
  }
>();
const mockGetOrCreateGoogleUser = jest.fn<
  (subject: string, email: string, userName: string) => Promise<{
    userId: number;
    userName: string;
  }>
>();

class MockOAuth2Client {
  constructor(..._args: unknown[]) {}

  generateAuthUrl(options: unknown): string {
    return mockGenerateAuthUrl(options);
  }

  getToken(options: unknown): Promise<unknown> {
    return mockGetToken(options);
  }

  verifyIdToken(options: unknown): Promise<{
    getPayload: () => GooglePayload | undefined;
  }> {
    return mockVerifyIdToken(options);
  }
}

jest.unstable_mockModule("google-auth-library", () => ({
  CodeChallengeMethod: { S256: "S256" },
  OAuth2Client: MockOAuth2Client,
}));

jest.unstable_mockModule("../Database/database.ts", () => ({
  getDatabasePool: mockGetDatabasePool,
}));

jest.unstable_mockModule("../Services/UserService.ts", () => ({
  getOrCreateGoogleUser: mockGetOrCreateGoogleUser,
}));

const authService = await import("../Services/AuthService.ts");

const jwtSecret = "auth-service-test-secret-with-at-least-32-bytes";
const expectedUser = { userId: 17, userName: "Test User" };

function signTestToken(options: {
  sub?: string;
  jti?: string;
  sid?: string;
  expiresAt?: number;
} = {}): Promise<string> {
  return new SignJWT({
    email: "test@example.com",
    sid: options.sid ?? randomUUID(),
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("test-app-api")
    .setAudience("test-app-api")
    .setSubject(options.sub ?? String(expectedUser.userId))
    .setJti(options.jti ?? randomUUID())
    .setIssuedAt()
    .setExpirationTime(
      options.expiresAt ?? Math.floor(Date.now() / 1000) + 600,
    )
    .sign(new TextEncoder().encode(jwtSecret));
}

beforeEach(() => {
  process.env.JWT_SECRET = jwtSecret;
  process.env.GOOGLE_CLIENT_ID = "test-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
  process.env.GOOGLE_CALLBACK_URL =
    "http://localhost:5000/auth/google/callback";

  jest.clearAllMocks();
  mockGenerateAuthUrl.mockReturnValue(
    "https://accounts.google.com/o/oauth2/v2/auth",
  );
  mockGetToken.mockResolvedValue({
    tokens: { id_token: "mock-id-token" },
  });
  mockVerifyIdToken.mockResolvedValue({
    getPayload: () => ({
      sub: "google-subject",
      email: "test@example.com",
      email_verified: true,
      nonce: "expected-nonce",
      name: "Test User",
    }),
  });
  mockGetOrCreateGoogleUser.mockResolvedValue(expectedUser);
  mockDbQuery.mockResolvedValue({ rows: [] });
  mockTransactionQuery.mockImplementation(async (sql) => {
    if (sql.includes('FROM "RefreshToken" AS rt')) {
      return {
        rows: [
          {
            userId: expectedUser.userId,
            userName: expectedUser.userName,
            email: "test@example.com",
            familyId: randomUUID(),
            expiresAt: new Date(Date.now() + 60_000),
            usedAt: null,
            revokedAt: null,
          },
        ],
      };
    }
    if (sql.includes('SET "UsedAt" = NOW()')) {
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: null };
  });
  mockGetDatabasePool.mockReturnValue({
    query: mockDbQuery,
    connect: async () => mockClient,
  });
});

describe("AuthService OAuth", () => {
  it("creates a state, nonce, and S256 PKCE authorization request", () => {
    const authorization = authService.createGoogleAuthorizationRequest();
    const options = mockGenerateAuthUrl.mock.calls[0]?.[0] as {
      state: string;
      nonce: string;
      code_challenge: string;
      code_challenge_method: string;
      scope: string[];
    };

    expect(authorization.state).toHaveLength(43);
    expect(authorization.nonce).toHaveLength(43);
    expect(authorization.codeVerifier).toHaveLength(43);
    expect(options.state).toBe(authorization.state);
    expect(options.nonce).toBe(authorization.nonce);
    expect(options.code_challenge_method).toBe("S256");
    expect(options.code_challenge).toBe(
      createHash("sha256")
        .update(authorization.codeVerifier)
        .digest("base64url"),
    );
    expect(options.scope).toEqual(["openid", "email", "profile"]);
  });

  it("validates OAuth configuration and requires a strong JWT secret", () => {
    process.env.GOOGLE_CLIENT_ID = "";
    expect(() => authService.createGoogleAuthorizationRequest()).toThrow(
      authService.AuthConfigurationError,
    );

    process.env.GOOGLE_CLIENT_ID = "test-client-id";
    process.env.JWT_SECRET = "short";
    expect(() => authService.createGoogleAuthorizationRequest()).toThrow(
      authService.AuthConfigurationError,
    );
  });

  it("exchanges a verified Google identity for a JWT and refresh token", async () => {
    const user = await authService.completeGoogleLogin(
      "authorization-code",
      "pkce-verifier",
      "expected-nonce",
    );
    const verifiedToken = await jwtVerify(
      user.token,
      new TextEncoder().encode(jwtSecret),
      { issuer: "test-app-api", audience: "test-app-api" },
    );

    expect(user.user).toEqual(expectedUser);
    expect(user.expiresIn).toBe(authService.ACCESS_TOKEN_TTL_SECONDS);
    expect(user.refreshToken).toHaveLength(43);
    expect(user.refreshExpiresIn).toBe(
      authService.REFRESH_TOKEN_TTL_SECONDS,
    );
    expect(verifiedToken.payload.sub).toBe(String(expectedUser.userId));
    expect(verifiedToken.payload.email).toBe("test@example.com");
    expect(verifiedToken.payload.sid).toEqual(expect.any(String));
    expect(mockGetToken).toHaveBeenCalledWith({
      code: "authorization-code",
      codeVerifier: "pkce-verifier",
    });
    expect(mockGetOrCreateGoogleUser).toHaveBeenCalledWith(
      "google-subject",
      "test@example.com",
      "Test User",
    );
    expect(mockDbQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "RefreshToken"'),
      [
        expect.stringMatching(/^[a-f0-9]{64}$/),
        expect.any(String),
        expectedUser.userId,
        expect.any(Date),
      ],
    );
  });

  it("limits the Google display name to the UserName column length", async () => {
    const longName = "x".repeat(75);
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({
        sub: "google-subject",
        email: "test@example.com",
        email_verified: true,
        nonce: "expected-nonce",
        name: longName,
      }),
    });

    await authService.completeGoogleLogin(
      "authorization-code",
      "pkce-verifier",
      "expected-nonce",
    );
    expect(mockGetOrCreateGoogleUser).toHaveBeenCalledWith(
      "google-subject",
      "test@example.com",
      "x".repeat(50),
    );
  });

  it("rejects unverified email, a mismatched nonce, and failed token exchange", async () => {
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({
        sub: "google-subject",
        email: "test@example.com",
        email_verified: false,
        nonce: "expected-nonce",
      }),
    });
    await expect(
      authService.completeGoogleLogin("code", "verifier", "expected-nonce"),
    ).rejects.toBeInstanceOf(authService.GoogleAuthenticationError);

    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({
        sub: "google-subject",
        email: "test@example.com",
        email_verified: true,
        nonce: "wrong-nonce",
      }),
    });
    await expect(
      authService.completeGoogleLogin("code", "verifier", "expected-nonce"),
    ).rejects.toBeInstanceOf(authService.GoogleAuthenticationError);

    mockGetToken.mockRejectedValueOnce(new Error("invalid code"));
    await expect(
      authService.completeGoogleLogin("code", "verifier", "expected-nonce"),
    ).rejects.toBeInstanceOf(authService.GoogleAuthenticationError);
  });
});

describe("AuthService OAuth transactions", () => {
  it("stores the OAuth state as a hash with a short expiration", async () => {
    await authService.storeOAuthTransaction(
      "oauth-state",
      "pkce-verifier",
      "oauth-nonce",
    );

    expect(mockDbQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('DELETE FROM "OAuthTransaction"'),
    );
    expect(mockDbQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('INSERT INTO "OAuthTransaction"'),
      [
        createHash("sha256").update("oauth-state").digest("hex"),
        "pkce-verifier",
        "oauth-nonce",
        expect.any(Date),
      ],
    );
  });

  it("consumes the OAuth transaction by deleting its hashed state", async () => {
    mockDbQuery.mockResolvedValueOnce({
      rows: [{ codeVerifier: "stored-verifier", nonce: "stored-nonce" }],
    });

    await expect(
      authService.consumeOAuthTransaction("oauth-state"),
    ).resolves.toEqual({
      codeVerifier: "stored-verifier",
      nonce: "stored-nonce",
    });
    expect(mockDbQuery).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM "OAuthTransaction"'),
      [createHash("sha256").update("oauth-state").digest("hex")],
    );
  });
});

describe("AuthService JWT", () => {
  it("accepts active JWTs and checks the revocation table", async () => {
    const token = await signTestToken();
    await expect(authService.isAccessTokenActive(token)).resolves.toBe(true);
    expect(mockDbQuery).toHaveBeenCalledWith(
      expect.stringContaining('FROM "RevokedJwt"'),
      [expect.any(String), expect.any(String)],
    );

    mockDbQuery.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });
    await expect(authService.isAccessTokenActive(token)).resolves.toBe(false);
  });

  it("returns claims only for active JWTs", async () => {
    const token = await signTestToken();
    const payload = await authService.getActiveAccessTokenPayload(token);

    expect(payload?.sub).toBe(String(expectedUser.userId));

    mockDbQuery.mockResolvedValueOnce({ rows: [{}] });
    await expect(
      authService.getActiveAccessTokenPayload(token),
    ).resolves.toBeNull();
  });

  it("rejects expired, malformed, and structurally invalid JWTs without querying the database", async () => {
    const expiredToken = await signTestToken({
      expiresAt: Math.floor(Date.now() / 1000) - 30,
    });
    await expect(authService.isAccessTokenActive(expiredToken)).resolves.toBe(
      false,
    );
    await expect(authService.isAccessTokenActive("not-a-jwt")).resolves.toBe(
      false,
    );

    const missingSubject = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("test-app-api")
      .setAudience("test-app-api")
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(jwtSecret));
    await expect(authService.isAccessTokenActive(missingSubject)).resolves.toBe(
      false,
    );
    expect(mockDbQuery).not.toHaveBeenCalled();
  });

  it("revokes valid JWTs and ignores invalid tokens", async () => {
    const jti = randomUUID();
    const token = await signTestToken({ jti });
    await expect(authService.revokeAccessToken(token)).resolves.toBeUndefined();
    expect(mockDbQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "RevokedJwt"'),
      [jti, expect.any(Number)],
    );

    mockDbQuery.mockClear();
    await expect(
      authService.revokeAccessToken("invalid-token"),
    ).resolves.toBeUndefined();
    expect(mockDbQuery).not.toHaveBeenCalled();
  });
});

describe("AuthService refresh tokens", () => {
  it("rotates a valid refresh token while preserving its family and expiry", async () => {
    const familyId = randomUUID();
    const expiresAt = new Date(Date.now() + 60_000);
    mockTransactionQuery.mockImplementation(async (sql) => {
      if (sql.includes('FROM "RefreshToken" AS rt')) {
        return {
          rows: [
            {
              userId: expectedUser.userId,
              userName: expectedUser.userName,
              email: "test@example.com",
              familyId,
              expiresAt,
              usedAt: null,
              revokedAt: null,
            },
          ],
        };
      }
      if (sql.includes('SET "UsedAt" = NOW()')) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const result = await authService.rotateRefreshToken("old-refresh-token");

    expect(result).not.toBeNull();
    expect(result?.user).toEqual(expectedUser);
    expect(result?.refreshToken).not.toBe("old-refresh-token");
    expect(result?.refreshExpiresIn).toBeGreaterThan(0);
    expect(mockTransactionQuery).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "RefreshToken"'),
      [createHash("sha256").update("old-refresh-token").digest("hex")],
    );
    expect(mockTransactionQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "RefreshToken"'),
      [
        expect.stringMatching(/^[a-f0-9]{64}$/),
        familyId,
        expectedUser.userId,
        expiresAt,
      ],
    );
    expect(mockClient.release).toHaveBeenCalled();
  });

  it("revokes a token family when an already-used refresh token is replayed", async () => {
    const familyId = randomUUID();
    mockTransactionQuery.mockImplementation(async (sql) => {
      if (sql.includes('FROM "RefreshToken" AS rt')) {
        return {
          rows: [
            {
              userId: expectedUser.userId,
              userName: expectedUser.userName,
              email: "test@example.com",
              familyId,
              expiresAt: new Date(Date.now() + 60_000),
              usedAt: new Date(),
              revokedAt: null,
            },
          ],
        };
      }
      return { rows: [], rowCount: null };
    });

    await expect(
      authService.rotateRefreshToken("replayed-refresh-token"),
    ).resolves.toBeNull();
    expect(mockTransactionQuery).toHaveBeenCalledWith(
      expect.stringContaining('SET "RevokedAt" = COALESCE'),
      [familyId],
    );
    expect(mockTransactionQuery).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "RefreshToken"'),
      expect.anything(),
    );
  });

  it("revokes a token family when its refresh token has expired", async () => {
    const familyId = randomUUID();
    mockTransactionQuery.mockImplementation(async (sql) => {
      if (sql.includes('FROM "RefreshToken" AS rt')) {
        return {
          rows: [
            {
              userId: expectedUser.userId,
              userName: expectedUser.userName,
              email: "test@example.com",
              familyId,
              expiresAt: new Date(Date.now() - 1_000),
              usedAt: null,
              revokedAt: null,
            },
          ],
        };
      }
      return { rows: [], rowCount: null };
    });

    await expect(
      authService.rotateRefreshToken("expired-refresh-token"),
    ).resolves.toBeNull();
    expect(mockTransactionQuery).toHaveBeenCalledWith(
      expect.stringContaining('SET "RevokedAt" = COALESCE'),
      [familyId],
    );
    expect(mockTransactionQuery).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "RefreshToken"'),
      expect.anything(),
    );
  });

  it("returns null for an unknown refresh token and releases its transaction client", async () => {
    mockTransactionQuery.mockResolvedValue({ rows: [], rowCount: null });

    await expect(
      authService.rotateRefreshToken("unknown-refresh-token"),
    ).resolves.toBeNull();
    expect(mockTransactionQuery).toHaveBeenCalledWith("COMMIT");
    expect(mockClient.release).toHaveBeenCalled();
  });

  it("revokes the refresh-token family using only the token hash", async () => {
    await authService.revokeRefreshToken("logout-refresh-token");

    expect(mockDbQuery).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "RefreshToken"'),
      [
        createHash("sha256")
          .update("logout-refresh-token")
          .digest("hex"),
      ],
    );
  });
});
