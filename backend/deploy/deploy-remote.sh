#!/usr/bin/env bash
# Runs on the deployment host (invoked over SSH by .github/workflows/deploy.yml).
# Usage: deploy-remote.sh <commit-sha> <image-tarball-path>
set -euo pipefail

sha="${1:?usage: deploy-remote.sh <commit-sha> <image-tarball>}"
tarball="${2:?usage: deploy-remote.sh <commit-sha> <image-tarball>}"

repo_dir="${Q_REPO_DIR:-/opt/q}"
compose_env="${Q_COMPOSE_ENV:-/etc/q/deploy.env}"
compose_file="${Q_COMPOSE_FILE:-$repo_dir/current/deploy/compose.yaml}"
health_url="${Q_HEALTH_URL:-http://127.0.0.1:18787/health}"

if [ ! -f "$tarball" ]; then
  echo "missing image tarball: $tarball" >&2
  exit 1
fi

docker load --input "$tarball"
rm -f "$tarball"

docker tag "q-api:$sha" "q-api:$sha"

prev="$(readlink -f "$repo_dir/current" 2>/dev/null || true)"

compose() {
  Q_RELEASE="$sha" docker compose --env-file "$compose_env" -f "$compose_file" -p q "$@"
}

ln -sfn "$repo_dir/releases/$sha" "$repo_dir/current"
compose up -d --remove-orphans

healthy=0
for _ in $(seq 1 45); do
  if curl -fsS --max-time 3 "$health_url" >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 2
done

if [ "$healthy" = "1" ]; then
  echo "deployed $sha"
  docker compose --env-file "$compose_env" -f "$compose_file" -p q ps
  exit 0
fi

echo "health check failed for $sha; rolling back" >&2
docker compose --env-file "$compose_env" -f "$compose_file" -p q ps >&2 || true
docker compose --env-file "$compose_env" -f "$compose_file" -p q logs --tail 60 api >&2 || true
if [ -n "$prev" ] && [ -d "$prev" ]; then
  ln -sfn "$prev" "$repo_dir/current"
  Q_RELEASE="$(basename "$prev")" docker compose --env-file "$compose_env" -f "$compose_file" -p q up -d --remove-orphans || true
fi
exit 1
