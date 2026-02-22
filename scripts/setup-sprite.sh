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

echo "==> Setting up Sprite: $SPRITE_NAME (org: $SPRITE_ORG)"
echo "    Project dir: $PROJECT_DIR"

# Create sprite if it doesn't exist
if sprite list -o "$SPRITE_ORG" | grep -q "${SPRITE_NAME}"; then
  echo "==> Sprite '$SPRITE_NAME' already exists"
else
  echo "==> Creating sprite '$SPRITE_NAME'..."
  sprite create -o "$SPRITE_ORG" "$SPRITE_NAME"
fi

sprite use -o "$SPRITE_ORG" "$SPRITE_NAME"

# Verify Claude Code is available (pre-installed on Sprites)
echo "==> Checking Claude Code..."
sprite exec bash -c "claude --version" || {
  echo "==> Installing Claude Code..."
  sprite exec bash -c "npm install -g @anthropic-ai/claude-code"
}

# Create project directory on sprite
echo "==> Setting up project directory..."
sprite exec bash -c "mkdir -p /app/baito-team/apps/api/src /app/baito-team/apps/api/public /app/baito-team/.claude/agents /app/baito-team/.claude/skills/research-org-v2 /app/baito-team/.claude/skills/research-org-team"

# Upload the project files
echo "==> Uploading project files..."

sprite exec -file "$PROJECT_DIR/apps/api/package.json:/app/baito-team/apps/api/package.json" bash -c "echo 'uploaded apps/api/package.json'"
sprite exec -file "$PROJECT_DIR/apps/api/tsconfig.json:/app/baito-team/apps/api/tsconfig.json" bash -c "echo 'uploaded apps/api/tsconfig.json'"
sprite exec -file "$PROJECT_DIR/apps/api/src/server.ts:/app/baito-team/apps/api/src/server.ts" bash -c "echo 'uploaded apps/api/src/server.ts'"
sprite exec -file "$PROJECT_DIR/apps/api/src/runner.ts:/app/baito-team/apps/api/src/runner.ts" bash -c "echo 'uploaded apps/api/src/runner.ts'"
sprite exec -file "$PROJECT_DIR/apps/api/public/index.html:/app/baito-team/apps/api/public/index.html" bash -c "echo 'uploaded apps/api/public/index.html'"

# Upload Claude settings + agents + skills
sprite exec -file "$PROJECT_DIR/.claude/settings.json:/app/baito-team/.claude/settings.json" bash -c "echo 'uploaded .claude/settings.json'"
sprite exec -file "$PROJECT_DIR/.claude/agents/web-researcher.md:/app/baito-team/.claude/agents/web-researcher.md" bash -c "echo 'uploaded agents/web-researcher.md'"
sprite exec -file "$PROJECT_DIR/.claude/agents/impact-analyst.md:/app/baito-team/.claude/agents/impact-analyst.md" bash -c "echo 'uploaded agents/impact-analyst.md'"
sprite exec -file "$PROJECT_DIR/.claude/agents/impact-challenger.md:/app/baito-team/.claude/agents/impact-challenger.md" bash -c "echo 'uploaded agents/impact-challenger.md'"
sprite exec -file "$PROJECT_DIR/.claude/agents/company-profiler.md:/app/baito-team/.claude/agents/company-profiler.md" bash -c "echo 'uploaded agents/company-profiler.md'"
sprite exec -file "$PROJECT_DIR/.claude/agents/careers-scout.md:/app/baito-team/.claude/agents/careers-scout.md" bash -c "echo 'uploaded agents/careers-scout.md'"
sprite exec -file "$PROJECT_DIR/.claude/skills/research-org-v2/SKILL.md:/app/baito-team/.claude/skills/research-org-v2/SKILL.md" bash -c "echo 'uploaded skills/research-org-v2/SKILL.md'"
sprite exec -file "$PROJECT_DIR/.claude/skills/research-org-team/SKILL.md:/app/baito-team/.claude/skills/research-org-team/SKILL.md" bash -c "echo 'uploaded skills/research-org-team/SKILL.md'"

# Install dependencies and build
echo "==> Installing dependencies..."
sprite exec bash -c "cd /app/baito-team/apps/api && npm install"

echo "==> Building API server..."
sprite exec bash -c "cd /app/baito-team/apps/api && npx tsc"

# Push ANTHROPIC_API_KEY if set locally
if [ -n "${ANTHROPIC_API_KEY:-}" ]; then
  echo "==> Setting ANTHROPIC_API_KEY on Sprite..."
  sprite exec bash -c "grep -q ANTHROPIC_API_KEY /etc/environment 2>/dev/null && sed -i 's|^ANTHROPIC_API_KEY=.*|ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}|' /etc/environment || echo 'ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}' >> /etc/environment"
  sprite exec bash -c "source /etc/environment"
fi

# Make URL public
echo "==> Making Sprite URL public..."
sprite url update --auth public 2>/dev/null || true

# Create start script (service env has minimal PATH, so use absolute paths)
echo "==> Creating start script..."
NODE_PATH=$(sprite exec bash -c "which node")
SPRITE_PATH=$(sprite exec bash -c "echo \$PATH")
sprite exec bash -c "cat > /app/baito-team/start-server.sh << 'SCRIPT'
#!/bin/bash
source /etc/environment 2>/dev/null || true
export PATH=\"/home/sprite/.local/bin:/.sprite/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\"
cd /app/baito-team/apps/api
export PORT=8080
export PROJECT_DIR=/app/baito-team
exec /.sprite/bin/node dist/server.js
SCRIPT
chmod +x /app/baito-team/start-server.sh"

# Register as a Sprite service (auto-restarts on wake)
echo "==> Registering server as Sprite service..."
sprite exec bash -c "sprite-env services delete baito-server 2>/dev/null || true"
sprite exec bash -c "sprite-env services create baito-server --cmd /app/baito-team/start-server.sh --http-port 8080 --no-stream"
sleep 2

# Verify it's running (Sprite URL routes to port 8080)
sprite exec bash -c "curl -sf http://localhost:8080/reports > /dev/null && echo 'Server is running!' || echo 'WARNING: Server may not have started.'"

# Get and display the sprite URL
echo ""
echo "========================================="
SPRITE_URL=$(sprite url 2>/dev/null || echo "")
if [ -n "$SPRITE_URL" ]; then
  echo "  Sprite URL: $SPRITE_URL"
  echo ""
  echo "  To run the Next.js frontend locally:"
  echo "    NEXT_PUBLIC_SPRITE_URL=$SPRITE_URL bun dev"
else
  echo "  Could not retrieve Sprite URL."
  echo "  Run: sprite url"
  echo "  Then: NEXT_PUBLIC_SPRITE_URL=<url> bun dev"
fi
echo "========================================="
echo ""
echo "==> Setup complete!"
