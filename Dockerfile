# syntax=docker/dockerfile:1

FROM node:22-alpine AS backend-build
WORKDIR /app/backend

COPY backend/package*.json ./
RUN npm ci

COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS frontend-build
WORKDIR /app/frontend

COPY frontend/package*.json ./
RUN npm ci

COPY frontend ./
ENV ASTRO_TELEMETRY_DISABLED=1
ENV PUBLIC_API_URL=/api
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3333 \
    HOST=0.0.0.0 \
    MAILBOX_DATA_DIR=/data \
    SERVE_FRONTEND=true \
    FRONTEND_DIST_DIR=/app/frontend/dist

COPY --from=backend-build /app/backend/package.json ./backend/package.json
COPY --from=backend-build /app/backend/node_modules ./backend/node_modules
COPY --from=backend-build /app/backend/dist ./backend/dist
COPY --from=frontend-build /app/frontend/dist ./frontend/dist
COPY docs/openapi.yaml ./docs/openapi.yaml

RUN mkdir -p /data/backups

VOLUME ["/data"]
EXPOSE 3333

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3333/api/health || exit 1

CMD ["node", "backend/dist/server.js"]
