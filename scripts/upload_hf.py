#!/usr/bin/env python3
"""Push the compiled dist/ tree to a Hugging Face Static Space via the Xet-enabled Hub API.

Usage:
    uv run --no-project --with huggingface_hub --with hf-xet python scripts/upload_hf.py --repo KpihX/techskills
"""

from __future__ import annotations

import argparse
from pathlib import Path

from huggingface_hub import HfApi

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default="KpihX/techskills", help="Hugging Face Space repo id")
    parser.add_argument("--message", default="deploy: rebuild static site", help="Commit message")
    args = parser.parse_args()

    if not (DIST / "index.html").is_file():
        raise SystemExit("dist/index.html missing - run `make build` first")

    info = HfApi().upload_folder(
        folder_path=DIST,
        repo_id=args.repo,
        repo_type="space",
        revision="main",
        commit_message=args.message,
        delete_patterns=["*"],
        token=True,
    )
    print(f"Deployed {DIST} -> https://huggingface.co/spaces/{args.repo} ({info.oid})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
