import {
  afterEach,
  describe,
  expect,
  it,
} from "@jest/globals";
import {
  getAllowedCorsOrigins,
  isAllowedCorsOrigin,
} from "../Config/cors.ts";

const originalNodeEnv = process.env.NODE_ENV;
const originalCorsOrigins = process.env.CORS_ORIGINS;

afterEach(() => {
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = originalNodeEnv;
  }
  if (originalCorsOrigins === undefined) {
    delete process.env.CORS_ORIGINS;
  } else {
    process.env.CORS_ORIGINS = originalCorsOrigins;
  }
});

describe("CORS origins", () => {
  it("defaults development to the local UI origin", () => {
    process.env.NODE_ENV = "development";
    delete process.env.CORS_ORIGINS;

    expect(getAllowedCorsOrigins()).toEqual(["http://localhost:5173"]);
    expect(isAllowedCorsOrigin("http://localhost:5173")).toBe(true);
  });

  it("defaults production to the deployed Vercel UI origin", () => {
    process.env.NODE_ENV = "production";
    delete process.env.CORS_ORIGINS;

    expect(getAllowedCorsOrigins()).toEqual(["https://umpisa.vercel.app"]);
    expect(isAllowedCorsOrigin("https://umpisa.vercel.app")).toBe(true);
    expect(isAllowedCorsOrigin("http://localhost:5173")).toBe(false);
  });

  it("allows only configured exact production origins", () => {
    process.env.NODE_ENV = "production";
    process.env.CORS_ORIGINS = "https://ui.example, https://admin.example";

    expect(getAllowedCorsOrigins()).toEqual([
      "https://ui.example",
      "https://admin.example",
    ]);
    expect(isAllowedCorsOrigin("https://ui.example")).toBe(true);
    expect(isAllowedCorsOrigin("https://ui.example/")).toBe(false);
  });
});
