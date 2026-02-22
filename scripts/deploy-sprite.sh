#!/usr/bin/env bash
set -euo pipefail

SPRITE_NAME="${1:-baito-research}"
SPRITE_ORG="${SPRITE_ORG:-lukas-stockburger}"
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

# Load .env if present
if [ -f "$PROJECT_DIR/.env" ]; then
  set -a; source "$PROJECT_DIR/.env"; set +a
  SPRITE_NAME="${SPRITE_NAME:-baito-research}"
fi

echo "==> Deploying to Sprite: $SPRITE_NAME (org: $SPRITE_ORG)"

sprite use -o "$SPRITE_ORG" "$SPRITE_NAME"

# Upload server source + agents + skills
echo "==> Uploading files..."
sprite exec -file "$PROJECT_DIR/apps/api/src/server.ts:/app/baito-team/apps/api/src/server.ts" bash -c "echo '  server.ts'"
sprite exec -file "$PROJECT_DIR/apps/api/src/runner.ts:/app/baito-team/apps/api/src/runner.ts" bash -c "echo '  runner.ts'"
sprite exec -file "$PROJECT_DIR/apps/api/public/index.html:/app/baito-team/apps/api/public/index.html" bash -c "echo '  index.html'"
sprite exec -file "$PROJECT_DIR/.claude/settings.json:/app/baito-team/.claude/settings.json" bash -c "echo '  settings.json'"
sprite exec bash -c "mkdir -p /app/baito-team/.claude/agents /app/baito-team/.claude/skills/research-org-v2 /app/baito-team/.claude/skills/research-org-team /app/baito-team/.claude/skills/test-team /app/baito-team/.claude/skills/test-subagent"
sprite exec -file "$PROJECT_DIR/.claude/agents/web-researcher.md:/app/baito-team/.claude/agents/web-researcher.md" bash -c "echo '  agents/web-researcher.md'"
sprite exec -file "$PROJECT_DIR/.claude/agents/impact-analyst.md:/app/baito-team/.claude/agents/impact-analyst.md" bash -c "echo '  agents/impact-analyst.md'"
sprite exec -file "$PROJECT_DIR/.claude/agents/impact-challenger.md:/app/baito-team/.claude/agents/impact-challenger.md" bash -c "echo '  agents/impact-challenger.md'"
sprite exec -file "$PROJECT_DIR/.claude/agents/company-profiler.md:/app/baito-team/.claude/agents/company-profiler.md" bash -c "echo '  agents/company-profiler.md'"
sprite exec -file "$PROJECT_DIR/.claude/agents/careers-scout.md:/app/baito-team/.claude/agents/careers-scout.md" bash -c "echo '  agents/careers-scout.md'"
sprite exec -file "$PROJECT_DIR/.claude/agents/test-finder.md:/app/baito-team/.claude/agents/test-finder.md" bash -c "echo '  agents/test-finder.md'"
sprite exec -file "$PROJECT_DIR/.claude/agents/test-checker.md:/app/baito-team/.claude/agents/test-checker.md" bash -c "echo '  agents/test-checker.md'"
sprite exec -file "$PROJECT_DIR/.claude/skills/research-org-v2/SKILL.md:/app/baito-team/.claude/skills/research-org-v2/SKILL.md" bash -c "echo '  skills/research-org-v2/SKILL.md'"
sprite exec -file "$PROJECT_DIR/.claude/skills/research-org-team/SKILL.md:/app/baito-team/.claude/skills/research-org-team/SKILL.md" bash -c "echo '  skills/research-org-team/SKILL.md'"
sprite exec -file "$PROJECT_DIR/.claude/skills/test-team/SKILL.md:/app/baito-team/.claude/skills/test-team/SKILL.md" bash -c "echo '  skills/test-team/SKILL.md'"
sprite exec -file "$PROJECT_DIR/.claude/skills/test-subagent/SKILL.md:/app/baito-team/.claude/skills/test-subagent/SKILL.md" bash -c "echo '  skills/test-subagent/SKILL.md'"

# Check if package.json changed and re-install if needed
LOCAL_PKG_HASH=$(md5 -q "$PROJECT_DIR/apps/api/package.json" 2>/dev/null || md5sum "$PROJECT_DIR/apps/api/package.json" | cut -d' ' -f1)
REMOTE_PKG_HASH=$(sprite exec bash -c "md5sum /app/baito-team/apps/api/package.json 2>/dev/null | cut -d' ' -f1 || echo none")
if [ "$LOCAL_PKG_HASH" != "$REMOTE_PKG_HASH" ]; then
  echo "==> package.json changed, re-installing dependencies..."
  sprite exec -file "$PROJECT_DIR/apps/api/package.json:/app/baito-team/apps/api/package.json" bash -c "echo '  package.json'"
  sprite exec bash -c "cd /app/baito-team/apps/api && npm install"
fi

# Push ANTHROPIC_API_KEY if set locally
if [ -n "${ANTHROPIC_API_KEY:-}" ]; then
  echo "==> Updating ANTHROPIC_API_KEY on Sprite..."
  sprite exec bash -c "grep -q ANTHROPIC_API_KEY /etc/environment 2>/dev/null && sed -i 's|^ANTHROPIC_API_KEY=.*|ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}|' /etc/environment || echo 'ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}' >> /etc/environment"
fi

# Rebuild
echo "==> Building..."
sprite exec bash -c "cd /app/baito-team/apps/api && npx tsc"

# Restart the service (source /etc/environment for API keys, use absolute node path)
NODE_BIN="/.sprite/languages/node/nvm/versions/node/v22.20.0/bin/node"
NODE_BIN_DIR="/.sprite/languages/node/nvm/versions/node/v22.20.0/bin"
echo "==> Stopping old server..."
sprite exec bash -c 'for pid in $(pgrep -f "node.*dist/server" | grep -v $$); do kill $pid 2>/dev/null; done; echo "  stopped"'
sleep 2

echo "==> Starting server..."
sprite exec bash -c "source /etc/environment && export ANTHROPIC_API_KEY && export PATH=\"/home/sprite/.local/bin:$NODE_BIN_DIR:\$PATH\" && cd /app/baito-team/apps/api && setsid $NODE_BIN dist/server.js > /tmp/server.log 2>&1 &"
sleep 3

echo "==> Verifying..."
sprite exec bash -c "curl -sf http://localhost:8080/reports > /dev/null && echo '==> Server restarted successfully!' || (echo '==> WARNING: Server may not have started:' && cat /tmp/server.log)"
