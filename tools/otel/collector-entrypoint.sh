#!/bin/sh
set -eu
umask 077

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

wal_path=/var/lib/otelcol/wal
if [ -n "${RAILWAY_ENVIRONMENT_ID:-}" ]; then
  [ "${RAILWAY_VOLUME_MOUNT_PATH:-}" = /var/lib/otelcol ] && mountpoint -q /var/lib/otelcol \
    || fail 'Collector専用Volumeを /var/lib/otelcol に接続してください'
fi
[ ! -L "$wal_path" ] || fail 'WALディレクトリにシンボリックリンクは使えません'
[ "${CPLT_WAL_PATH:-$wal_path}" = "$wal_path" ] || fail 'WALパスは /var/lib/otelcol/wal を指定してください'

# 既存WALファイルは変更せず、専用ディレクトリだけを初期化する。
mkdir -p "$wal_path"
if [ "$(id -u)" = 0 ]; then
  chown 10001:10001 "$wal_path"
  chmod 0700 "$wal_path"
fi

# 旧Composeの環境変数も受け付け、認証用ファイル指定を維持する。
export CPLT_COLLECTOR_EXPORT_ENDPOINT="${CPLT_COLLECTOR_EXPORT_ENDPOINT:-${GRAFANA_CLOUD_OTLP_ENDPOINT:-}}"
export CPLT_COLLECTOR_EXPORT_USERNAME="${CPLT_COLLECTOR_EXPORT_USERNAME:-${GRAFANA_CLOUD_INSTANCE_ID:-}}"
export CPLT_COLLECTOR_EXPORT_PASSWORD="${CPLT_COLLECTOR_EXPORT_PASSWORD:-${GRAFANA_CLOUD_API_KEY:-}}"
export CPLT_COLLECTOR_EXPORT_PASSWORD_FILE="${CPLT_COLLECTOR_EXPORT_PASSWORD_FILE:-${GRAFANA_CLOUD_API_KEY_FILE:-}}"
case "$CPLT_COLLECTOR_EXPORT_ENDPOINT" in
  http://?*|https://?*) ;;
  *) fail 'CPLT_COLLECTOR_EXPORT_ENDPOINT にOTLP/HTTPのベースURLを指定してください' ;;
esac

if [ -n "${CPLT_OTLP_HTPASSWD:-}" ] || [ -n "${CPLT_OTLP_HTPASSWD_FILE:-}" ]; then
  [ -z "${CPLT_COLLECTOR_RECEIVER_PASSWORD:-}" ] \
    || fail '受信認証はユーザー名・パスワードかhtpasswd指定のどちらかにしてください'
else
  [ -n "${CPLT_COLLECTOR_RECEIVER_USERNAME:-}" ] && [ -n "${CPLT_COLLECTOR_RECEIVER_PASSWORD:-}" ] \
    || fail 'CPLT_COLLECTOR_RECEIVER_USERNAME と CPLT_COLLECTOR_RECEIVER_PASSWORD を設定してください'
  case "$CPLT_COLLECTOR_RECEIVER_USERNAME" in
    *[!a-zA-Z0-9_.-]*) fail '受信ユーザー名は英数字と _ . - で指定してください' ;;
  esac
  # htpasswdは改行で入力を区切り、bcryptは72バイトまでを扱う。
  receiver_bytes=$(printf '%s' "$CPLT_COLLECTOR_RECEIVER_PASSWORD" | wc -c)
  [ "$receiver_bytes" -le 72 ] || fail '受信パスワードはUTF-8で72バイト以内にしてください'
  case "$CPLT_COLLECTOR_RECEIVER_PASSWORD" in
    *"
"*|*"$(printf '\r')"*) fail '受信パスワードに改行は使えません' ;;
  esac
  # パスワードをコマンド引数や永続Volumeへ書き出さない。
  CPLT_OTLP_HTPASSWD=$(printf '%s\n' "$CPLT_COLLECTOR_RECEIVER_PASSWORD" \
    | htpasswd -niBC 10 "$CPLT_COLLECTOR_RECEIVER_USERNAME")
  export CPLT_OTLP_HTPASSWD
fi
unset CPLT_COLLECTOR_RECEIVER_PASSWORD

set -- --config=/etc/otelcol-contrib/collector.yaml
case "${CPLT_COLLECTOR_EXPORT_AUTH:-basic}" in
  basic)
    [ -n "$CPLT_COLLECTOR_EXPORT_USERNAME" ] \
      && { [ -n "$CPLT_COLLECTOR_EXPORT_PASSWORD" ] || [ -n "$CPLT_COLLECTOR_EXPORT_PASSWORD_FILE" ]; } \
      || fail '下流Basic認証のユーザー名とパスワードを設定してください'
    [ -z "${CPLT_COLLECTOR_EXPORT_HEADERS:-}" ] || fail 'Basic認証と任意ヘッダーは併用できません'
    set -- "$@" --config=/etc/otelcol-contrib/collector-basic.yaml
    ;;
  headers)
    [ -n "${CPLT_COLLECTOR_EXPORT_HEADERS:-}" ] || fail '下流の認証ヘッダーを設定してください'
    set -- "$@" --config=/etc/otelcol-contrib/collector-headers.yaml
    ;;
  none) ;;
  *) fail 'CPLT_COLLECTOR_EXPORT_AUTH は basic / headers / none から選んでください' ;;
esac

# CollectorをPID 1として非rootで起動し、停止シグナルを直接届ける。
if [ "$(id -u)" = 0 ]; then
  exec setpriv --reuid=10001 --regid=10001 --clear-groups \
    --inh-caps=-all --ambient-caps=-all --bounding-set=-all --no-new-privs \
    /otelcol-contrib "$@"
fi
exec /otelcol-contrib "$@"
