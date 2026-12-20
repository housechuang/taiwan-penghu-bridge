#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
python3 -m venv .venv
.venv/bin/python -c "import playwright,PIL" 2>/dev/null || .venv/bin/python -m pip install playwright Pillow
exec caffeinate -i .venv/bin/python capture.py --upload
