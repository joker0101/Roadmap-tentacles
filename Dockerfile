FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi

FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1 TENTACLES_STANDALONE=1
COPY . .
# The repository also contains a Vite preview for the sandbox; the actual server is Next.js.
RUN DATABASE_URL=postgresql://localhost/tentacles npx next build

FROM deps AS migrate
COPY drizzle.deploy.config.ts ./
COPY drizzle ./drizzle
COPY src/db/schema.ts ./src/db/schema.ts
CMD ["./node_modules/.bin/drizzle-kit", "migrate", "--config=drizzle.deploy.config.ts"]

FROM node:22-bookworm-slim AS app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 UPLOAD_DIR=/data/attachments TENTACLES_SCHEMA_MODE=external
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
RUN mkdir -p /data/attachments && chown node:node /data/attachments
USER node
EXPOSE 3000
CMD ["node", "server.js"]

FROM node:22-bookworm-slim AS realtime
ENV NODE_ENV=production REALTIME_PORT=3001
WORKDIR /server
COPY --from=deps --chown=node:node /app/node_modules/ws ./node_modules/ws
COPY --chown=node:node server/realtime.mjs ./realtime.mjs
USER node
EXPOSE 3001
CMD ["node", "realtime.mjs"]
