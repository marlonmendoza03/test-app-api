const formResponseSchema = {
  type: "object",
  additionalProperties: false,
  required: ["formId", "formName", "status"],
  properties: {
    formId: { type: "integer", minimum: 1 },
    formName: {
      anyOf: [{ type: "string", maxLength: 100 }, { type: "null" }],
    },
    status: {
      anyOf: [{ type: "string", maxLength: 10 }, { type: "null" }],
    },
  },
} as const;

const errorResponseSchema = {
  type: "object",
  additionalProperties: false,
  required: ["message"],
  properties: {
    message: { type: "string" },
  },
} as const;

const formIdParamsSchema = {
  type: "object",
  required: ["formId"],
  additionalProperties: false,
  properties: {
    formId: { type: "string", pattern: "^[0-9]+$" },
  },
} as const;

const createFormBodySchema = {
  type: "object",
  required: ["formName"],
  additionalProperties: false,
  properties: {
    formName: { type: "string", minLength: 1, maxLength: 100 },
    status: {
      type: "string",
      maxLength: 10,
      enum: ["Pending", "Approved", "Rejected"],
    },
  },
} as const;

const updateFormBodySchema = {
  type: "object",
  required: ["formName", "status"],
  additionalProperties: false,
  properties: {
    formName: { type: "string", minLength: 1, maxLength: 100 },
    status: {
      type: "string",
      maxLength: 10,
      enum: ["Pending", "Approved", "Rejected"],
    },
  },
} as const;

const createdFormResponseSchema = {
  type: "object",
  additionalProperties: false,
  required: ["formId"],
  properties: {
    formId: { type: "integer", minimum: 1 },
  },
} as const;

export const getFormsSchema = {
  response: {
    200: {
      type: "array",
      items: formResponseSchema,
    },
    401: errorResponseSchema,
    403: errorResponseSchema,
  },
} as const;

export const getPaginatedFormsSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: {
        type: "integer",
        minimum: 1,
        maximum: 2_147_483_647,
        default: 1,
      },
      pageSize: {
        type: "integer",
        minimum: 1,
        maximum: 100,
        default: 10,
      },
      search: { type: "string", maxLength: 100 },
    },
  },
  response: {
    200: {
      type: "object",
      additionalProperties: false,
      required: ["items", "total", "page", "pageSize"],
      properties: {
        items: { type: "array", items: formResponseSchema },
        total: { type: "integer", minimum: 0 },
        page: { type: "integer", minimum: 1 },
        pageSize: { type: "integer", minimum: 1, maximum: 100 },
      },
    },
    400: errorResponseSchema,
    401: errorResponseSchema,
    403: errorResponseSchema,
  },
} as const;

export const getFormByIdSchema = {
  params: formIdParamsSchema,
  response: {
    200: formResponseSchema,
    400: errorResponseSchema,
    404: errorResponseSchema,
    401: errorResponseSchema,
    403: errorResponseSchema,
  },
} as const;

export const createFormSchema = {
  body: createFormBodySchema,
  response: {
    201: createdFormResponseSchema,
    400: errorResponseSchema,
    401: errorResponseSchema,
    403: errorResponseSchema,
  },
} as const;

export const updateFormSchema = {
  params: formIdParamsSchema,
  body: updateFormBodySchema,
  response: {
    200: formResponseSchema,
    400: errorResponseSchema,
    404: errorResponseSchema,
    409: errorResponseSchema,
    401: errorResponseSchema,
    403: errorResponseSchema,
  },
} as const;

export const deleteFormSchema = {
  params: formIdParamsSchema,
  response: {
    400: errorResponseSchema,
    404: errorResponseSchema,
    401: errorResponseSchema,
    403: errorResponseSchema,
  },
} as const;
