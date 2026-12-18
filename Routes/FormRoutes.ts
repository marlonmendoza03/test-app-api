import type {
  FastifyInstance,
  FastifyPluginOptions,
  RouteHandlerMethod,
  RouteOptions,
} from "fastify";
import {
  createFormController,
  deleteFormController,
  getFormByIdController,
  getFormsController,
  getPaginatedFormsController,
  updateFormController,
} from "../Controller/FormController.ts";
import { requireAuthentication } from "../Controller/AuthController.ts";
import {
  createFormSchema,
  deleteFormSchema,
  getFormByIdSchema,
  getFormsSchema,
  getPaginatedFormsSchema,
  updateFormSchema,
} from "../RouteSchema/FormSchema.ts";

const routes: RouteOptions[] = [
  {
    method: "GET",
    url: "/",
    schema: getFormsSchema,
    handler: getFormsController as RouteHandlerMethod,
  },
  {
    method: "GET",
    url: "/forms",
    schema: getPaginatedFormsSchema,
    handler: getPaginatedFormsController as RouteHandlerMethod,
  },
  {
    method: "GET",
    url: "/forms/:formId",
    schema: getFormByIdSchema,
    handler: getFormByIdController as RouteHandlerMethod,
  },
  {
    method: "POST",
    url: "/forms",
    schema: createFormSchema,
    handler: createFormController as RouteHandlerMethod,
  },
  {
    method: "PUT",
    url: "/forms/:formId",
    schema: updateFormSchema,
    handler: updateFormController as RouteHandlerMethod,
  },
  {
    method: "DELETE",
    url: "/forms/:formId",
    schema: deleteFormSchema,
    handler: deleteFormController as RouteHandlerMethod,
  },
];

export default async function (
  fastify: FastifyInstance,
  _options: FastifyPluginOptions,
) {
  fastify.addHook("preHandler", requireAuthentication);

  for (const route of routes) {
    fastify.route(route);
  }
}
