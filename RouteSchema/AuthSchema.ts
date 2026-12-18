const errorResponseSchema = {
  type: "object",
  additionalProperties: false,
  required: ["message"],
  properties: {
    message: { type: "string" },
  },
} as const;

const userResponseSchema = {
  type: "object",
  additionalProperties: false,
  required: ["userId", "userName"],
  properties: {
    userId: { type: "integer", minimum: 1 },
    userName: {
      anyOf: [{ type: "string", maxLength: 50 }, { type: "null" }],
    },
  },
} as const;

export const googleCallbackSchema = {
  querystring: {
    type: "object",
    properties: {
      code: { type: "string" },
      state: { type: "string" },
      error: { type: "string" },
    },
    additionalProperties: true,
  },
  response: {
    200: {
      type: "object",
      additionalProperties: false,
      required: ["user", "expiresIn"],
      properties: {
        user: userResponseSchema,
        expiresIn: { type: "integer", minimum: 1 },
      },
    },
    400: errorResponseSchema,
    401: errorResponseSchema,
    409: errorResponseSchema,
    503: errorResponseSchema,
  },
} as const;

export const logoutSchema = {
  response: {
    403: errorResponseSchema,
  },
} as const;

export const refreshSchema = {
  response: {
    401: errorResponseSchema,
  },
} as const;
