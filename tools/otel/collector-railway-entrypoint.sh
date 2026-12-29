#!/bin/sh
set -eu
umask 077

volume_path=/var/lib/otelcol
wal_path=$volume_path/wal

if [ "${RAILWAY_VOLUME_MOUNT_PATH:-}" != "$volume_path" ] || ! mountpoint -q "$volume_path"; then
  printf '%s\n' 'Collectorの専用WAL Volumeがマウントされていません' >&2
  exit 1
fi

if [ "${CPLT_WAL_PATH:-$wal_path}" != "$wal_path" ] || [ -L "$wal_path" ]; then
  printf '%s\n' 'CollectorのWALパスが専用ディレクトリと一致しません' >&2
  exit 1
fi

: "${PHASE1D_CONFIG:?PHASE1D_CONFIGが設定されていません}"

# 新規Volumeだけを初期化できるよう、既存WALファイルには触れない
mkdir -p "$wal_path"
chown 10001:10001 "$wal_path"
chmod 0700 "$wal_path"

if [ -n "${CPLT_PHASE1D_GRAFANA_TOKEN:-}" ]; then
  export GRAFANA_CLOUD_API_KEY="$CPLT_PHASE1D_GRAFANA_TOKEN"
  unset CPLT_PHASE1D_GRAFANA_TOKEN
fi

# CollectorをPID 1に置き換え、停止シグナルを直接受け取らせる
exec setpriv --reuid=10001 --regid=10001 --clear-groups \
  --inh-caps=-all --ambient-caps=-all --bounding-set=-all --no-new-privs \
  /otelcol-contrib --config=env:PHASE1D_CONFIG
