FROM node:22-bookworm-slim AS base

WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY client/package.json client/package.json
COPY server/package.json server/package.json
COPY shared/package.json shared/package.json
RUN npm ci
COPY . .

FROM base AS development
RUN npm run db:generate
EXPOSE 4000
CMD ["npm", "run", "dev", "--workspace", "server"]

FROM base AS builder
RUN npm run build

FROM node:22-bookworm-slim AS production

ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY client/package.json client/package.json
COPY server/package.json server/package.json
COPY shared/package.json shared/package.json
RUN npm ci --omit=dev
COPY --from=builder /app/server/dist server/dist
COPY --from=builder /app/server/prisma server/prisma
COPY --from=builder /app/server/prisma.config.ts server/prisma.config.ts
COPY --from=builder /app/shared/dist shared/dist
EXPOSE 4000
CMD ["node", "server/dist/server.js"]
