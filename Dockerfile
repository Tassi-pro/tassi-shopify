# syntax=docker/dockerfile:1

# ─── Shared base ─────────────────────────────────────────────────────────────
FROM node:22-alpine AS base
# openssl: required by the Prisma engine
RUN apk add --no-cache openssl && corepack enable
WORKDIR /app
# Git hooks (Husky) make no sense in an image
ENV HUSKY=0

# ─── 1. Full install and build ───────────────────────────────────────────────
FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm prisma generate && pnpm run build
# Keep only the production dependencies (Prisma is one of them: migrations run at startup)
RUN pnpm prune --prod --ignore-scripts

# ─── 2. Final image ──────────────────────────────────────────────────────────
FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/build ./build
COPY --from=build --chown=node:node /app/prisma ./prisma

# No root privileges in the container
USER node
EXPOSE 3000

# Apply pending migrations, then start the server (without going through pnpm).
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && ./node_modules/.bin/react-router-serve ./build/server/index.js"]
