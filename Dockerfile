# syntax=docker/dockerfile:1
# The production image: the API and the built Angular app, on one port.
#
#   docker build -t mean-todos .
#   docker run --env-file .env.docker -p 127.0.0.1:8080:8080 mean-todos
#
# Two stages. "build" has everything needed to BUILD the app (Angular's compiler,
# TypeScript, ~350 MB of tools). "runtime" gets only what's needed to RUN it: the
# server's packages and the built files. The tools never reach production.

ARG NODE_VERSION=26

# ---------- Stage 1: build the Angular app ----------
FROM node:${NODE_VERSION}-trixie-slim AS build
WORKDIR /app

# The package files first, on their own. Docker reuses a step's result while its
# inputs are unchanged, so `npm ci` (slow) only runs again when the packages change,
# not on every edit to the code.
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci

COPY client client
RUN npm run build

# ---------- Stage 2: what runs in production ----------
FROM node:${NODE_VERSION}-trixie-slim AS runtime
ENV NODE_ENV=production \
    PORT=8080
WORKDIR /app

# Only the server's packages, and none of their dev tools.
# (client/package.json is needed because the lock file lists both workspaces.)
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev --workspace server \
    && npm cache clean --force

COPY server server
COPY --from=build /app/client/dist/browser client/dist/browser

# The files above belong to root and can't be changed by the app's own user.
# Code that can't rewrite itself is one less thing an attacker can do.
USER node
EXPOSE 8080

# Is it working? /api/health answers 200 when the server AND the database are up.
# (No curl in a slim image, so Node asks.)
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

# Node itself as the main process, not `npm start`: `docker stop` sends SIGTERM to
# the main process, and server.js shuts down gracefully when it gets it.
CMD ["node", "server/server.js"]
