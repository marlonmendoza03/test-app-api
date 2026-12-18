import type { FastifyReply, FastifyRequest } from "fastify";
import { getUserInformation } from "../Services/UserService.ts";

type UserIdRequest = FastifyRequest<{ Params: { userId: string } }>;

export async function getUserInformationController(
  request: UserIdRequest,
  reply: FastifyReply,
) {
  const userId = Number(request.params.userId);
  if (!Number.isSafeInteger(userId) || userId < 1 || userId > 2_147_483_647) {
    return reply.code(400).send({ message: "userId must be a positive integer" });
  }

  const user = await getUserInformation(userId);
  if (!user) {
    return reply.code(404).send({ message: "User not found" });
  }

  return reply.code(200).send(user);
}
