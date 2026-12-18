import "dotenv/config";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import Fastify from "fastify";
import { closeDatabase, initializeDatabase } from "./Database/database.ts";
import routes from "./Routes/routes.ts";
import { getAllowedCorsOrigins } from "./Config/cors.ts";

const app = Fastify({ logger: true });

const PORT = Number(process.env.PORT) || 5000;

app.register(cors, {
  origin: getAllowedCorsOrigins(),
  credentials: true,
});
app.register(cookie);
app.register(routes);
app.addHook("onClose", closeDatabase);

const start = async () => {
  try {
    await app.ready();
    await initializeDatabase();
    app.log.info("Supabase PostgreSQL tables initialized");
    await app.listen({ port: PORT, host: "0.0.0.0" });
    app.log.info(`Server is running on port ${PORT}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

start();
