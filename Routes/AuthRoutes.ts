import type {
  FastifyInstance,
  FastifyPluginOptions,
  RouteHandlerMethod,
  RouteOptions,
} from "fastify";
import {
  googleCallbackController,
  googleLoginController,
  logoutController,
  requireAllowedOrigin,
  getMeController,
  refreshSessionController,
} from "../Controller/AuthController.ts";
import {
  googleCallbackSchema,
  logoutSchema,
  refreshSchema,
} from "../RouteSchema/AuthSchema.ts";

const routes: RouteOptions[] = [
  {
    method: "GET",
    url: "/auth/login",
    handler: googleLoginController as RouteHandlerMethod,
    logLevel: "silent",
  },
  {
    method: "GET",
    url: "/auth/google/callback",
    schema: googleCallbackSchema,
    handler: googleCallbackController as RouteHandlerMethod,
    logLevel: "silent",
  },
  {
    method: "GET",
    url: "/auth/me",
    preHandler: requireAllowedOrigin,
    handler: getMeController as RouteHandlerMethod,
    logLevel: "silent",
  },
  {
    method: "POST",
    url: "/auth/refresh",
    schema: refreshSchema,
    preHandler: requireAllowedOrigin,
    handler: refreshSessionController as RouteHandlerMethod,
  },
  {
    method: "POST",
    url: "/auth/logout",
    schema: logoutSchema,
    preHandler: requireAllowedOrigin,
    handler: logoutController as RouteHandlerMethod,
  },
];

export default async function (
  fastify: FastifyInstance,
  _options: FastifyPluginOptions,
) {
  for (const route of routes) {
    fastify.route(route);
  }
}
