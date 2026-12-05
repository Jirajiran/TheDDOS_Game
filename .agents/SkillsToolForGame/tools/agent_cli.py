#!/usr/bin/env python3
"""
Game Development Studio Agent CLI
- scan / mermaid / xml : architecture index
- search / symbol      : text & symbol lookup (JS/TS/Py included)
"""

import sys
import argparse
from pathlib import Path

# SortedWord lives beside this CLI in tools/
sys.path.insert(0, str(Path(__file__).resolve().parent))
import SortedWord  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description='Game Studio Agent CLI Tool')
    parser.add_argument(
        'command',
        choices=['scan', 'mermaid', 'xml', 'search', 'symbol', 'themes'],
        help='Studio command',
    )
    parser.add_argument('--dir', default='.', help='Target codebase directory')
    parser.add_argument('-q', '--query', default='', help='Search / symbol query')
    parser.add_argument('--limit', type=int, default=40, help='Max hits')
    parser.add_argument('--json', action='store_true', help='JSON output')
    args = parser.parse_args()
    target_dir = args.dir

    if args.command == 'scan':
        print(f"=== Scanning Codebase in '{target_dir}' ===")
        SortedWord.generate_mermaid_and_xml(target_dir)
        print('Scan complete! (use mermaid/xml to print graphs)')
    elif args.command == 'mermaid':
        m_code, _ = SortedWord.generate_mermaid_and_xml(target_dir)
        print(m_code)
    elif args.command == 'xml':
        _, x_code = SortedWord.generate_mermaid_and_xml(target_dir)
        print(x_code)
    elif args.command == 'search':
        if not args.query:
            print('Need -q / --query', file=sys.stderr)
            return 1
        return SortedWord.main([
            target_dir, '--search', args.query, '--limit', str(args.limit)
        ] + (['--json'] if args.json else []))
    elif args.command == 'symbol':
        if not args.query:
            print('Need -q / --query', file=sys.stderr)
            return 1
        return SortedWord.main([
            target_dir, '--symbol', args.query, '--limit', str(args.limit)
        ] + (['--json'] if args.json else []))
    elif args.command == 'themes':
        import theme_scanner  # noqa: E402

        argv = ['--dir', target_dir]
        if args.json:
            argv.append('--json')
        return theme_scanner.main(argv)
    return 0


if __name__ == '__main__':
    sys.exit(main() or 0)
