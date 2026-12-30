FROM alpine:3.25 AS wal
RUN mkdir -p /seed/wal && chown 10001:10001 /seed/wal && chmod 0700 /seed/wal

FROM otel/opentelemetry-collector-contrib:0.167.0
# 名前付きVolumeの初回マウント時に、権限設定済みのwalディレクトリをコピーする。
COPY --from=wal /seed/ /var/lib/otelcol/
COPY collector-phase1d.yaml /etc/otelcol-contrib/config.yaml
ENV GOMEMLIMIT=192MiB
USER 10001:10001
