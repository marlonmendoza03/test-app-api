import type { FastifyReply, FastifyRequest } from "fastify";
import {
  DuplicateFormNameError,
  createForm,
  deleteForm,
  getFormById,
  getForms,
  getPaginatedForms,
  updateForm,
} from "../Services/FormService.ts";
import type {
  CreateFormInput,
  FormStatus,
  UpdateFormInput,
} from "../Types/FormTypes.ts";

type FormIdRequest = FastifyRequest<{ Params: { formId: string } }>;
type PaginatedFormsRequest = FastifyRequest<{
  Querystring: { page: number; pageSize: number; search?: string };
}>;
type CreateFormRequest = FastifyRequest<{ Body: CreateFormInput }>;
type UpdateFormRequest = FastifyRequest<{
  Params: { formId: string };
  Body: UpdateFormInput;
}>;

function parseFormId(value: string): number | null {
  const formId = Number(value);
  if (!Number.isSafeInteger(formId) || formId < 1 || formId > 2_147_483_647) {
    return null;
  }

  return formId;
}

function isFormStatus(value: unknown): value is FormStatus {
  return value === "Pending" || value === "Approved" || value === "Rejected";
}

function isFinalStatus(status: string | null): boolean {
  return (
    status?.toLowerCase() === "approved" || status?.toLowerCase() === "rejected"
  );
}

function invalidFormId(reply: FastifyReply) {
  return reply.code(400).send({ message: "formId must be a positive integer" });
}

export async function getFormsController(
  _request: FastifyRequest,
  reply: FastifyReply,
) {
  const forms = await getForms();
  return reply.code(200).send(forms);
}

export async function getPaginatedFormsController(
  request: PaginatedFormsRequest,
  reply: FastifyReply,
) {
  const result = await getPaginatedForms(
    request.query.page,
    request.query.pageSize,
    request.query.search,
  );
  return reply.code(200).send(result);
}

export async function getFormByIdController(
  request: FormIdRequest,
  reply: FastifyReply,
) {
  const formId = parseFormId(request.params.formId);
  if (formId === null) {
    return invalidFormId(reply);
  }

  const form = await getFormById(formId);
  if (!form) {
    return reply.code(404).send({ message: "Form not found" });
  }

  return reply.code(200).send(form);
}

export async function createFormController(
  request: CreateFormRequest,
  reply: FastifyReply,
) {
  const formName = request.body.formName?.trim();
  if (!formName || formName.length > 100) {
    return reply
      .code(400)
      .send({ message: "formName must be 1 to 100 characters" });
  }

  const requestedStatus = request.body.status;
  if (requestedStatus !== undefined && !isFormStatus(requestedStatus)) {
    return reply.code(400).send({ message: "Invalid form status" });
  }
  if (requestedStatus && requestedStatus !== "Pending") {
    return reply
      .code(400)
      .send({ message: "New forms must start with Pending status" });
  }

  try {
    const form = await createForm(formName, "Pending");
    return reply.code(201).send({ formId: form.formId });
  } catch (error) {
    if (error instanceof DuplicateFormNameError) {
      return reply.code(400).send({ message: error.message });
    }

    throw error;
  }
}

export async function updateFormController(
  request: UpdateFormRequest,
  reply: FastifyReply,
) {
  const formId = parseFormId(request.params.formId);
  if (formId === null) {
    return invalidFormId(reply);
  }

  const formName = request.body.formName?.trim();
  if (!formName || formName.length > 100) {
    return reply
      .code(400)
      .send({ message: "formName must be 1 to 100 characters" });
  }
  if (!isFormStatus(request.body.status)) {
    return reply.code(400).send({ message: "Invalid form status" });
  }

  const existingForm = await getFormById(formId);
  if (!existingForm) {
    return reply.code(404).send({ message: "Form not found" });
  }
  if (isFinalStatus(existingForm.status)) {
    return reply
      .code(409)
      .send({ message: "Approved or rejected forms cannot be updated" });
  }

  try {
    const updatedForm = await updateForm(formId, formName, request.body.status);
    if (updatedForm) {
      return reply.code(200).send(updatedForm);
    }

    const currentForm = await getFormById(formId);
    if (!currentForm) {
      return reply.code(404).send({ message: "Form not found" });
    }
    if (isFinalStatus(currentForm.status)) {
      return reply
        .code(409)
        .send({ message: "Approved or rejected forms cannot be updated" });
    }

    throw new Error("Form update did not return an updated record");
  } catch (error) {
    if (error instanceof DuplicateFormNameError) {
      return reply.code(400).send({ message: error.message });
    }

    throw error;
  }
}

export async function deleteFormController(
  request: FormIdRequest,
  reply: FastifyReply,
) {
  const formId = parseFormId(request.params.formId);
  if (formId === null) {
    return invalidFormId(reply);
  }

  const deleted = await deleteForm(formId);
  if (!deleted) {
    return reply.code(404).send({ message: "Form not found" });
  }

  return reply.code(200).send();
}
