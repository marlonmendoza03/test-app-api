import type {
  FastifyInstance,
  FastifyPluginOptions,
} from "fastify";
import authRoutes from "./AuthRoutes.ts";
import formRoutes from "./FormRoutes.ts";
import userRoutes from "./UserRoutes.ts";

export default async function (
  fastify: FastifyInstance,
  _options: FastifyPluginOptions,
) {
  fastify.register(formRoutes);
  fastify.register(userRoutes);
  fastify.register(authRoutes);
}
