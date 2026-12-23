FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install -g pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY apps/web apps/web
COPY package.json LICENSE* LICENCE* NOTICE* COPYING* COPYRIGHT* ./
RUN pnpm build

FROM node:24-bookworm-slim AS danbench
WORKDIR /app
COPY --from=grafana/k6:2.4.0 /usr/bin/k6 /usr/local/bin/k6
COPY --from=build /app/apps/server/.output ./apps/server/.output
COPY --from=build /app/apps/server/db/migrations ./apps/server/db/migrations
COPY tools/danbench/*.mts tools/danbench/scenario.ts ./tools/danbench/
RUN mkdir tools/danbench/reports && chown node:node tools/danbench/reports
USER node
ENTRYPOINT ["node", "tools/danbench/index.mts", "server"]

FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY --from=build /app/apps/server/.output ./.output
COPY --from=build /app/apps/server/db/migrations ./db/migrations
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATABASE_URL=file:/data/cp-lt.sqlite
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
