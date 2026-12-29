FROM busybox:1.37.0-musl AS health
FROM otel/opentelemetry-collector-contrib:0.140.0
USER 0:0
COPY --from=health /bin/busybox /bin/busybox
COPY collector-portable.yaml /etc/otelcol-contrib/config.yaml
HEALTHCHECK --interval=5s --timeout=3s --start-period=5s --retries=3 \
  CMD ["/bin/busybox", "sh", "-c", "exec /bin/busybox wget -q -T 2 -O /dev/null http://127.0.0.1:${PORT:-13133}/health"]
