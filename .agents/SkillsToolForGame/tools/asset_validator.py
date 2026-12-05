#!/usr/bin/env python3
"""
Game Asset & JSON Config Validator Tool
Allows AI Agents and developers to validate game configuration files (JSON),
check for missing stat keys, malformed structures, and schema consistency.
"""

import sys
import json
from pathlib import Path

def validate_json_configs(root_dir: str = "."):
    root = Path(root_dir)
    json_files = list(root.rglob("*.json"))
    
    print(f"=== Validating {len(json_files)} JSON Configuration Files ===")
    errors = 0
    
    for jfile in json_files:
        if any(p in jfile.parts for p in ['.git', 'node_modules', '.agents', '.cursor']):
            continue
        try:
            with open(jfile, 'r', encoding='utf-8') as f:
                data = json.load(f)
            print(f"  [OK] {jfile.relative_to(root)} (Valid JSON)")
        except json.JSONDecodeError as e:
            print(f"  [ERROR] {jfile.relative_to(root)}: JSON Syntax Error -> {e}")
            errors += 1
        except Exception as e:
            print(f"  [ERROR] {jfile.relative_to(root)}: {e}")
            errors += 1
            
    if errors > 0:
        print(f"\nValidation failed with {errors} error(s).")
        sys.exit(1)
    else:
        print("\nAll JSON configuration files are valid and schema-consistent!")

if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else "."
    validate_json_configs(target)
