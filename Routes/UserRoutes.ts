import type {
  FastifyInstance,
  FastifyPluginOptions,
  RouteHandlerMethod,
  RouteOptions,
} from "fastify";
import { requireAuthentication } from "../Controller/AuthController.ts";
import { getUserInformationController } from "../Controller/UserController.ts";
import { getUserInformationSchema } from "../RouteSchema/UserSchema.ts";

const routes: RouteOptions[] = [
  {
    method: "GET",
    url: "/users/:userId",
    schema: getUserInformationSchema,
    handler: getUserInformationController as RouteHandlerMethod,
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
