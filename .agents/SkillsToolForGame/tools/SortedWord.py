#!/usr/bin/env python3
"""
SkillSortWord / SortedWord — text + symbol search aid for Agents.

Not a replacement for reading code: returns file/line/kind so the Agent
opens only the slices it needs. Supports JS/TS/Python/Markdown/JSON/text.
"""

from __future__ import annotations

import argparse
import ast
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

IGNORED_DIRS = {
    '.git', 'node_modules', '__pycache__', '.agents', '.cursor',
    'Asset', 'AudioV2', 'Audio', 'dist', 'build', '.pytest_cache',
    'venv', '.venv', '99_Archive', 'CLoneEditor',
}

TEXT_SUFFIXES = {
    '.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
    '.json', '.md', '.txt', '.html', '.css', '.svg', '.toml', '.yml', '.yaml',
}

# Doc / code layer hints (first path segment)
LAYER_HINTS = (
    'Doc', 'js', 'css', 'data', '01_blueprint', '02_Systems_Mechanics',
    '03_domains', '04_UI_UX', '06_Tech_Shell_Editor', '99_log',
)

JS_FUNCTION = re.compile(
    r'^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(',
    re.M,
)
JS_CLASS = re.compile(
    r'^\s*(?:export\s+)?class\s+([A-Za-z_$][\w$]*)\b',
    re.M,
)
JS_CONST_FN = re.compile(
    r'^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>',
    re.M,
)
JS_EXPORT = re.compile(
    r'^\s*export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)',
    re.M,
)
JS_METHOD = re.compile(
    r'^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{',
    re.M,
)
JS_IMPORT = re.compile(
    r'''(?:import\s+.*?from\s+|require\s*\(\s*)['"]([^'"]+)['"]''',
)


def should_skip(path: Path) -> bool:
    return any(part in IGNORED_DIRS for part in path.parts)


def layer_of(rel: str) -> str:
    parts = Path(rel).parts
    if not parts:
        return 'ROOT'
    if parts[0] == 'Doc' and len(parts) > 1:
        return f'Doc/{parts[1]}'
    return parts[0]


def extract_python(content: str) -> dict:
    data = {'classes': [], 'methods': [], 'variables': [], 'imports': []}
    try:
        tree = ast.parse(content)
    except SyntaxError:
        return data
    for node in ast.walk(tree):
        if isinstance(node, ast.ClassDef):
            data['classes'].append((node.name, node.lineno))
        elif isinstance(node, ast.FunctionDef) or isinstance(node, ast.AsyncFunctionDef):
            data['methods'].append((node.name, node.lineno))
        elif isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    data['variables'].append((target.id, node.lineno))
        elif isinstance(node, ast.Import):
            for n in node.names:
                data['imports'].append(n.name)
        elif isinstance(node, ast.ImportFrom) and node.module:
            data['imports'].append(node.module)
    return data


def extract_js_like(content: str) -> dict:
    data = {'classes': [], 'methods': [], 'variables': [], 'imports': []}
    for m in JS_CLASS.finditer(content):
        data['classes'].append((m.group(1), content[: m.start()].count('\n') + 1))
    for m in JS_FUNCTION.finditer(content):
        data['methods'].append((m.group(1), content[: m.start()].count('\n') + 1))
    for m in JS_CONST_FN.finditer(content):
        data['methods'].append((m.group(1), content[: m.start()].count('\n') + 1))
    for m in JS_EXPORT.finditer(content):
        name = m.group(1)
        line = content[: m.start()].count('\n') + 1
        if not any(n == name for n, _ in data['methods'] + data['classes']):
            data['variables'].append((name, line))
    for m in JS_IMPORT.finditer(content):
        data['imports'].append(m.group(1))
    return data


def extract_symbols(path: Path, content: str) -> dict:
    suf = path.suffix.lower()
    if suf == '.py':
        return extract_python(content)
    if suf in {'.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx'}:
        return extract_js_like(content)
    return {'classes': [], 'methods': [], 'variables': [], 'imports': []}


def iter_text_files(root: Path):
    for path in root.rglob('*'):
        if not path.is_file() or should_skip(path):
            continue
        if path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        yield path


def search_text(root_dir: str, query: str, limit: int = 40) -> list:
    """Substring search across text files. Returns hits with context."""
    root = Path(root_dir)
    q = query.strip()
    if not q:
        return []
    hits = []
    flags = re.IGNORECASE
    try:
        pattern = re.compile(re.escape(q), flags)
    except re.error:
        pattern = re.compile(re.escape(q), flags)

    for path in iter_text_files(root):
        try:
            text = path.read_text(encoding='utf-8', errors='ignore')
        except OSError:
            continue
        rel = str(path.relative_to(root)).replace('\\', '/')
        for i, line in enumerate(text.splitlines(), 1):
            if pattern.search(line):
                hits.append({
                    'path': rel,
                    'line': i,
                    'kind': 'text',
                    'text': line.strip()[:200],
                    'layer': layer_of(rel),
                })
                if len(hits) >= limit:
                    return hits
    return hits


def search_symbols(root_dir: str, query: str, limit: int = 40) -> list:
    """Find class/function/const names matching query (substring)."""
    root = Path(root_dir)
    q = query.strip().lower()
    if not q:
        return []
    hits = []
    for path in iter_text_files(root):
        if path.suffix.lower() not in {'.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx'}:
            continue
        try:
            content = path.read_text(encoding='utf-8', errors='ignore')
        except OSError:
            continue
        rel = str(path.relative_to(root)).replace('\\', '/')
        data = extract_symbols(path, content)
        for kind_key, kind_name in (
            ('classes', 'class'),
            ('methods', 'function'),
            ('variables', 'symbol'),
        ):
            for name, lineno in data[kind_key]:
                if q in name.lower():
                    hits.append({
                        'path': rel,
                        'line': lineno,
                        'kind': kind_name,
                        'name': name,
                        'layer': layer_of(rel),
                    })
                    if len(hits) >= limit:
                        return hits
    return hits


def generate_mermaid_and_xml(root_dir: str = '.') -> tuple:
    root = Path(root_dir)
    mermaid_lines = ['```mermaid', 'graph TD']
    edge_set = set()
    root_xml = ET.Element('ArchitectureGraph', root=str(root.resolve()))
    layers_elem = ET.SubElement(root_xml, 'Layers')
    layers = {}

    for path in iter_text_files(root):
        if path.suffix.lower() not in {'.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.md', '.json'}:
            continue
        try:
            content = path.read_text(encoding='utf-8', errors='ignore')
        except OSError:
            continue
        rel = str(path.relative_to(root)).replace('\\', '/')
        layer_name = layer_of(rel)
        layers.setdefault(layer_name, [])
        data = extract_symbols(path, content)
        layers[layer_name].append({'path': rel, 'data': data})

        node_id = re.sub(r'[^A-Za-z0-9_]', '_', rel)
        mermaid_lines.append(f'    {node_id}["{path.name}"]')
        for imp in set(data['imports']):
            clean_imp = re.sub(r'[^A-Za-z0-9_]', '_', imp)
            edge = f'    {node_id} --> {clean_imp}'
            if edge not in edge_set:
                edge_set.add(edge)
                mermaid_lines.append(edge)

    mermaid_lines.append('```')
    for layer_name, files in layers.items():
        l_elem = ET.SubElement(layers_elem, 'Layer', name=layer_name)
        for f in files:
            f_elem = ET.SubElement(l_elem, 'File', path=f['path'])
            c_elem = ET.SubElement(f_elem, 'Classes')
            for c, ln in f['data']['classes']:
                ET.SubElement(c_elem, 'Class', name=c, line=str(ln))
            m_elem = ET.SubElement(f_elem, 'Methods')
            for m, ln in f['data']['methods']:
                ET.SubElement(m_elem, 'Method', name=m, line=str(ln))

    xml_str = ET.tostring(root_xml, encoding='utf-8').decode('utf-8')
    return '\n'.join(mermaid_lines), xml_str


def main(argv=None):
    parser = argparse.ArgumentParser(
        description='SkillSortWord — symbol/text search aid (JS/TS/Py/md/json)'
    )
    parser.add_argument('root', nargs='?', default='.', help='Project root')
    parser.add_argument('--search', '-s', help='Substring search in text files')
    parser.add_argument('--symbol', '-S', help='Search class/function/const names')
    parser.add_argument('--limit', type=int, default=40, help='Max hits')
    parser.add_argument('--json', action='store_true', help='JSON output for search')
    parser.add_argument('--xml', action='store_true', help='Emit architecture XML')
    parser.add_argument('--mermaid', action='store_true', help='Emit mermaid graph')
    args = parser.parse_args(argv)

    if args.search:
        hits = search_text(args.root, args.search, args.limit)
        if args.json:
            print(json.dumps(hits, ensure_ascii=False, indent=2))
        else:
            for h in hits:
                print(f"{h['path']}:{h['line']}: [{h['kind']}] {h['text']}")
            print(f'# {len(hits)} hits (limit {args.limit})', file=sys.stderr)
        return 0

    if args.symbol:
        hits = search_symbols(args.root, args.symbol, args.limit)
        if args.json:
            print(json.dumps(hits, ensure_ascii=False, indent=2))
        else:
            for h in hits:
                print(f"{h['path']}:{h['line']}: [{h['kind']}] {h['name']}")
            print(f'# {len(hits)} hits (limit {args.limit})', file=sys.stderr)
        return 0

    m_code, x_code = generate_mermaid_and_xml(args.root)
    if args.xml:
        print(x_code)
    else:
        print(m_code)
    return 0


if __name__ == '__main__':
    sys.exit(main())
