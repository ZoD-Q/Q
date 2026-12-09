#!/usr/bin/env bash
# Runs on the deployment host (invoked over SSH by .github/workflows/deploy.yml).
# Usage: deploy-remote.sh <commit-sha> <release-tarball>
# Only the compiled release archive crosses the network; the image is built here
# from base images already present on the host (cross-border uplink is ~25 KB/s).
set -euo pipefail

sha="${1:?usage: deploy-remote.sh <commit-sha> <release-tarball>}"
tarball="${2:?usage: deploy-remote.sh <commit-sha> <release-tarball>}"

repo_dir="${Q_REPO_DIR:-/opt/q}"
compose_env="${Q_COMPOSE_ENV:-/etc/q/deploy.env}"
compose_file="${Q_COMPOSE_FILE:-$repo_dir/current/deploy/compose.yaml}"
health_url="${Q_HEALTH_URL:-http://127.0.0.1:18787/health}"
runtime_base="${Q_RUNTIME_BASE:-postgres:18-bookworm}"
probe_base="${Q_PROBE_BASE:-nginx:stable-alpine}"

[ -f "$tarball" ] || { echo "missing release tarball: $tarball" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar -xzf "$tarball" -C "$work"
binary=$(find "$work" -name xiaoq-backend -type f | head -1)
[ -n "$binary" ] || { echo "release archive lacks xiaoq-backend" >&2; exit 1; }

install -d -m 0755 "$repo_dir/releases/$sha/deploy/artifact"
install -m 0555 "$binary" "$repo_dir/releases/$sha/deploy/artifact/xiaoq-backend"

docker build \
  --build-arg "RUNTIME_BASE=$runtime_base" \
  --build-arg "PROBE_BASE=$probe_base" \
  --tag "q-api:$sha" \
  "$repo_dir/releases/$sha/deploy"
rm -f "$tarball"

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
  compose ps
  exit 0
fi

echo "health check failed for $sha; rolling back" >&2
compose ps >&2 || true
compose logs --tail 60 api >&2 || true
if [ -n "$prev" ] && [ -d "$prev" ]; then
  ln -sfn "$prev" "$repo_dir/current"
  Q_RELEASE="$(basename "$prev")" docker compose --env-file "$compose_env" -f "$compose_file" -p q up -d --remove-orphans || true
fi
exit 1
