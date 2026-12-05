#!/usr/bin/env python3
"""
Scan Asset/Theme/* and write data/themes/themes.json.

Each theme folder must contain the locked catalog SVG set.
Build-time registry only — not a runtime database.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

CATALOG_FILES = (
    "Block_Catalog.svg",
    "GrimmickAsset_Catalog.svg",
    "Icon_Catalog.svg",
    "Unit_Catalog.svg",
    "Vehicle_Catalog.svg",
    "Weapon_Catalog.svg",
)

OUT_REL = Path("data") / "themes" / "themes.json"


def scan_themes(root: Path) -> dict:
    theme_root = root / "Asset" / "Theme"
    themes = []
    warnings = []

    if not theme_root.is_dir():
        raise FileNotFoundError(f"Missing theme root: {theme_root}")

    for child in sorted(theme_root.iterdir(), key=lambda p: p.name.lower()):
        if not child.is_dir():
            continue
        name = child.name
        if name.startswith("."):
            continue
        present = []
        missing = []
        for catalog in CATALOG_FILES:
            path = child / catalog
            if path.is_file():
                present.append(catalog)
            else:
                missing.append(catalog)
        ok = len(missing) == 0
        if missing:
            warnings.append(f"{name}: missing {', '.join(missing)}")
        themes.append(
            {
                "id": name,
                "label": name,
                "path": f"Asset/Theme/{name}",
                "ok": ok,
                "catalogs": {
                    catalog: f"Asset/Theme/{name}/{catalog}" for catalog in CATALOG_FILES
                },
                "missing": missing,
            }
        )

    return {
        "version": 1,
        "catalogFiles": list(CATALOG_FILES),
        "defaultTheme": next((t["id"] for t in themes if t["id"] == "ColdWar"), themes[0]["id"] if themes else "ColdWar"),
        "themes": themes,
        "warnings": warnings,
    }


def write_manifest(root: Path, data: dict) -> Path:
    out = root / OUT_REL
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Scan Asset/Theme → themes.json")
    parser.add_argument("--dir", default=".", help="Repo root")
    parser.add_argument("--check", action="store_true", help="Validate only; do not write")
    parser.add_argument("--json", action="store_true", help="Print manifest JSON to stdout")
    args = parser.parse_args(argv)

    root = Path(args.dir).resolve()
    data = scan_themes(root)

    if args.json:
        print(json.dumps(data, indent=2, ensure_ascii=False))

    ok_count = sum(1 for t in data["themes"] if t["ok"])
    print(f"Themes: {len(data['themes'])} scanned, {ok_count} complete")
    for w in data["warnings"]:
        print(f"  [WARN] {w}")

    if args.check:
        if data["warnings"] or not data["themes"]:
            return 1
        return 0

    out = write_manifest(root, data)
    print(f"Wrote {out.relative_to(root)}")
    return 0 if not data["warnings"] else 0


if __name__ == "__main__":
    sys.exit(main())
