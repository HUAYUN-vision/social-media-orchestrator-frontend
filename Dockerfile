# syntax=docker/dockerfile:1

# Node 22 — как в .nvmrc (engines >= 22.13).
FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json ./
# prepare вызывает husky; без .git он только пишет предупреждение, но в образе хуки не нужны.
ENV HUSKY=0
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
WORKDIR /app
# npm в runtime не нужен — удаляем, чтобы уменьшить поверхность атаки и находки Trivy.
RUN apk add --no-cache tini libc6-compat \
  && apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn*
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/.next/asset-hashes.json ./.next/asset-hashes.json
# Иконки читаются с диска от cwd, а не из бандла.
COPY --from=build --chown=node:node /app/src/shared/assets ./src/shared/assets
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
# Docker задаёт HOSTNAME=имя контейнера и перекрывает ENV. Standalone-сервер
# слушает process.env.HOSTNAME; без 0.0.0.0 healthcheck на 127.0.0.1 не доходит.
CMD ["sh", "-c", "HOSTNAME=0.0.0.0 exec node server.js"]
