import {
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";

type MockQueryResult = {
  rows?: Array<Record<string, unknown>>;
  rowCount?: number | null;
};

const mockPoolQuery = jest.fn<
  (sql: string, parameters?: unknown[]) => Promise<MockQueryResult>
>();
const mockClientQuery = jest.fn<
  (sql: string, parameters?: unknown[]) => Promise<MockQueryResult>
>();
const mockRelease = jest.fn<() => void>();
const mockConnect = jest.fn<
  () => Promise<{ query: typeof mockClientQuery; release: typeof mockRelease }>
>();
const mockGetDatabasePool = jest.fn<
  () => { query: typeof mockPoolQuery; connect: typeof mockConnect }
>();

jest.unstable_mockModule("../Database/database.ts", () => ({
  getDatabasePool: mockGetDatabasePool,
}));

const {
  getOrCreateGoogleUser,
  getUserInformation,
  GoogleAccountLinkError,
} = await import("../Services/UserService.ts");

const user = { userId: 5, userName: "Ada" };

function respondWith(sequence: unknown[]): void {
  mockClientQuery.mockImplementation(async () => {
    const result = sequence.shift();
    if (result instanceof Error) {
      throw result;
    }
    return result ?? { rows: [] };
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockConnect.mockResolvedValue({
    query: mockClientQuery,
    release: mockRelease,
  });
  mockGetDatabasePool.mockReturnValue({
    query: mockPoolQuery,
    connect: mockConnect,
  });
});

describe("UserService", () => {
  it("gets user information and returns null for an unknown id", async () => {
    mockPoolQuery.mockResolvedValueOnce({ rows: [user] });
    await expect(getUserInformation(5)).resolves.toEqual(user);
    expect(mockPoolQuery).toHaveBeenCalledWith(
      expect.stringContaining('WHERE "UserId" = $1'),
      [5],
    );

    mockPoolQuery.mockResolvedValueOnce({ rows: [] });
    await expect(getUserInformation(99)).resolves.toBeNull();
  });

  it("updates an existing Google-linked user", async () => {
    const updatedUser = { userId: 5, userName: "Updated" };
    respondWith([
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [{ ...user, googleSubject: "google-subject" }] },
      { rows: [updatedUser] },
      { rows: [] },
    ]);

    await expect(
      getOrCreateGoogleUser("google-subject", "ada@example.com", "Updated"),
    ).resolves.toEqual(updatedUser);
    expect(mockClientQuery).toHaveBeenCalledWith("COMMIT");
    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  it("links a verified Google identity to an existing email user", async () => {
    respondWith([
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [{ ...user, googleSubject: null }] },
      { rows: [user] },
      { rows: [] },
    ]);

    await expect(
      getOrCreateGoogleUser("google-subject", "ada@example.com", "Ada"),
    ).resolves.toEqual(user);
    expect(mockClientQuery).toHaveBeenCalledWith(
      expect.stringContaining('SET "GoogleSubject" = $2'),
      [5, "google-subject", "ada@example.com", "Ada"],
    );
  });

  it("creates a new user when the Google identity and email are unknown", async () => {
    respondWith([
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [user] },
      { rows: [] },
    ]);

    await expect(
      getOrCreateGoogleUser("google-subject", "ada@example.com", "Ada"),
    ).resolves.toEqual(user);
    expect(mockClientQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "User"'),
      ["google-subject", "ada@example.com", "Ada"],
    );
  });

  it("rejects linking an email already linked to another Google subject", async () => {
    respondWith([
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [{ ...user, googleSubject: "another-subject" }] },
      { rows: [] },
    ]);

    await expect(
      getOrCreateGoogleUser("google-subject", "ada@example.com", "Ada"),
    ).rejects.toBeInstanceOf(GoogleAccountLinkError);
    expect(mockClientQuery).toHaveBeenCalledWith("ROLLBACK");
  });

  it("maps database uniqueness conflicts and rolls back the transaction", async () => {
    const uniqueError = Object.assign(new Error("duplicate"), {
      code: "23505",
    });
    respondWith([
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [] },
      uniqueError,
      { rows: [] },
    ]);

    await expect(
      getOrCreateGoogleUser("google-subject", "ada@example.com", "Ada"),
    ).rejects.toBeInstanceOf(GoogleAccountLinkError);
    expect(mockClientQuery).toHaveBeenCalledWith("ROLLBACK");
    expect(mockRelease).toHaveBeenCalledTimes(1);
  });
});
