const developmentOrigins = ["http://localhost:5173"];
const productionOrigins = ["https://umpisa.vercel.app"];

export function getAllowedCorsOrigins(): string[] {
  const configuredOrigins =
    process.env.CORS_ORIGINS === undefined
      ? undefined
      : process.env.CORS_ORIGINS.split(",")
          .map((origin) => origin.trim())
          .filter(Boolean);
  const origins =
    configuredOrigins ??
    (process.env.NODE_ENV === "production"
      ? productionOrigins
      : developmentOrigins);

  for (const origin of origins) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      throw new Error(`CORS_ORIGINS contains an invalid origin: ${origin}`);
    }

    const isLoopbackOrigin =
      parsedOrigin.hostname === "localhost" ||
      parsedOrigin.hostname === "127.0.0.1" ||
      parsedOrigin.hostname === "[::1]";
    if (
      (parsedOrigin.protocol !== "https:" &&
        !(parsedOrigin.protocol === "http:" && isLoopbackOrigin)) ||
      parsedOrigin.origin !== origin
    ) {
      throw new Error(
        `CORS_ORIGINS entries must be HTTPS origins or local HTTP origins without paths: ${origin}`,
      );
    }
  }

  return [...new Set(origins)];
}

export function isAllowedCorsOrigin(origin: string): boolean {
  return getAllowedCorsOrigins().includes(origin);
}
