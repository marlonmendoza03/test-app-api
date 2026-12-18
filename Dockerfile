FROM node:24-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm test

FROM node:24-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/Config ./Config
COPY --from=build /app/Controller ./Controller
COPY --from=build /app/Database ./Database
COPY --from=build /app/RouteSchema ./RouteSchema
COPY --from=build /app/Routes ./Routes
COPY --from=build /app/Schema ./Schema
COPY --from=build /app/Services ./Services
COPY --from=build /app/Types ./Types
COPY --from=build /app/server.ts ./server.ts

ENV PORT=5000
EXPOSE 5000
USER node

CMD ["npm", "start"]
