#!/usr/bin/env bash
# Runs on the deployment host (invoked over SSH by .github/workflows/deploy.yml).
# Usage: GHCR_USER=<actor> bash deploy-remote.sh <commit-sha> <image-ref>
# The GHCR token is read from stdin, never from argv.
set -euo pipefail

sha="${1:?usage: deploy-remote.sh <commit-sha> <image-ref>}"
image="${2:?usage: deploy-remote.sh <commit-sha> <image-ref>}"

repo_dir="${Q_REPO_DIR:-/opt/q}"
compose_env="${Q_COMPOSE_ENV:-/etc/q/deploy.env}"
compose_file="${Q_COMPOSE_FILE:-$repo_dir/current/deploy/compose.yaml}"
health_url="${Q_HEALTH_URL:-http://127.0.0.1:18787/health}"

token=""
if [ ! -t 0 ]; then
  token="$(head -c 8192 || true)"
fi
if [ -n "$token" ]; then
  printf '%s' "$token" | docker login ghcr.io -u "${GHCR_USER:-github-actions}" --password-stdin >/dev/null
fi

docker pull "$image" >/dev/null
docker tag "$image" "q-api:$sha"

prev="$(readlink -f "$repo_dir/current" 2>/dev/null || true)"

compose() {
  Q_RELEASE="$sha" docker compose --env-file "$compose_env" -f "$compose_file" -p q "$@"
}

ln -sfn "$repo_dir/releases/$sha" "$repo_dir/current"
compose up -d --remove-orphans

healthy=0
for _ in $(seq 1 30); do
  if curl -fsS --max-time 3 "$health_url" >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 2
done

if [ "$healthy" = "1" ]; then
  docker logout ghcr.io >/dev/null 2>&1 || true
  echo "deployed $sha"
  exit 0
fi

echo "health check failed for $sha; rolling back" >&2
if [ -n "$prev" ] && [ -d "$prev" ]; then
  ln -sfn "$prev" "$repo_dir/current"
  Q_RELEASE="$(basename "$prev")" docker compose --env-file "$compose_env" -f "$compose_file" -p q up -d --remove-orphans || true
fi
exit 1
