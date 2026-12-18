# Test App API

A Fastify and TypeScript API using Supabase PostgreSQL, Google OAuth, and JWT
authentication.

## Using the application (users)

1. Open the application link provided by your administrator. For local
   development, the UI is at `http://localhost:5173` after a developer starts
   it.
2. Select **Sign in with Google** and complete the Google sign-in.
3. Browse the Forms list. Use search and the page controls to find forms, then
   select **Edit** to view or update one.
4. Use the application's sign-out control when finished.

Users do not need to install Node.js or run Docker.

## Run with Docker Compose (developers)

Docker Desktop with Docker Compose v2 is required. Create a `.env` file in this
API project folder and configure the database, Google OAuth, and JWT settings
described under [Run locally](#run-locally) below. Do not commit `.env`.

Build and start the API container:

```powershell
docker compose up -d --build
```

The API is available at `http://localhost:5000`. Check status or follow logs:

```powershell
docker compose ps
docker compose logs -f api
```

Stop and remove the container:

```powershell
docker compose down
```

Compose starts the API only; start the UI separately from the sibling
`test-app` project as described in its README. Compose passes `.env` to the
container at runtime, does not copy it into the image, and does not start a
local PostgreSQL service—the API connects to the configured Supabase database.

## Requirements

- Node.js 22.18 or newer
- A Supabase PostgreSQL database
- A Google OAuth 2.0 web application client

## Run locally

1. Install dependencies:

   ```powershell
   npm install
   ```

2. Create a `.env` file in the project folder and add the required values.

   `DATABASE_URL` should be your Supabase PostgreSQL connection string.
   `JWT_SECRET` must be a private random value at least 32 bytes long. You can
   generate one with:

   ```powershell
   node --input-type=module -e "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('base64'))"
   ```

   Do not commit `.env` or share its secrets.

3. Configure Google OAuth:

   - In Google Cloud Console, create an OAuth client ID for a **Web application**.
   - Add `http://localhost:5000/auth/google/callback` as an authorized redirect URI.
   - Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL`
     in `.env`. The callback URL must exactly match the authorized redirect URI.
   - If the consent screen is in testing mode, add your Google account as a test
     user.

4. Start the API:

   ```powershell
   npm run dev
   ```

   The API listens on port `5000` by default. It initializes its database
   schema when it starts. To type-check the project, run `npm run build`.

The Forms list endpoint supports server-side pagination and optional name
search. For example, `GET /forms?page=1&pageSize=10&search=survey` returns an
`items` array with `total`, `page`, and `pageSize` metadata. Page sizes are
limited to 100.

## CORS and browser requests

In development, the default allowed frontend origin is exactly
`http://localhost:5173`. In production, the default allowed frontend origin is
`https://umpisa.vercel.app`. `CORS_ORIGINS` can override either default and
accepts a comma-separated list of exact origins (no paths or trailing slashes),
for example:

```env
CORS_ORIGINS=https://umpisa.vercel.app
```

For local development, keep `CORS_ORIGINS=http://localhost:5173`. In Render,
set both `FRONTEND_URL` and `CORS_ORIGINS` to `https://umpisa.vercel.app`.
Avoid wildcard origins. Browser requests that use the JWT cookie must include
credentials, for example:

```js
fetch("https://your-api.example.com/forms", {
  credentials: "include",
});
```

The API also rejects requests to protected endpoints and refresh/logout routes
when their `Origin` header is not in the configured allowlist. Requests without
an `Origin` header, such as server-to-server requests, are not subject to that
browser-origin check.

## Authentication endpoints

- `GET /auth/login` starts Google sign-in. Open
  `http://localhost:5000/auth/login` in a browser during local development.
- `GET /auth/google/callback` consumes the matching OAuth transaction and sets
  the access and refresh cookies.
- `POST /auth/refresh` rotates the refresh cookie and issues a new access
  cookie. The UI calls this automatically once after an API request receives
  `401`, then retries that request once.
- `POST /auth/logout` revokes the access token and its refresh-token family,
  then clears both cookies.

Form and User endpoints require the JWT cookie. Access tokens last 15 minutes;
refresh tokens rotate on use and share a 30-day absolute session lifetime.
Reusing a rotated refresh token revokes its whole session family. In production,
cookies are Secure and use `SameSite=None` so a Vercel frontend can call an API
hosted on a different domain. The production API must use HTTPS. Some browsers
restrict third-party cookies; using custom frontend and API domains under the
same registrable domain can avoid those restrictions.
OAuth state, nonce, and PKCE verifier are stored server-side in a single-use
transaction that expires after 10 minutes. The callback consumes that
transaction, so OAuth validation does not depend on the browser returning
temporary state cookies.
Users with sessions created before refresh-token support is deployed will need
to sign in again once.

Compose sets `NODE_ENV=development` for the local API. Render must set
`NODE_ENV=production` in its service environment; its settings are separate
from the local `.env` file.

## Deploy to Render

Render deploys the API from the `Dockerfile`; the local `docker-compose.yml` is
for development and is not used by Render.

1. Push the repository to GitHub and create a **Web Service** in Render from
   that repository.
2. Select the Docker runtime and use the repository root as the build context.
   Render will build the root `Dockerfile`; leave the start command unset so
   the image's `CMD` runs.
3. Add these environment variables in the Render service's Environment
   settings. Do not upload or commit `.env`.

   - `DATABASE_URL` — Supabase PostgreSQL connection string.
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_CALLBACK_URL=https://<your-render-service>.onrender.com/auth/google/callback`
   - `JWT_SECRET` — a private random value of at least 32 bytes.
   - `FRONTEND_URL=https://umpisa.vercel.app`
   - `CORS_ORIGINS=https://umpisa.vercel.app`
   - `NODE_ENV=production`

   The application listens on Render's injected `PORT` and binds to
   `0.0.0.0`; it defaults to port `5000` for local Compose. Do not hard-code a
   different Render port.

4. Add the deployed HTTPS callback URL as an authorized redirect URI in the
   Google Cloud OAuth client. Include preview deployment origins in
   `CORS_ORIGINS` only if you intend to allow them.
5. Deploy the service and open
   `https://<your-render-service>.onrender.com/auth/login` to check Google
   sign-in. The callback redirects to `FRONTEND_URL`. The API continues to use
   Supabase and does not provision a PostgreSQL service.
