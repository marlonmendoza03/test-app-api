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

const mockQuery = jest.fn<
  (sql: string, parameters?: unknown[]) => Promise<MockQueryResult>
>();
const mockGetDatabasePool = jest.fn<() => { query: typeof mockQuery }>();

jest.unstable_mockModule("../Database/database.ts", () => ({
  getDatabasePool: mockGetDatabasePool,
}));

const {
  createForm,
  deleteForm,
  DuplicateFormNameError,
  getFormById,
  getForms,
  getPaginatedForms,
  updateForm,
} = await import("../Services/FormService.ts");

const form = { formId: 3, formName: "Example", status: "Pending" };

beforeEach(() => {
  jest.clearAllMocks();
  mockGetDatabasePool.mockReturnValue({ query: mockQuery });
});

describe("FormService", () => {
  it("lists Forms and retrieves a Form by id", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [form] });
    await expect(getForms()).resolves.toEqual([form]);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('FROM "Form"'));

    mockQuery.mockResolvedValueOnce({ rows: [form] });
    await expect(getFormById(3)).resolves.toEqual(form);
    expect(mockQuery).toHaveBeenLastCalledWith(
      expect.stringContaining('WHERE "FormId" = $1'),
      [3],
    );

    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(getFormById(99)).resolves.toBeNull();
  });

  it("returns a filtered page and its total count", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [form] })
      .mockResolvedValueOnce({ rows: [{ total: "8" }] });

    await expect(getPaginatedForms(2, 5, "  Example ")).resolves.toEqual({
      items: [form],
      total: 8,
      page: 2,
      pageSize: 5,
    });
    expect(mockQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('LIMIT $2 OFFSET $3'),
      ["%Example%", 5, 5],
    );
    expect(mockQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('COUNT(*)::text'),
      ["%Example%"],
    );
  });

  it("creates Forms and maps duplicate-name database errors", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [form] });
    await expect(createForm("Example", "Pending")).resolves.toEqual(form);
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "Form"'),
      ["Example", "Pending"],
    );

    const duplicateError = Object.assign(new Error("duplicate"), {
      code: "23505",
      constraint: "Form_FormName_Unique",
    });
    mockQuery.mockRejectedValueOnce(duplicateError);
    await expect(createForm("Example")).rejects.toBeInstanceOf(
      DuplicateFormNameError,
    );
  });

  it("updates Forms and maps duplicate-name errors", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ ...form, formName: "Renamed" }],
    });
    await expect(updateForm(3, "Renamed", "Pending")).resolves.toEqual({
      ...form,
      formName: "Renamed",
    });
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "Form"'),
      [3, "Renamed", "Pending"],
    );

    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(updateForm(99, "Missing", "Pending")).resolves.toBeNull();
  });

  it("deletes Forms and reports whether a row was affected", async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1 });
    await expect(deleteForm(3)).resolves.toBe(true);

    mockQuery.mockResolvedValueOnce({ rowCount: 0 });
    await expect(deleteForm(99)).resolves.toBe(false);

    mockQuery.mockResolvedValueOnce({ rowCount: null });
    await expect(deleteForm(3)).rejects.toThrow(
      "Form delete did not return an affected row count",
    );
  });
});
