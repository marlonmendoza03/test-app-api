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

export const getUserInformationSchema = {
  params: {
    type: "object",
    required: ["userId"],
    additionalProperties: false,
    properties: {
      userId: { type: "string", pattern: "^[0-9]+$" },
    },
  },
  response: {
    200: userResponseSchema,
    400: errorResponseSchema,
    404: errorResponseSchema,
    401: errorResponseSchema,
    403: errorResponseSchema,
  },
} as const;
