ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "GoogleSubject" TEXT;

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "Email" VARCHAR(320);

CREATE UNIQUE INDEX IF NOT EXISTS "User_GoogleSubject_Unique"
  ON "User" ("GoogleSubject")
  WHERE "GoogleSubject" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "User_Email_Unique"
  ON "User" (LOWER("Email"))
  WHERE "Email" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "RevokedJwt" (
  "Jti" UUID PRIMARY KEY,
  "ExpiresAt" TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS "OAuthTransaction" (
  "StateHash" CHAR(64) PRIMARY KEY,
  "CodeVerifier" TEXT NOT NULL,
  "Nonce" TEXT NOT NULL,
  "ExpiresAt" TIMESTAMPTZ NOT NULL,
  "CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "RefreshToken" (
  "TokenHash" CHAR(64) PRIMARY KEY,
  "FamilyId" UUID NOT NULL,
  "UserId" INTEGER NOT NULL REFERENCES "User" ("UserId") ON DELETE CASCADE,
  "ExpiresAt" TIMESTAMPTZ NOT NULL,
  "UsedAt" TIMESTAMPTZ,
  "RevokedAt" TIMESTAMPTZ,
  "CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "RefreshToken_OneActivePerFamily_Unique"
  ON "RefreshToken" ("FamilyId")
  WHERE "UsedAt" IS NULL AND "RevokedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "RefreshToken_FamilyId_Index"
  ON "RefreshToken" ("FamilyId");
