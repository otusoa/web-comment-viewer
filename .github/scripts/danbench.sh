#!/usr/bin/env bash
set -euo pipefail

root=$(pwd)
if [[ ${OSTYPE:-} == msys* ]]; then
  root=$(pwd -W)
  export MSYS_NO_PATHCONV=1
fi

bench() {
  mkdir -p tools/danbench/reports
  docker run --rm --init --network none --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$root/tools/danbench/reports:/app/tools/danbench/reports" danbench:ci "$@"
}

case "${1:-}" in
  typecheck)
    docker build --target build -t danbench:ci-build .
    docker run --rm --network none -v "$root/tools/danbench:/app/tools/danbench:ro" danbench:ci-build pnpm exec tsc -p tools/danbench
    ;;
  bench)
    bench smoke --duration 5s
    bench rate-limit --users 5
    bench reconnect --users 10 --duration 5s
    bench burst --users 100 --duration 5s
    ;;
  burst) bench burst --users 1000 --duration 30s ;;
  *) echo 'danbench.sh typecheck|bench|burst' >&2; exit 2 ;;
esac
