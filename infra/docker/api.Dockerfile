# syntax=docker/dockerfile:1.7
# CosmosPos API — multi-stage image. Build context: repository root.
#   docker build -f infra/docker/api.Dockerfile -t cosmospos-api .

ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/config/package.json packages/config/
COPY packages/shared/package.json packages/shared/
COPY packages/types/package.json packages/types/
COPY packages/ui/package.json packages/ui/
COPY packages/validation/package.json packages/validation/
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY packages packages
COPY apps/api apps/api
RUN npm run build:packages \
 && npm run build -w @cosmospos/api

# Migration job image: has the Prisma CLI (dev dependency) and migrations.
FROM build AS migrate
WORKDIR /repo/apps/api
CMD ["npx", "prisma", "migrate", "deploy"]

FROM build AS prune
RUN npm prune --omit=dev

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=prune --chown=node:node /repo/node_modules node_modules
COPY --from=prune --chown=node:node /repo/package.json package.json
COPY --from=prune --chown=node:node /repo/packages/types/package.json packages/types/package.json
COPY --from=prune --chown=node:node /repo/packages/types/dist packages/types/dist
COPY --from=prune --chown=node:node /repo/packages/shared/package.json packages/shared/package.json
COPY --from=prune --chown=node:node /repo/packages/shared/dist packages/shared/dist
COPY --from=prune --chown=node:node /repo/packages/validation/package.json packages/validation/package.json
COPY --from=prune --chown=node:node /repo/packages/validation/dist packages/validation/dist
COPY --from=prune --chown=node:node /repo/apps/api/package.json apps/api/package.json
COPY --from=prune --chown=node:node /repo/apps/api/dist apps/api/dist
USER node
WORKDIR /repo/apps/api
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
