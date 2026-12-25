#!/usr/bin/env bash
set -euo pipefail

# 本番と同じビルド成果物を使い、テストコードだけを追加する。
root=$(pwd)
if [[ ${OSTYPE:-} == msys* ]]; then
  root=$(pwd -W)
  export MSYS_NO_PATHCONV=1
fi

check_build() {
  docker run --rm --init --network none \
    -v "$root/tests:/app/tests:ro" \
    cp-lt:ci-build pnpm "$@"
}

verify_image() {
  local image=${1:?image is required}
  local platform=${2:-}
  local run_args=()
  if [[ -n "$platform" ]]; then
    run_args=(--platform "$platform")
  fi
  # 一時的な認証情報を使用し、ホストにはポートを公開しない。
  container=$(docker run -d --init --network none "${run_args[@]}" \
    -e ADMIN_USERNAME=tester -e "ADMIN_PASSWORD=$(openssl rand -hex 24)" \
    -e BETTER_AUTH_URL=http://127.0.0.1:3000 -e "BETTER_AUTH_SECRET=$(openssl rand -hex 32)" \
    -e "VENUE_ENCRYPTION_KEY=$(openssl rand -hex 32)" "$image")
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

check_runtime() {
  docker build -t cp-lt:ci-runtime .
  verify_image cp-lt:ci-runtime
}

case "${1:-}" in
  typecheck) check_build typecheck ;;
  test) check_build exec vitest run ;;
  runtime) check_runtime ;;
  verify-image) verify_image "${2:-}" "${3:-}" ;;
  *) echo 'check.sh typecheck|test|runtime|verify-image' >&2; exit 2 ;;
esac
