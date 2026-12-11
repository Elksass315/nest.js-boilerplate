# syntax=docker/dockerfile:1.11
ARG NODE_IMAGE=node:24.19.0-bookworm-slim@sha256:3638d9a6fe4030bd716be989438248074489337ba3275657f93595428be4fc03

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.21.0 --activate

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

FROM base AS development
ENV NODE_ENV=development
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
RUN mkdir -p /app/storage/files \
    && chown -R node:node /app
USER node
EXPOSE 3000
CMD ["pnpm", "start:dev"]

FROM base AS build
ENV NODE_ENV=production
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
RUN pnpm build

FROM base AS production-dependencies
ENV NODE_ENV=production
ENV HUSKY=0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --prod --frozen-lockfile --ignore-scripts \
    && pnpm rebuild argon2 sharp

FROM ${NODE_IMAGE} AS runtime
ARG MIGRATION_COMPATIBILITY=expand-contract-v1
ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app
LABEL org.opencontainers.image.migration-compatibility=$MIGRATION_COMPATIBILITY
# CI passes the build date so this layer is rebuilt daily instead of being served from the
# build cache with stale packages. Local builds keep the default and stay cached.
ARG SECURITY_UPDATES_DATE=unset
RUN echo "Debian security updates as of ${SECURITY_UPDATES_DATE}" \
    && apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
        /usr/local/bin/pnpm /usr/local/bin/pnpx /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/deployment/migration-compatibility.json ./deployment/migration-compatibility.json
USER node
EXPOSE 3000
CMD ["node", "--enable-source-maps", "dist/apps/api/main.js"]
