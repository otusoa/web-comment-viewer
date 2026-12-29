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
    -v "$root/tools/otel/validation:/app/tools/otel/validation:ro" \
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

check_compose() {
  docker build -t cp-lt:ci-runtime .
  compose_tmpdir=$(mktemp -d)
  compose_host_tmpdir=$compose_tmpdir
  if [[ ${OSTYPE:-} == msys* ]]; then
    compose_host_tmpdir=$(cygpath -w "$compose_tmpdir")
  fi
  compose_project="cp-lt-ci-$$"
  compose_test_tag="ci-compose-$$"
  compose_cmd=(env "CP_LT_IMAGE_TAG=$compose_test_tag" "CP_LT_PORT=127.0.0.1:18080" docker compose --project-directory "$compose_host_tmpdir" -f "$compose_host_tmpdir/compose.yaml" -p "$compose_project")

  cleanup_compose() {
    "${compose_cmd[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
    docker rmi "ghcr.io/otusoa/web-comment-viewer:$compose_test_tag" >/dev/null 2>&1 || true
    rm -rf "$compose_tmpdir"
  }
  trap cleanup_compose EXIT

  cp compose.yaml "$compose_tmpdir/compose.yaml"
  cat > "$compose_tmpdir/.env" <<EOF
CP_LT_IMAGE_TAG=$compose_test_tag
CP_LT_PORT=127.0.0.1:18080
ADMIN_USERNAME=tester
ADMIN_PASSWORD=$(openssl rand -hex 24)
BETTER_AUTH_URL=http://127.0.0.1:18080
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
VENUE_ENCRYPTION_KEY=$(openssl rand -hex 32)
DATABASE_URL=file:/data/cp-lt.sqlite
TURNSTILE_ENABLED=false
EOF

  docker tag cp-lt:ci-runtime "ghcr.io/otusoa/web-comment-viewer:$compose_test_tag"
  "${compose_cmd[@]}" config -q
  "${compose_cmd[@]}" up -d

  wait_healthy() {
    local cid status
    cid=$("${compose_cmd[@]}" ps -q cp-lt)
    for _ in {1..45}; do
      status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid")
      if [[ "$status" == "healthy" ]]; then
        return 0
      fi
      [[ $(docker inspect -f '{{.State.Running}}' "$cid") == true ]] || break
      sleep 1
    done
    "${compose_cmd[@]}" logs
    return 1
  }

  wait_healthy

  # SQLiteファイルの生成とテスト用レコードを書き込む
  "${compose_cmd[@]}" exec -T cp-lt node --input-type=module -e '
    import { DatabaseSync } from "node:sqlite";
    const db = new DatabaseSync("/data/cp-lt.sqlite");
    db.exec("CREATE TABLE IF NOT EXISTS _ci_persist_test (id INTEGER PRIMARY KEY, val TEXT)");
    db.prepare("INSERT OR REPLACE INTO _ci_persist_test (id, val) VALUES (1, ?)").run("persisted-ok");
    db.close();
  '

  # コンテナを削除・再作成してもVolume上のSQLiteレコードが残ることを確認する
  "${compose_cmd[@]}" up -d --force-recreate
  wait_healthy

  "${compose_cmd[@]}" exec -T cp-lt node --input-type=module -e '
    import { DatabaseSync } from "node:sqlite";
    const db = new DatabaseSync("/data/cp-lt.sqlite");
    const row = db.prepare("SELECT val FROM _ci_persist_test WHERE id = 1").get();
    db.exec("DROP TABLE IF EXISTS _ci_persist_test");
    db.close();
    if (row?.val !== "persisted-ok") process.exit(1);
  '
}

case "${1:-}" in
  typecheck) check_build typecheck ;;
  test) check_build exec vitest run ;;
  runtime) check_runtime ;;
  compose) check_compose ;;
  verify-image) verify_image "${2:-}" "${3:-}" ;;
  *) echo 'check.sh typecheck|test|runtime|compose|verify-image' >&2; exit 2 ;;
esac
