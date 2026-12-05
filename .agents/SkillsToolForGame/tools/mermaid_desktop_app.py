#!/usr/bin/env python3
"""
Mermaid & XML Architecture Graph Studio (Python Desktop App)
Clean Visual 4-Side Port-Locked Orthogonal Edge Routing Engine:
1. Strict 4-Side Port Anchoring (Top, Bottom, Left, Right faces of every node).
2. Clean orthogonal routing with 90-degree turns connecting source port to target port.
3. Parallel bus lane offset spacing for multiple connections.
4. Draw.io mxGraphModel XML export & GitDiagram canvas preview.
"""

import os
import re
import ast
import xml.etree.ElementTree as ET
import tkinter as tk
from tkinter import filedialog, messagebox, scrolledtext
from pathlib import Path
from collections import defaultdict, deque

IGNORED_DIRS = {
    '.git', 'node_modules', '__pycache__', '.agents', '.cursor',
    'Asset', 'AudioV2', 'dist', 'build', '.pytest_cache', 'venv', '.venv',
    '99_Archive'
}

WIRE_SPACING = 14

class MermaidInspectorApp:
    def __init__(self, root):
        self.root = root
        self.root.title("Mermaid & Draw.io Architecture Graph Studio")
        self.root.geometry("1350x850")
        self.root.configure(bg="#F0F0F0")
        
        self.target_dir = tk.StringVar(value=os.getcwd())
        self.scanned_data = None
        self.drawio_xml_str = ""
        self.mermaid_code_str = ""
        
        self.zoom_scale = 1.0
        self.panel1_visible = True
        self.node_coordinates = {}
        
        self.create_widgets()
        
    def create_widgets(self):
        top_frame = tk.Frame(self.root, bg="#F0F0F0", bd=2, relief=tk.RAISED, padx=8, pady=8)
        top_frame.pack(fill=tk.X, padx=5, pady=5)
        
        tk.Label(top_frame, text="Codebase Folder:", bg="#F0F0F0", font=("Tahoma", 9, "bold")).pack(side=tk.LEFT, padx=3)
        path_entry = tk.Entry(top_frame, textvariable=self.target_dir, width=38, font=("Tahoma", 9))
        path_entry.pack(side=tk.LEFT, padx=3)
        
        tk.Button(top_frame, text="Browse", command=self.browse_folder, bg="#4F46E5", fg="white", font=("Tahoma", 9, "bold"), relief=tk.RAISED, bd=2).pack(side=tk.LEFT, padx=3)
        tk.Button(top_frame, text="Scan Codebase", command=self.scan_codebase, bg="#10B981", fg="white", font=("Tahoma", 9, "bold"), relief=tk.RAISED, bd=2).pack(side=tk.LEFT, padx=3)
        tk.Button(top_frame, text="Copy Draw.io XML", command=self.copy_xml, bg="#D97706", fg="white", font=("Tahoma", 9, "bold"), relief=tk.RAISED, bd=2).pack(side=tk.LEFT, padx=3)
        tk.Button(top_frame, text="Copy Mermaid", command=self.copy_mermaid, bg="#3B82F6", fg="white", font=("Tahoma", 9, "bold"), relief=tk.RAISED, bd=2).pack(side=tk.LEFT, padx=3)
        tk.Button(top_frame, text="Export PNG Graph", command=self.export_png, bg="#8B5CF6", fg="white", font=("Tahoma", 9, "bold"), relief=tk.RAISED, bd=2).pack(side=tk.LEFT, padx=3)
        
        toggle_frame = tk.Frame(self.root, bg="#E0E0E0", bd=1, relief=tk.SUNKEN, padx=5, pady=3)
        toggle_frame.pack(fill=tk.X, padx=5, pady=2)
        
        tk.Label(toggle_frame, text="Drawer Panel:", bg="#E0E0E0", font=("Tahoma", 8, "bold")).pack(side=tk.LEFT, padx=3)
        self.t1_btn = tk.Button(toggle_frame, text="[Toggle] 1. AST Layers", command=self.toggle_panel1, bg="#E1E1E1", font=("Tahoma", 8))
        self.t1_btn.pack(side=tk.LEFT, padx=2)
        
        self.paned = tk.PanedWindow(self.root, orient=tk.HORIZONTAL, sashrelief=tk.RAISED, bg="#D4D0C8")
        self.paned.pack(fill=tk.BOTH, expand=True, padx=5, pady=5)
        
        self.col1 = tk.Frame(self.paned, bg="#F0F0F0")
        self.paned.add(self.col1, width=300, minsize=180)
        tk.Label(self.col1, text="1. Dynamic Layers & AST (Read-Only)", bg="#F0F0F0", font=("Tahoma", 9, "bold")).pack(anchor=tk.W, padx=3, pady=3)
        self.symbol_text = scrolledtext.ScrolledText(self.col1, wrap=tk.WORD, font=("Courier New", 9))
        self.symbol_text.pack(fill=tk.BOTH, expand=True, padx=3, pady=3)
        
        self.col2 = tk.Frame(self.paned, bg="#F0F0F0")
        self.paned.add(self.col2, width=980, minsize=450)
        
        canvas_ctrl = tk.Frame(self.col2, bg="#F0F0F0")
        canvas_ctrl.pack(fill=tk.X, padx=3, pady=3)
        tk.Label(canvas_ctrl, text="GitDiagram 4-Side Port-Locked Canvas (Click node to inspect file)", bg="#F0F0F0", font=("Tahoma", 9, "bold")).pack(side=tk.LEFT)
        
        tk.Button(canvas_ctrl, text="Reset View", command=self.reset_view, bg="#E1E1E1", font=("Tahoma", 8)).pack(side=tk.RIGHT, padx=2)
        tk.Button(canvas_ctrl, text="Zoom Out (-)", command=self.zoom_out, bg="#E1E1E1", font=("Tahoma", 8)).pack(side=tk.RIGHT, padx=2)
        tk.Button(canvas_ctrl, text="Zoom In (+)", command=self.zoom_in, bg="#E1E1E1", font=("Tahoma", 8)).pack(side=tk.RIGHT, padx=2)
        
        self.canvas = tk.Canvas(self.col2, bg="#F3EFFA", scrollregion=(-6000, -6000, 12000, 12000), cursor="fleur")
        self.canvas.pack(fill=tk.BOTH, expand=True, padx=3, pady=3)
        
        self.canvas.bind("<ButtonPress-1>", self.on_pan_start)
        self.canvas.bind("<B1-Motion>", self.on_pan_drag)
        self.canvas.bind("<MouseWheel>", self.on_zoom_wheel)
        self.canvas.bind("<Button-4>", self.on_zoom_wheel)
        self.canvas.bind("<Button-5>", self.on_zoom_wheel)

    def toggle_panel1(self):
        if self.panel1_visible:
            self.paned.forget(self.col1)
            self.panel1_visible = False
            self.t1_btn.config(relief=tk.SUNKEN)
        else:
            self.paned.add(self.col1, before=self.col2, width=300, minsize=180)
            self.panel1_visible = True
            self.t1_btn.config(relief=tk.RAISED)

    def browse_folder(self):
        dir_path = filedialog.askdirectory(initialdir=self.target_dir.get())
        if dir_path:
            self.target_dir.set(dir_path)

    def extract_dependencies(self, path, content):
        deps = []
        if path.suffix == '.py':
            try:
                tree = ast.parse(content, filename=str(path))
                for node in ast.walk(tree):
                    if isinstance(node, ast.Import):
                        for n in node.names:
                            deps.append((n.name.split('.')[-1], "imports"))
                    elif isinstance(node, ast.ImportFrom) and node.module:
                        deps.append((node.module.split('.')[-1], "from"))
            except Exception:
                pass
        elif path.suffix in ['.js', '.ts', '.tsx']:
            es_matches = re.findall(r"""(?:import|export)\s+(?:.*?\s+from\s+)?['"]([^'"]+)['"]""", content)
            cjs_matches = re.findall(r"""require\s*\(\s*['"]([^'"]+)['"]\s*\)""", content)
            for raw_ref in es_matches + cjs_matches:
                clean_name = Path(raw_ref).name
                if clean_name:
                    deps.append((clean_name, "imports"))
        return deps

    def scan_codebase(self):
        root_path = Path(self.target_dir.get())
        if not root_path.exists():
            messagebox.showerror("Error", "Selected directory does not exist!")
            return
            
        self.symbol_text.config(state=tk.NORMAL)
        self.symbol_text.delete(1.0, tk.END)
        self.canvas.delete("all")
        self.zoom_scale = 1.0
        
        layers = {}
        file_nodes = {}
        mermaid_lines = ["```mermaid", "graph TD"]
        edge_set = set()
        resolved_edges = []
        
        for path in sorted(root_path.rglob("*")):
            if any(part in IGNORED_DIRS for part in path.parts):
                continue
            if path.is_file() and path.suffix in ['.py', '.js', '.ts', '.tsx', '.cs', '.gd']:
                rel_path = path.relative_to(root_path).as_posix()
                parts = Path(rel_path).parts
                layer_name = parts[0].upper() if len(parts) > 1 else "ROOT"
                
                if layer_name not in layers:
                    layers[layer_name] = []
                    
                classes, methods, deps = [], [], []
                try:
                    content = path.read_text(encoding='utf-8', errors='ignore')
                    deps = self.extract_dependencies(path, content)
                    if path.suffix == '.py':
                        tree = ast.parse(content, filename=str(path))
                        classes = [n.name for n in ast.walk(tree) if isinstance(n, ast.ClassDef)]
                        methods = [n.name for n in ast.walk(tree) if isinstance(n, ast.FunctionDef)]
                    else:
                        classes = re.findall(r'\bclass\s+([A-Za-z0-9_]+)', content)
                        methods = re.findall(r'\bfunction\s+([A-Za-z0-9_]+)', content)
                except Exception:
                    pass
                
                file_info = {
                    'path': rel_path,
                    'name': path.name,
                    'stem': path.stem,
                    'layer': layer_name,
                    'classes': classes,
                    'methods': methods,
                    'deps': deps
                }
                layers[layer_name].append(file_info)
                file_nodes[rel_path] = file_info
                
        for rel_path, info in file_nodes.items():
            src_id = re.sub(r'[^A-Za-z0-9_]', '_', rel_path)
            mermaid_lines.append(f'    {src_id}["{info["name"]}"]')
            for dep_target, rel_label in info['deps']:
                for target_path, target_info in file_nodes.items():
                    if target_path == rel_path:
                        continue
                    if dep_target == target_info['name'] or dep_target == target_info['stem']:
                        dst_id = re.sub(r'[^A-Za-z0-9_]', '_', target_path)
                        edge_sig = (rel_path, target_path)
                        if edge_sig not in edge_set:
                            edge_set.add(edge_sig)
                            resolved_edges.append((rel_path, target_path, rel_label))
                            mermaid_lines.append(f'    {src_id} -->|{rel_label}| {dst_id}')
                        
        mermaid_lines.append("```")
        self.mermaid_code_str = "\n".join(mermaid_lines)
        
        self.scanned_data = {
            'layers': layers,
            'file_nodes': file_nodes,
            'edges': resolved_edges
        }
        
        summary_str = ""
        for layer_name, files in layers.items():
            summary_str += f"=== LAYER: {layer_name} ===\n"
            for f in files:
                summary_str += f"  📄 {f['path']}\n"
                if f['classes']:
                    summary_str += f"     Classes: {', '.join(f['classes'][:5])}\n"
            summary_str += "\n"
            
        self.symbol_text.insert(tk.END, summary_str)
        self.symbol_text.config(state=tk.DISABLED)
        self.draw_git_diagram()

    def _compute_topological_ranks(self, nodes, edges):
        in_degree = {n: 0 for n in nodes}
        adj = defaultdict(list)
        for u, v in edges:
            if u in in_degree and v in in_degree and u != v:
                adj[u].append(v)
                in_degree[v] += 1

        ranks = {n: 0 for n in nodes}
        queue = deque([n for n, d in in_degree.items() if d == 0])
        visited = set(queue)

        if not queue and nodes:
            first = sorted(nodes)[0]
            queue.append(first)
            visited.add(first)

        while queue:
            u = queue.popleft()
            for v in adj[u]:
                ranks[v] = max(ranks[v], ranks[u] + 1)
                if v not in visited:
                    visited.add(v)
                    queue.append(v)

        for n in nodes:
            if n not in visited:
                ranks[n] = 0

        max_cap = max(3, len(nodes) // 2)
        for n in ranks:
            ranks[n] = min(ranks[n], max_cap)
        return ranks

    def _route_port_locked_orthogonal(self, src, dst, lane_offset=0):
        """
        Clean Visual 4-Side Port-Locked Orthogonal Routing:
        - Selects 4-side port anchors (Top, Bottom, Left, Right).
        - Generates clean 3-segment orthogonal waypoints with 90-degree right angles.
        - Supports parallel bus offset spacing.
        """
        dx = dst['cx'] - src['cx']
        dy = dst['cy'] - src['cy']

        if abs(dy) >= abs(dx):
            # Vertical flow: Bottom/Top ports
            if dy >= 0:
                x1, y1 = src['cx'] + lane_offset, src['bottom']
                x2, y2 = dst['cx'] + lane_offset, dst['top']
            else:
                x1, y1 = src['cx'] + lane_offset, src['top']
                x2, y2 = dst['cx'] + lane_offset, dst['bottom']
            mid_y = (y1 + y2) / 2
            pts = [x1, y1, x1, mid_y, x2, mid_y, x2, y2]
            lbl_pos = (x1, mid_y)
        else:
            # Horizontal flow: Right/Left ports
            if dx >= 0:
                x1, y1 = src['right'], src['cy'] + lane_offset
                x2, y2 = dst['left'], dst['cy'] + lane_offset
            else:
                x1, y1 = src['left'], src['cy'] + lane_offset
                x2, y2 = dst['right'], dst['cy'] + lane_offset
            mid_x = (x1 + x2) / 2
            pts = [x1, y1, mid_x, y1, mid_x, y2, x2, y2]
            lbl_pos = (mid_x, y1)

        return pts, lbl_pos

    def draw_git_diagram(self):
        if not self.scanned_data:
            return
        self.canvas.delete("all")
        self.node_coordinates = {}
        
        layers = self.scanned_data['layers']
        file_nodes = self.scanned_data['file_nodes']
        edges = self.scanned_data['edges']
        
        layer_names = list(layers.keys())
        layer_edges = []
        for u, v, _ in edges:
            lu = file_nodes[u]['layer']
            lv = file_nodes[v]['layer']
            if lu != lv:
                layer_edges.append((lu, lv))
        layer_ranks = self._compute_topological_ranks(layer_names, layer_edges)
        
        macro_rows = defaultdict(list)
        for lname in layer_names:
            macro_rows[layer_ranks[lname]].append(lname)
            
        node_w = 210
        node_h = 54
        inner_col_gap = 45
        inner_row_gap = 55
        box_padding = 28
        header_h = 36
        outer_col_gap = 100
        outer_row_gap = 110
        
        cur_y = 70
        
        mx_model = ET.Element("mxGraphModel", dx="774", dy="435", grid="1", gridSize="10", guides="1", tooltips="1", connect="1", arrows="1", fold="1", page="1", pageScale="1", pageWidth="850", pageHeight="1100", math="0", shadow="0")
        root_cell = ET.SubElement(mx_model, "root")
        ET.SubElement(root_cell, "mxCell", id="0")
        ET.SubElement(root_cell, "mxCell", id="1", parent="0")
        cell_id_counter = 2
        
        drawio_id_map = {}
        
        for m_rank in sorted(macro_rows.keys()):
            row_layers = sorted(macro_rows[m_rank], key=lambda x: (0 if x == "ROOT" else 1, x))
            cur_x = 70
            max_row_box_h = 0
            
            for lname in row_layers:
                files = layers[lname]
                file_paths = [f['path'] for f in files]
                internal_edges = [(u, v) for u, v, _ in edges if u in file_paths and v in file_paths]
                
                node_ranks = self._compute_topological_ranks(file_paths, internal_edges)
                sub_rows = defaultdict(list)
                for f in files:
                    sub_rows[node_ranks[f['path']]].append(f)
                
                sorted_sub_rank_keys = sorted(sub_rows.keys())
                max_cols_in_box = 1
                ordered_sub_rows = {}
                for sr in sorted_sub_rank_keys:
                    row_files = sorted(
                        sub_rows[sr],
                        key=lambda item: (-len(item['deps']), item['name'])
                    )
                    chunks = [row_files[i:i+3] for i in range(0, len(row_files), 3)]
                    for c_idx, chunk in enumerate(chunks):
                        ordered_sub_rows[(sr, c_idx)] = chunk
                        max_cols_in_box = max(max_cols_in_box, len(chunk))
                        
                total_sub_rows = len(ordered_sub_rows)
                box_w = box_padding * 2 + max_cols_in_box * node_w + max(0, max_cols_in_box - 1) * inner_col_gap
                box_h = header_h + box_padding * 2 + total_sub_rows * node_h + max(0, total_sub_rows - 1) * inner_row_gap
                max_row_box_h = max(max_row_box_h, box_h)
                
                self.canvas.create_rectangle(
                    cur_x, cur_y, cur_x + box_w, cur_y + box_h,
                    fill="#F5F5F4", outline="#D6D3D1", width=1.5, tags="container"
                )
                self.canvas.create_text(
                    cur_x + box_w / 2, cur_y + header_h / 2 + 2,
                    text=lname, fill="#1E293B", font=("Tahoma", 9, "bold"),
                    anchor="center", tags="container_title"
                )
                
                for r_idx, row_key in enumerate(sorted(ordered_sub_rows.keys())):
                    row_items = ordered_sub_rows[row_key]
                    row_content_w = len(row_items) * node_w + max(0, len(row_items) - 1) * inner_col_gap
                    row_start_x = cur_x + (box_w - row_content_w) / 2
                    ny = cur_y + header_h + box_padding + r_idx * (node_h + inner_row_gap)
                    
                    for c_idx, f in enumerate(row_items):
                        nx = row_start_x + c_idx * (node_w + inner_col_gap)
                        
                        node_rect = self.canvas.create_rectangle(
                            nx, ny, nx + node_w, ny + node_h,
                            fill="#DBEAFE", outline="#3B82F6", width=1.5, tags=("node", f['path'])
                        )
                        subtitle = f['classes'][0] if f['classes'] else (f['methods'][0] if f['methods'] else "Module")
                        node_sub = self.canvas.create_text(
                            nx + node_w / 2, ny + 18, text=subtitle,
                            fill="#1E3A8A", font=("Tahoma", 8), anchor="center", tags=("node", f['path'])
                        )
                        node_label = self.canvas.create_text(
                            nx + node_w / 2, ny + 37, text=f"[{f['name']}]",
                            fill="#172554", font=("Courier New", 9, "bold"), anchor="center", tags=("node", f['path'])
                        )
                        
                        self.node_coordinates[f['path']] = {
                            'cx': nx + node_w / 2,
                            'cy': ny + node_h / 2,
                            'top': ny,
                            'bottom': ny + node_h,
                            'left': nx,
                            'right': nx + node_w
                        }
                        
                        cell_id = f"cell_{cell_id_counter}"
                        cell_id_counter += 1
                        drawio_id_map[f['path']] = cell_id
                        
                        node_cell = ET.SubElement(root_cell, "mxCell", id=cell_id, value=f"[{f['name']}]", style="rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;fontFamily=Courier New;fontSize=11;fontStyle=1;", vertex="1", parent="1")
                        ET.SubElement(node_cell, "mxGeometry", x=str(int(nx)), y=str(int(ny)), width=str(int(node_w)), height=str(int(node_h)), as_="geometry")
                        
                        for item in (node_rect, node_sub, node_label):
                            self.canvas.tag_bind(item, "<Button-1>", lambda e, path=f['path']: self.inspect_file(path))
                        
                cur_x += box_w + outer_col_gap
                
            cur_y += max_row_box_h + outer_row_gap

        # Add Draw.io Edges
        for idx, (u, v, rel_label) in enumerate(edges):
            if u in drawio_id_map and v in drawio_id_map:
                edge_id = f"edge_{idx+200}"
                edge_cell = ET.SubElement(root_cell, "mxCell", id=edge_id, value=rel_label, style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;", edge="1", source=drawio_id_map[u], target=drawio_id_map[v], parent="1")
                ET.SubElement(edge_cell, "mxGeometry", relative="1", as_="geometry")

        self.xml_code_str = ET.tostring(mx_model, encoding='utf-8').decode('utf-8')

        # Draw Clean Visual 4-Side Port-Locked Orthogonal Edges on Canvas with Parallel Bus Spacing
        edge_lane_counts = defaultdict(int)
        for idx, (u, v, rel_label) in enumerate(edges):
            if u not in self.node_coordinates or v not in self.node_coordinates:
                continue
            src = self.node_coordinates[u]
            dst = self.node_coordinates[v]
            
            lane_idx = edge_lane_counts[(u, v)]
            edge_lane_counts[(u, v)] += 1
            lane_offset = (lane_idx - 1) * WIRE_SPACING
            
            pts, (lbl_x, lbl_y) = self._route_port_locked_orthogonal(src, dst, lane_offset)
            
            self.canvas.create_line(
                *pts,
                fill="#2563EB", width=2, arrow=tk.LAST, smooth=False, tags="edge"
            )
            
            pill_w = len(rel_label) * 3.8 + 10
            self.canvas.create_rectangle(
                lbl_x - pill_w, lbl_y - 8, lbl_x + pill_w, lbl_y + 8,
                fill="#FFFFFF", outline="#3B82F6", width=1, tags="edge_label"
            )
            self.canvas.create_text(
                lbl_x, lbl_y, text=rel_label,
                fill="#1E293B", font=("Tahoma", 7, "bold"), tags="edge_label"
            )

        self.canvas.tag_raise("node")
        self.canvas.tag_raise("edge")
        self.canvas.tag_raise("edge_label")

    def inspect_file(self, file_path):
        messagebox.showinfo("File Inspector", f"Selected File Path:\n{file_path}\n\n(File inspected successfully)")

    def on_pan_start(self, event):
        self.canvas.scan_mark(event.x, event.y)

    def on_pan_drag(self, event):
        self.canvas.scan_dragto(event.x, event.y, gain=1)

    def on_zoom_wheel(self, event):
        cx = self.canvas.canvasx(event.x)
        cy = self.canvas.canvasy(event.y)
        if event.delta > 0 or event.num == 4:
            factor = 1.1
        elif event.delta < 0 or event.num == 5:
            factor = 0.9
        else:
            return
        self.zoom_scale *= factor
        self.canvas.scale("all", cx, cy, factor, factor)

    def reset_view(self):
        self.zoom_scale = 1.0
        if self.scanned_data:
            self.draw_git_diagram()

    def zoom_in(self):
        cx = self.canvas.canvasx(self.canvas.winfo_width() / 2)
        cy = self.canvas.canvasy(self.canvas.winfo_height() / 2)
        self.zoom_scale *= 1.15
        self.canvas.scale("all", cx, cy, 1.15, 1.15)

    def zoom_out(self):
        cx = self.canvas.canvasx(self.canvas.winfo_width() / 2)
        cy = self.canvas.canvasy(self.canvas.winfo_height() / 2)
        self.zoom_scale /= 1.15
        self.canvas.scale("all", cx, cy, 1 / 1.15, 1 / 1.15)

    def copy_xml(self):
        if not self.xml_code_str:
            messagebox.showwarning("Warning", "Please scan a codebase first!")
            return
        self.root.clipboard_clear()
        self.root.clipboard_append(self.xml_code_str)
        messagebox.showinfo("Copied", "Standard Draw.io mxGraphModel XML code copied to clipboard!")

    def copy_mermaid(self):
        if not self.mermaid_code_str:
            messagebox.showwarning("Warning", "Please scan a codebase first!")
            return
        self.root.clipboard_clear()
        self.root.clipboard_append(self.mermaid_code_str)
        messagebox.showinfo("Copied", "Mermaid code copied to clipboard!")

    def export_png(self):
        save_path = filedialog.asksaveasfilename(defaultextension=".ps", filetypes=[("PostScript / EPS", "*.ps"), ("All files", "*.*")], initialfile="architecture_graph.ps")
        if save_path:
            self.canvas.postscript(file=save_path, colormode='color')
            messagebox.showinfo("Exported", f"Successfully exported graph PostScript canvas to:\n{save_path}")

if __name__ == "__main__":
    root = tk.Tk()
    app = MermaidInspectorApp(root)
    root.mainloop()