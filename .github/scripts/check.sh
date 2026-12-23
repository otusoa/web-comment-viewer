#!/usr/bin/env bash
set -euo pipefail

# 本番と同じビルド成果物を使い、テストと負荷生成コードだけを追加する。
root=$(pwd)
if [[ ${OSTYPE:-} == msys* ]]; then
  root=$(pwd -W)
  export MSYS_NO_PATHCONV=1
fi

check_build() {
  docker run --rm --init --network none \
    -v "$root/tests:/app/tests:ro" \
    -v "$root/tools/danbench:/app/tools/danbench:ro" \
    danbench:ci-build pnpm "$@"
}

check_runtime() {
  docker build -t danbench:ci-runtime .
  # 一時的な認証情報を使用し、ホストにはポートを公開しない。
  container=$(docker run -d --init --network none \
    -e ADMIN_USERNAME=tester -e "ADMIN_PASSWORD=$(openssl rand -hex 24)" \
    -e BETTER_AUTH_URL=http://127.0.0.1:3000 -e "BETTER_AUTH_SECRET=$(openssl rand -hex 32)" \
    -e "VENUE_ENCRYPTION_KEY=$(openssl rand -hex 32)" danbench:ci-runtime)
  trap 'docker rm -f "$container" >/dev/null' EXIT
  for _ in {1..30}; do
    if docker exec "$container" node -e '
      fetch("http://127.0.0.1:3000/api/health", { signal: AbortSignal.timeout(1000) })
        .then(async r => { if (!r.ok || (await r.json()).status !== "ok") process.exit(1) })
        .catch(() => process.exit(1))
    '; then
      docker exec "$container" sh -ec 'test "$(id -u)" -ne 0 && test ! -e /usr/local/bin/k6 && test ! -e /app/tools/danbench'
      return
    fi
    [[ $(docker inspect -f '{{.State.Running}}' "$container") == true ]] || break
    sleep 1
  done
  docker logs "$container"
  return 1
}

bench() {
  mkdir -p tools/danbench/reports
  docker run --rm --init --network none --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$root/tools/danbench/reports:/app/tools/danbench/reports" danbench:ci "$@"
}

case "${1:-}" in
  typecheck) check_build typecheck ;;
  test) check_build exec vitest run ;;
  runtime) check_runtime ;;
  bench)
    bench smoke --duration 5s
    bench rate-limit --users 5
    bench reconnect --users 10 --duration 5s
    bench burst --users 100 --duration 5s
    ;;
  burst) bench burst --users 1000 --duration 30s ;;
  *) echo 'check.sh typecheck|test|runtime|bench|burst' >&2; exit 2 ;;
esac
