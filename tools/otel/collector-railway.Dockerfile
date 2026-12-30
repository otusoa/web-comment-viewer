FROM otel/opentelemetry-collector-contrib:0.167.0@sha256:f563e1c93442c64c14b6922c9ec92ef611b74af509987e17014e685d64f2b8d0 AS collector
FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e

RUN apk add --no-cache ca-certificates apache2-utils setpriv=2.40.4-r1
COPY --from=collector /otelcol-contrib /otelcol-contrib
COPY tools/otel/collector.yaml tools/otel/collector-basic.yaml tools/otel/collector-headers.yaml /etc/otelcol-contrib/
COPY --chmod=0755 tools/otel/collector-entrypoint.sh /usr/local/bin/collector-entrypoint
# Windowsのチェックアウトでもシェバンを解釈できるようにする
RUN sed -i 's/\r$//' /usr/local/bin/collector-entrypoint
ENV GOMEMLIMIT=192MiB
USER 0:0
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/collector-entrypoint"]
