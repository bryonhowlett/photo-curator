#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo ""
echo "================================================"
echo "  Photo Curator"
echo "================================================"
echo ""

# ── Resolve Python (prefer local .venv, fall back to system python/python3) ───
if [ -f "$SCRIPT_DIR/.venv/Scripts/python.exe" ]; then
  PYTHON="$SCRIPT_DIR/.venv/Scripts/python.exe"   # Windows venv
elif [ -f "$SCRIPT_DIR/.venv/bin/python" ]; then
  PYTHON="$SCRIPT_DIR/.venv/bin/python"            # Unix venv
elif command -v python3 &>/dev/null; then
  PYTHON="python3"
else
  PYTHON="python"
fi
echo "Using Python: $PYTHON"

# ── Backend setup ─────────────────────────────────────────────────────────────
echo "[1/3] Installing Python dependencies…"
cd "$SCRIPT_DIR/backend"
"$PYTHON" -m pip install -r requirements.txt --quiet

# ── Frontend setup ────────────────────────────────────────────────────────────
echo "[2/3] Installing Node dependencies…"
cd "$SCRIPT_DIR/frontend"
npm install --silent

# ── Launch both servers ───────────────────────────────────────────────────────
echo "[3/3] Starting servers…"
echo ""

cd "$SCRIPT_DIR/backend"
"$PYTHON" -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload &
BACKEND_PID=$!

cd "$SCRIPT_DIR/frontend"
npm run dev &
FRONTEND_PID=$!

echo ""
echo "================================================"
echo "  Backend  →  http://localhost:8000"
echo "  Frontend →  http://localhost:5173"
echo "================================================"
echo ""
echo "Press Ctrl+C to stop both servers."
echo ""

cleanup() {
    echo ""
    echo "Stopping servers…"
    kill "$BACKEND_PID" "$FRONTEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" "$FRONTEND_PID" 2>/dev/null || true
    echo "Done."
    exit 0
}

trap cleanup INT TERM
wait
