import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";

process.env.CORS_ORIGINS = "http://localhost:5173";
process.env.NODE_ENV = "test";
process.env.FRONTEND_URL = "http://localhost:5173";

type TestForm = { formId: number; formName: string; status: string };
type TestUser = { userId: number; userName: string };

const mockGetForms = jest.fn<() => Promise<TestForm[]>>();
const mockGetPaginatedForms = jest.fn<
  (
    page: number,
    pageSize: number,
    search?: string,
  ) => Promise<{
    items: TestForm[];
    total: number;
    page: number;
    pageSize: number;
  }>
>();
const mockGetFormById = jest.fn<(formId: number) => Promise<TestForm | null>>();
const mockCreateForm =
  jest.fn<(name: string, status?: string) => Promise<TestForm>>();
const mockUpdateForm =
  jest.fn<(id: number, name: string, status: string) => Promise<TestForm | null>>();
const mockDeleteForm = jest.fn<(id: number) => Promise<boolean>>();
const mockGetUserInformation =
  jest.fn<(id: number) => Promise<TestUser | null>>();
const mockIsAccessTokenActive = jest.fn<(token: string) => Promise<boolean>>();
const mockGetActiveAccessTokenPayload =
  jest.fn<(token: string) => Promise<{ sub?: string } | null>>();
const mockCreateGoogleAuthorizationRequest = jest.fn<
  () => {
    url: string;
    state: string;
    nonce: string;
    codeVerifier: string;
  }
>();
const mockCompleteGoogleLogin = jest.fn<
  (
    code: string,
    verifier: string,
    nonce: string,
  ) => Promise<{
    user: TestUser;
    token: string;
    refreshToken: string;
    expiresIn: number;
    refreshExpiresIn: number;
  }>
>();
const mockRevokeAccessToken = jest.fn<(token: string) => Promise<void>>();
const mockRevokeRefreshToken = jest.fn<(token: string) => Promise<void>>();
const mockRotateRefreshToken = jest.fn<
  (token: string) => Promise<{
    user: TestUser;
    token: string;
    refreshToken: string;
    expiresIn: number;
    refreshExpiresIn: number;
  } | null>
>();
const mockStoreOAuthTransaction = jest.fn<
  (state: string, codeVerifier: string, nonce: string) => Promise<void>
>();
const mockConsumeOAuthTransaction = jest.fn<
  (state: string) => Promise<{ codeVerifier: string; nonce: string } | null>
>();

class MockDuplicateFormNameError extends Error {}
class MockGoogleAccountLinkError extends Error {}
class MockAuthConfigurationError extends Error {}
class MockGoogleAuthenticationError extends Error {}

jest.unstable_mockModule("../Services/FormService.ts", () => ({
  DuplicateFormNameError: MockDuplicateFormNameError,
  getForms: mockGetForms,
  getPaginatedForms: mockGetPaginatedForms,
  getFormById: mockGetFormById,
  createForm: mockCreateForm,
  updateForm: mockUpdateForm,
  deleteForm: mockDeleteForm,
}));

jest.unstable_mockModule("../Services/UserService.ts", () => ({
  GoogleAccountLinkError: MockGoogleAccountLinkError,
  getUserInformation: mockGetUserInformation,
}));

jest.unstable_mockModule("../Services/AuthService.ts", () => ({
  ACCESS_TOKEN_COOKIE: "access_token",
  ACCESS_TOKEN_TTL_SECONDS: 900,
  REFRESH_TOKEN_COOKIE: "refresh_token",
  REFRESH_TOKEN_TTL_SECONDS: 2_592_000,
  AuthConfigurationError: MockAuthConfigurationError,
  GoogleAuthenticationError: MockGoogleAuthenticationError,
  OAUTH_NONCE_COOKIE: "google_oauth_nonce",
  OAUTH_STATE_COOKIE: "google_oauth_state",
  OAUTH_VERIFIER_COOKIE: "google_oauth_verifier",
  completeGoogleLogin: mockCompleteGoogleLogin,
  createGoogleAuthorizationRequest: mockCreateGoogleAuthorizationRequest,
  getActiveAccessTokenPayload: mockGetActiveAccessTokenPayload,
  isAccessTokenActive: mockIsAccessTokenActive,
  revokeAccessToken: mockRevokeAccessToken,
  revokeRefreshToken: mockRevokeRefreshToken,
  rotateRefreshToken: mockRotateRefreshToken,
  storeOAuthTransaction: mockStoreOAuthTransaction,
  consumeOAuthTransaction: mockConsumeOAuthTransaction,
}));

const [{ default: Fastify }, { default: cookie }, { default: routes }] =
  await Promise.all([
    import("fastify"),
    import("@fastify/cookie"),
    import("../Routes/routes.ts"),
  ]);

let app: import("fastify").FastifyInstance;

const testUser = { userId: 7, userName: "Test User" };
const testForm = { formId: 12, formName: "Test Form", status: "Pending" };
const authorization = {
  url: "https://accounts.google.com/o/oauth2/v2/auth?state=test-state",
  state: "test-state",
  nonce: "test-nonce",
  codeVerifier: "test-verifier",
};

beforeEach(async () => {
  jest.clearAllMocks();
  mockGetForms.mockResolvedValue([testForm]);
  mockGetPaginatedForms.mockResolvedValue({
    items: [testForm],
    total: 1,
    page: 1,
    pageSize: 10,
  });
  mockGetFormById.mockImplementation(async (formId: number) =>
    formId === testForm.formId ? testForm : null,
  );
  mockCreateForm.mockResolvedValue(testForm);
  mockUpdateForm.mockResolvedValue(testForm);
  mockDeleteForm.mockImplementation(async (formId: number) =>
    formId === testForm.formId,
  );
  mockGetUserInformation.mockImplementation(async (userId: number) =>
    userId === testUser.userId ? testUser : null,
  );
  mockIsAccessTokenActive.mockImplementation(async (token: string) =>
    token === "valid-test-token",
  );
  mockGetActiveAccessTokenPayload.mockResolvedValue({ sub: "7" });
  mockCreateGoogleAuthorizationRequest.mockReturnValue(authorization);
  mockStoreOAuthTransaction.mockResolvedValue(undefined);
  mockConsumeOAuthTransaction.mockResolvedValue({
    codeVerifier: "test-verifier",
    nonce: "test-nonce",
  });
  mockCompleteGoogleLogin.mockResolvedValue({
    user: testUser,
    token: "issued-test-token",
    refreshToken: "issued-test-refresh-token",
    expiresIn: 900,
    refreshExpiresIn: 2_592_000,
  });
  mockRevokeAccessToken.mockResolvedValue(undefined);
  mockRevokeRefreshToken.mockResolvedValue(undefined);
  mockRotateRefreshToken.mockResolvedValue({
    user: testUser,
    token: "rotated-test-token",
    refreshToken: "rotated-test-refresh-token",
    expiresIn: 900,
    refreshExpiresIn: 2_591_000,
  });

  app = Fastify({ logger: false });
  app.register(cookie);
  app.register(routes);
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

const authenticatedHeaders = { cookie: "access_token=valid-test-token" };

describe("protected API routes", () => {
  it("requires authentication on every Form and User endpoint", async () => {
    const requests = [
      ["GET", "/"],
      ["GET", "/forms?page=1&pageSize=10"],
      ["GET", "/forms/12"],
      ["POST", "/forms"],
      ["PUT", "/forms/12"],
      ["DELETE", "/forms/12"],
      ["GET", "/users/7"],
    ] as const;

    for (const [method, url] of requests) {
      const options =
        method === "POST" || method === "PUT"
          ? {
              method,
              url,
              payload: { formName: "Test Form", status: "Pending" },
            }
          : { method, url };
      const response = await app.inject(options);
      expect(response.statusCode).toBe(401);
    }
  });

  it("serves the Form collection and Form by id", async () => {
    const collection = await app.inject({
      method: "GET",
      url: "/",
      headers: authenticatedHeaders,
    });
    const item = await app.inject({
      method: "GET",
      url: "/forms/12",
      headers: authenticatedHeaders,
    });

    expect(collection.statusCode).toBe(200);
    expect(collection.json()).toEqual([testForm]);
    expect(item.statusCode).toBe(200);
    expect(item.json()).toEqual(testForm);
  });

  it("serves a server-paginated Form collection and validates its query", async () => {
    const defaults = await app.inject({
      method: "GET",
      url: "/forms",
      headers: authenticatedHeaders,
    });
    mockGetPaginatedForms.mockResolvedValueOnce({
      items: [testForm],
      total: 21,
      page: 2,
      pageSize: 10,
    });

    const response = await app.inject({
      method: "GET",
      url: "/forms?page=2&pageSize=10&search=Test",
      headers: authenticatedHeaders,
    });
    const invalid = await app.inject({
      method: "GET",
      url: "/forms?page=0&pageSize=10",
      headers: authenticatedHeaders,
    });

    expect(defaults.statusCode).toBe(200);
    expect(mockGetPaginatedForms).toHaveBeenCalledWith(1, 10, undefined);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [testForm],
      total: 21,
      page: 2,
      pageSize: 10,
    });
    expect(mockGetPaginatedForms).toHaveBeenCalledWith(2, 10, "Test");
    expect(invalid.statusCode).toBe(400);
  });

  it("creates a Form and rejects duplicate names", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/forms",
      headers: authenticatedHeaders,
      payload: { formName: " Test Form ", status: "Pending" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toEqual({ formId: testForm.formId });
    expect(mockCreateForm).toHaveBeenCalledWith("Test Form", "Pending");

    mockCreateForm.mockRejectedValueOnce(
      new MockDuplicateFormNameError("A form with this name already exists"),
    );
    const duplicate = await app.inject({
      method: "POST",
      url: "/forms",
      headers: authenticatedHeaders,
      payload: { formName: "Test Form" },
    });
    expect(duplicate.statusCode).toBe(400);
  });

  it("updates a Form and rejects updates to finalized Forms", async () => {
    const updated = await app.inject({
      method: "PUT",
      url: "/forms/12",
      headers: authenticatedHeaders,
      payload: { formName: "Updated Form", status: "Pending" },
    });
    expect(updated.statusCode).toBe(200);
    expect(mockUpdateForm).toHaveBeenCalledWith(12, "Updated Form", "Pending");

    mockGetFormById.mockResolvedValueOnce({
      ...testForm,
      status: "Approved",
    });
    const finalized = await app.inject({
      method: "PUT",
      url: "/forms/12",
      headers: authenticatedHeaders,
      payload: { formName: "Changed", status: "Pending" },
    });
    expect(finalized.statusCode).toBe(409);
  });

  it("deletes Forms without returning their details", async () => {
    const deleted = await app.inject({
      method: "DELETE",
      url: "/forms/12",
      headers: authenticatedHeaders,
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.body).toBe("");
  });

  it("returns not-found responses for missing Forms and Users", async () => {
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/forms/99",
          headers: authenticatedHeaders,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/users/99",
          headers: authenticatedHeaders,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: "/forms/99",
          headers: authenticatedHeaders,
        })
      ).statusCode,
    ).toBe(404);
  });

  it("validates malformed ids, bodies, and disallowed Origins", async () => {
    const invalidFormId = await app.inject({
      method: "GET",
      url: "/forms/not-an-id",
      headers: authenticatedHeaders,
    });
    const invalidUserId = await app.inject({
      method: "GET",
      url: "/users/not-an-id",
      headers: authenticatedHeaders,
    });
    const invalidBody = await app.inject({
      method: "POST",
      url: "/forms",
      headers: authenticatedHeaders,
      payload: { formName: "x".repeat(101), status: "Pending" },
    });
    const deniedOrigin = await app.inject({
      method: "GET",
      url: "/",
      headers: {
        ...authenticatedHeaders,
        origin: "https://unlisted.example",
      },
    });

    expect(invalidFormId.statusCode).toBe(400);
    expect(invalidUserId.statusCode).toBe(400);
    expect(invalidBody.statusCode).toBe(400);
    expect(deniedOrigin.statusCode).toBe(403);
  });

  it("returns the authenticated User information", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/users/7",
      headers: authenticatedHeaders,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(testUser);
    expect(mockGetUserInformation).toHaveBeenCalledWith(7);
  });
});

describe("authentication routes", () => {
  it("starts OAuth login with a stored transaction and clears legacy cookies", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/auth/login",
    });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(authorization.url);
    const cookies = response.headers["set-cookie"] as string[];
    expect(cookies).toHaveLength(6);
    expect(cookies.join(";")).toContain("google_oauth_state=");
    expect(cookies.join(";")).toContain("google_oauth_verifier=");
    expect(cookies.join(";")).toContain("google_oauth_nonce=");
    expect(cookies.join(";")).toContain("Max-Age=0");
    expect(
      cookies.filter((value) => value.includes("Path=/;")).length,
    ).toBe(3);
    expect(
      cookies.filter((value) =>
        value.includes("Path=/auth/google/callback;"),
      ).length,
    ).toBe(3);
    expect(mockStoreOAuthTransaction).toHaveBeenCalledWith(
      "test-state",
      "test-verifier",
      "test-nonce",
    );
  });

  it("completes OAuth callback from the stored state and sets session cookies", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/auth/google/callback?code=auth-code&state=test-state",
    });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe("http://localhost:5173/forms");
    const cookies = response.headers["set-cookie"] as string[];
    expect(
      cookies.some((value) => value.startsWith("access_token=issued-test-token")),
    ).toBe(true);
    expect(
      cookies.some((value) =>
        value.startsWith("refresh_token=issued-test-refresh-token"),
      ),
    ).toBe(true);
    expect(mockCompleteGoogleLogin).toHaveBeenCalledWith(
      "auth-code",
      "test-verifier",
      "test-nonce",
    );
    expect(mockConsumeOAuthTransaction).toHaveBeenCalledWith("test-state");
  });

  it("rejects unknown OAuth state, provider denial, and incomplete callback data", async () => {
    mockConsumeOAuthTransaction.mockResolvedValueOnce(null);
    const invalidState = await app.inject({
      method: "GET",
      url: "/auth/google/callback?code=auth-code&state=wrong",
    });
    const denied = await app.inject({
      method: "GET",
      url: "/auth/google/callback?error=access_denied&state=test-state",
    });
    const missingCode = await app.inject({
      method: "GET",
      url: "/auth/google/callback?state=test-state",
    });
    const missingState = await app.inject({
      method: "GET",
      url: "/auth/google/callback?code=auth-code",
    });

    expect(invalidState.statusCode).toBe(400);
    expect(denied.statusCode).toBe(401);
    expect(missingCode.statusCode).toBe(400);
    expect(missingState.statusCode).toBe(400);
  });

  it("redirects a replayed callback when the browser already has an active session", async () => {
    mockConsumeOAuthTransaction.mockResolvedValueOnce(null);
    const response = await app.inject({
      method: "GET",
      url: "/auth/google/callback?code=already-used&state=consumed-state",
      headers: { cookie: "access_token=valid-test-token" },
    });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe("http://localhost:5173/forms");
    expect(mockIsAccessTokenActive).toHaveBeenCalledWith("valid-test-token");
    expect(mockCompleteGoogleLogin).not.toHaveBeenCalled();
  });

  it("maps Google and account-link errors to their HTTP responses", async () => {
    mockCompleteGoogleLogin.mockRejectedValueOnce(
      new MockGoogleAuthenticationError("Google authentication failed"),
    );
    const invalidGoogleLogin = await app.inject({
      method: "GET",
      url: "/auth/google/callback?code=bad-code&state=test-state",
    });
    expect(invalidGoogleLogin.statusCode).toBe(401);

    mockCompleteGoogleLogin.mockRejectedValueOnce(
      new MockGoogleAccountLinkError("Google account could not be linked"),
    );
    const linkConflict = await app.inject({
      method: "GET",
      url: "/auth/google/callback?code=auth-code&state=test-state",
    });
    expect(linkConflict.statusCode).toBe(409);
  });

  it("revokes the session on logout and rejects unlisted logout Origins", async () => {
    const denied = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { origin: "https://unlisted.example" },
    });
    const logout = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: {
        cookie:
          "access_token=valid-test-token; refresh_token=valid-test-refresh-token",
      },
    });

    expect(denied.statusCode).toBe(403);
    expect(logout.statusCode).toBe(204);
    expect(mockRevokeAccessToken).toHaveBeenCalledWith("valid-test-token");
    expect(mockRevokeRefreshToken).toHaveBeenCalledWith(
      "valid-test-refresh-token",
    );
  });

  it("rotates refresh cookies and clears them for invalid refresh tokens", async () => {
    const missing = await app.inject({
      method: "POST",
      url: "/auth/refresh",
    });
    const refreshed = await app.inject({
      method: "POST",
      url: "/auth/refresh",
      headers: { cookie: "refresh_token=valid-refresh-token" },
    });

    expect(refreshed.statusCode).toBe(204);
    expect(mockRotateRefreshToken).toHaveBeenCalledWith("valid-refresh-token");
    const refreshedCookies = refreshed.headers["set-cookie"] as string[];
    expect(
      refreshedCookies.some((value) =>
        value.startsWith("access_token=rotated-test-token"),
      ),
    ).toBe(true);
    expect(
      refreshedCookies.some((value) =>
        value.startsWith("refresh_token=rotated-test-refresh-token"),
      ),
    ).toBe(true);
    expect(missing.statusCode).toBe(401);

    mockRotateRefreshToken.mockResolvedValueOnce(null);
    const invalid = await app.inject({
      method: "POST",
      url: "/auth/refresh",
      headers: { cookie: "refresh_token=expired-refresh-token" },
    });
    expect(invalid.statusCode).toBe(401);
    expect(invalid.headers["set-cookie"]).toEqual(
      expect.arrayContaining([
        expect.stringContaining("access_token="),
        expect.stringContaining("refresh_token="),
      ]),
    );
  });

  it("returns current-user information from a valid active JWT", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: authenticatedHeaders,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(testUser);
    expect(mockGetActiveAccessTokenPayload).toHaveBeenCalledWith(
      "valid-test-token",
    );
    expect(mockGetUserInformation).toHaveBeenCalledWith(7);
  });

  it("rejects missing and invalid current-user JWTs", async () => {
    const missingCookie = await app.inject({
      method: "GET",
      url: "/auth/me",
    });
    const deniedOrigin = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { origin: "https://unlisted.example" },
    });

    mockGetActiveAccessTokenPayload.mockResolvedValueOnce(null);
    const invalidCookie = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: authenticatedHeaders,
    });

    expect(missingCookie.statusCode).toBe(401);
    expect(deniedOrigin.statusCode).toBe(403);
    expect(invalidCookie.statusCode).toBe(401);
  });
});
