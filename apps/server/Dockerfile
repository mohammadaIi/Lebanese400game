# The game server (D59: Render's free plan; any Docker host works).
#   docker build -f apps/server/Dockerfile -t lebanese400-server .
#   docker run -p 8080:8080 -e DATABASE_URL=… -e JWT_SECRET=… -e NODE_ENV=production lebanese400-server
# Built from the repository's root: the server bundles the shared packages (engine, shared, client texts).

FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY packages/engine/package.json packages/engine/
COPY packages/shared/package.json packages/shared/
COPY packages/client/package.json packages/client/
RUN pnpm install --frozen-lockfile --filter @l400/server...
COPY packages packages
COPY apps/server apps/server
RUN pnpm --filter @l400/server build

# Run time: the bundle, the database migrations, and only the server's own libraries.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY packages/engine/package.json packages/engine/
COPY packages/shared/package.json packages/shared/
COPY packages/client/package.json packages/client/
RUN pnpm install --frozen-lockfile --prod --filter @l400/server --ignore-scripts && pnpm store prune
COPY --from=build /app/apps/server/dist apps/server/dist
COPY apps/server/drizzle apps/server/drizzle
WORKDIR /app/apps/server
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
