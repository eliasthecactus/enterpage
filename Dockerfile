# syntax=docker/dockerfile:1

# ---------- build ----------
FROM node:25-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# ---------- runtime ----------
FROM node:25-alpine
# Security patches of the base system at build time. The release workflow rebuilds weekly.
RUN apk upgrade --no-cache
ARG VERSION=dev
ENV ENTERPAGE_VERSION=$VERSION \
    NODE_ENV=production \
    PORT=8080 \
    WEB_DIR=/app/dist/web \
    DATA_DIR=/data
WORKDIR /app

COPY --from=build --chown=node:node /app/package.json /app/LICENSE /app/THIRD_PARTY_NOTICES.md ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist

RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1

CMD ["node", "dist/server/src/index.js"]
