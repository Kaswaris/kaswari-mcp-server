#!/usr/bin/env python3
"""One-shot stdio honesty check for kaswari_grow_property_crops/v3 (no MCP session)."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_HONESTY = ROOT / "dist" / "property-crops-mcp-honesty.js"
RUNNER = ROOT / "scripts" / "verify_property_crops_honesty.mjs"


def main() -> int:
    if not DIST_HONESTY.is_file():
        build = subprocess.run(
            ["npm", "run", "build"],
            cwd=ROOT,
            check=False,
        )
        if build.returncode != 0:
            print("verify_property_crops_honesty: npm run build failed", file=sys.stderr)
            return build.returncode
        if not DIST_HONESTY.is_file():
            print(
                f"verify_property_crops_honesty: missing {DIST_HONESTY}",
                file=sys.stderr,
            )
            return 1

    proc = subprocess.run(
        ["node", str(RUNNER)],
        cwd=ROOT,
        check=False,
    )
    return proc.returncode


if __name__ == "__main__":
    raise SystemExit(main())