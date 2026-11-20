# syntax=docker/dockerfile:1

# ─── Base commune ────────────────────────────────────────────────────────────
FROM node:22-alpine AS base
# openssl : nécessaire au moteur de Prisma
RUN apk add --no-cache openssl && corepack enable
WORKDIR /app
# Les hooks Git (Husky) n'ont pas de sens dans une image
ENV HUSKY=0

# ─── 1. Installation complète et build ───────────────────────────────────────
FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm prisma generate && pnpm run build
# On ne garde que les dépendances de production (Prisma en fait partie : migrations au démarrage)
RUN pnpm prune --prod --ignore-scripts

# ─── 2. Image finale ─────────────────────────────────────────────────────────
FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/build ./build
COPY --from=build --chown=node:node /app/prisma ./prisma

# Pas de droits administrateur dans le conteneur
USER node
EXPOSE 3000

# Applique les migrations en attente, puis démarre le serveur (sans passer par pnpm).
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && ./node_modules/.bin/react-router-serve ./build/server/index.js"]
