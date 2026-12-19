FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install -g pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
RUN pnpm --filter server... install --frozen-lockfile && pnpm server:build

FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY --from=build /app/apps/server/.output ./.output
COPY --from=build /app/apps/server/db/migrations ./db/migrations
USER node
ENV DATABASE_URL=file:/data/cp-lt.sqlite
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
