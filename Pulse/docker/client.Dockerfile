FROM node:22-bookworm-slim AS base

WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/package.json
COPY server/package.json server/package.json
COPY shared/package.json shared/package.json
RUN npm ci
COPY . .

FROM base AS development
EXPOSE 5173
CMD ["npm", "run", "dev", "--workspace", "client", "--", "--host", "0.0.0.0"]

FROM base AS builder
RUN npm run build

FROM nginx:1.29-alpine AS production
COPY --from=builder /app/client/dist /usr/share/nginx/html
EXPOSE 80
