FROM cplt:bounded-build AS fixture
COPY tools/otel-poc/nitro-load-route.fixture /app/apps/server/routes/api/otel-poc-load.get.ts
RUN pnpm server:build

FROM cplt:bounded-logging
COPY --from=fixture /app/apps/server/.output /app/.output
