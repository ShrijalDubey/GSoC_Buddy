import re
import os
import math
import json
import logging
from typing import List, Dict, Any, Set, Tuple, Optional
from backend.db import get_db_connection
from backend.models import FileNode, Edge

logger = logging.getLogger("gsoc_buddy.graph_builder")

# Regex pattern definitions
PY_IMPORT_FROM = re.compile(r"^\s*from\s+(\.+[a-zA-Z0-9_.]*|[a-zA-Z0-9_.]+)\s+import\s+", re.MULTILINE)
PY_IMPORT_DIRECT = re.compile(r"^\s*import\s+([a-zA-Z0-9_.,\t ]+)", re.MULTILINE)

JS_TS_IMPORT_ESM = re.compile(r"\bimport\s+(?:[^'\"]*?\bfrom\s+)?['\"]([^'\"]+)['\"]", re.DOTALL | re.MULTILINE)
JS_TS_IMPORT_DIRECT = re.compile(r"\bimport\s+['\"]([^'\"]+)['\"]", re.MULTILINE)
JS_TS_REQUIRE = re.compile(r"\brequire\s*\(\s*['\"]([^'\"]+)['\"]\s*\)", re.MULTILINE)
JS_TS_DYNAMIC = re.compile(r"\bimport\s*\(\s*['\"]([^'\"]+)['\"]\s*\)", re.MULTILINE)

GO_IMPORT_DIRECT = re.compile(r"import\s+['\"]([^'\"]+)['\"]", re.MULTILINE)
GO_IMPORT_BLOCK = re.compile(r"import\s*\((.*?)\)", re.DOTALL)

# Symbol extraction regexes
PY_CLASS = re.compile(r"^class\s+([a-zA-Z0-9_]+)", re.MULTILINE)
PY_FUNC = re.compile(r"^def\s+([a-zA-Z0-9_]+)", re.MULTILINE)

JS_TS_CLASS = re.compile(r"^\s*(?:export\s+)?(?:default\s+)?class\s+([a-zA-Z0-9_]+)", re.MULTILINE)
JS_TS_FUNC = re.compile(r"^\s*(?:export\s+)?(?:default\s+)?function\s+([a-zA-Z0-9_]+)", re.MULTILINE)
JS_TS_CONST_ARROW = re.compile(r"\bconst\s+([a-zA-Z0-9_]+)\s*=\s*(?:\([^)]*\)|[a-zA-Z0-9_]+)\s*=>", re.MULTILINE)
JS_TS_EXPORT_CONST = re.compile(r"^\s*export\s+const\s+([a-zA-Z0-9_]+)\s*=", re.MULTILINE)

GO_FUNC = re.compile(r"^func\s+(?:\([^)]*\)\s+)?([a-zA-Z0-9_]+)\s*\(", re.MULTILINE)

def clean_comments(content: str, language: str) -> str:
    """Removes single-line and multi-line comments based on language."""
    if not content:
        return ""
    if language == "Python":
        # Remove triple quoted strings (multi-line comments)
        content = re.sub(r'\"\"\"(.*?)\"\"\"', '', content, flags=re.DOTALL)
        content = re.sub(r"\'\'\'(.*?)\'\'\'", '', content, flags=re.DOTALL)
        # Remove single-line comments
        content = re.sub(r'#.*', '', content)
    elif language in ("JavaScript", "TypeScript", "Go"):
        # Remove multi-line /* ... */ comments
        content = re.sub(r'/\*(.*?)\*/', '', content, flags=re.DOTALL)
        # Remove single-line // ... comments
        content = re.sub(r'//.*', '', content)
    return content

def parse_python_imports(content: str) -> List[str]:
    """Extracts raw Python import targets (e.g. 'os', '.utils', 'backend.security')."""
    content = clean_comments(content, "Python")
    imports = []
    
    # 1. from ... import ...
    for match in PY_IMPORT_FROM.finditer(content):
        imports.append(match.group(1))
        
    # 2. import a, b as c
    for match in PY_IMPORT_DIRECT.finditer(content):
        raw_parts = match.group(1).split(",")
        for part in raw_parts:
            # handle 'a as b'
            clean_part = part.split("as")[0].strip()
            if clean_part:
                imports.append(clean_part)
                
    return list(set(imports))

def parse_js_ts_imports(content: str) -> List[str]:
    """Extracts ES6 import paths and CommonJS require paths."""
    content = clean_comments(content, "JavaScript")
    imports = []
    
    # Matches ESM imports
    for regex in (JS_TS_IMPORT_ESM, JS_TS_IMPORT_DIRECT, JS_TS_REQUIRE, JS_TS_DYNAMIC):
        for match in regex.finditer(content):
            imports.append(match.group(1))
            
    return list(set(imports))

def parse_go_imports(content: str) -> List[str]:
    """Extracts Go import paths."""
    content = clean_comments(content, "Go")
    imports = []
    
    # Direct single line imports
    for match in GO_IMPORT_DIRECT.finditer(content):
        imports.append(match.group(1))
        
    # Block imports
    for block_match in GO_IMPORT_BLOCK.finditer(content):
        block_content = block_match.group(1)
        for match in re.finditer(r'["\']([^"\']+)["\']', block_content):
            imports.append(match.group(1))
            
    return list(set(imports))

def extract_symbols(content: str, language: str) -> List[str]:
    """Extracts function/class declarations from a code file."""
    if not content:
        return []
    symbols = []
    
    if language == "Python":
        content = clean_comments(content, "Python")
        symbols.extend(PY_CLASS.findall(content))
        symbols.extend(PY_FUNC.findall(content))
    elif language in ("JavaScript", "TypeScript"):
        content = clean_comments(content, "JavaScript")
        symbols.extend(JS_TS_CLASS.findall(content))
        symbols.extend(JS_TS_FUNC.findall(content))
        symbols.extend(JS_TS_CONST_ARROW.findall(content))
        symbols.extend(JS_TS_EXPORT_CONST.findall(content))
    elif language == "Go":
        content = clean_comments(content, "Go")
        symbols.extend(GO_FUNC.findall(content))
        
    # Deduplicate and return
    return list(set(symbols))

def resolve_python_import(import_name: str, current_file: str, all_files: Set[str]) -> Optional[str]:
    """Resolves a Python import statement to a file path in the repo."""
    # Handle relative imports: e.g. .utils, ..common.config
    current_dir = os.path.dirname(current_file)
    
    if import_name.startswith("."):
        # count leading dots
        dots_count = 0
        for char in import_name:
            if char == ".":
                dots_count += 1
            else:
                break
                
        # Move up the directory structure based on dots
        parts = current_dir.split("/") if current_dir else []
        # dot count: 1 dot = current directory, 2 dots = parent, etc.
        go_up = dots_count - 1
        if go_up > 0 and len(parts) >= go_up:
            parts = parts[:-go_up]
        base_dir = "/".join(parts)
        
        # relative modules suffix
        module_path = import_name[dots_count:].replace(".", "/")
        if base_dir:
            candidate_base = f"{base_dir}/{module_path}".strip("/")
        else:
            candidate_base = module_path.strip("/")
    else:
        # Absolute import
        candidate_base = import_name.replace(".", "/")
        
    # Build candidate bases (either relative to workspace root or direct parent directories)
    possible_bases = [candidate_base]
    if not import_name.startswith("."):
        parts = current_dir.split("/") if current_dir else []
        for i in range(1, len(parts) + 1):
            prefix = "/".join(parts[:i])
            possible_bases.append(f"{prefix}/{candidate_base}")
            
    for base in possible_bases:
        clean_base = base.strip("/")
        candidates = [
            f"{clean_base}.py",
            f"{clean_base}/__init__.py"
        ]
        for c in candidates:
            if c in all_files:
                return c
                
    return None

def resolve_js_ts_import(import_path: str, current_file: str, all_files: Set[str]) -> Optional[str]:
    """Resolves a JS/TS relative import or module path to a file path in the repo."""
    candidates = []
    
    # 1. If relative import
    if import_path.startswith("."):
        current_dir = os.path.dirname(current_file)
        try:
            raw_path = os.path.normpath(os.path.join(current_dir, import_path)).replace("\\", "/")
            if raw_path.startswith("."):
                raw_path = raw_path.lstrip("./")
            candidates.append(raw_path)
        except Exception:
            pass
    else:
        # 2. If aliased or absolute-like (e.g. "@/components/Navbar", "components/Navbar")
        clean_import = import_path.lstrip("@/").lstrip("~/")
        candidates.append(clean_import)
        
        current_parts = current_file.split("/")
        if current_parts:
            # e.g., if current_file is frontend/src/components/Navbar.jsx
            for i in range(1, len(current_parts)):
                prefix = "/".join(current_parts[:i])
                candidates.append(f"{prefix}/{clean_import}")
                candidates.append(f"{prefix}/src/{clean_import}")
                
    # Add common extensions
    extensions = ["", ".js", ".ts", ".jsx", ".tsx", ".d.ts", "/index.js", "/index.ts", "/index.jsx", "/index.tsx"]
    for c in list(candidates):
        for ext in extensions:
            c_clean = f"{c}{ext}".replace("//", "/").strip("/")
            if c_clean in all_files:
                return c_clean
                
    return None

def resolve_go_import(import_path: str, all_files: Set[str], dir_to_file: Optional[Dict[str, str]] = None) -> Optional[str]:
    """Resolves Go import paths (which are package paths) via O(1) index or suffix check."""
    if dir_to_file:
        parts = import_path.split("/")
        for i in range(len(parts)):
            sub = "/".join(parts[i:])
            if sub in dir_to_file:
                return dir_to_file[sub]
    for f in all_files:
        f_dir = os.path.dirname(f)
        if f_dir and import_path.endswith(f_dir):
            return f
    return None

def resolve_import(import_str: str, current_file: str, language: str, all_files: Set[str], dir_to_file: Optional[Dict[str, str]] = None) -> Optional[str]:
    """Dispatches resolution to appropriate language helper."""
    if language == "Python":
        return resolve_python_import(import_str, current_file, all_files)
    elif language in ("JavaScript", "TypeScript"):
        return resolve_js_ts_import(import_str, current_file, all_files)
    elif language == "Go":
        return resolve_go_import(import_str, all_files, dir_to_file=dir_to_file)
    return None

def build_dependency_graph(repo_id: int):
    """
    Parses code files from the DB, resolves imports to edges,
    computes centrality, and writes results to the database.
    """
    logger.info(f"Building dependency graph for repository ID {repo_id}...")
    
    # 1. Load files from database
    with get_db_connection() as conn:
        rows = conn.execute(
            "SELECT path, language, content FROM files WHERE repo_id = ?",
            (repo_id,)
        ).fetchall()
        
    if not rows:
        logger.warning(f"No files found in DB for repository ID {repo_id}.")
        return
        
    all_files_map = {row["path"]: {"language": row["language"], "content": row["content"] or ""} for row in rows}
    all_paths = set(all_files_map.keys())
    dir_to_file = {os.path.dirname(p): p for p in all_paths if os.path.dirname(p)}
    
    # 2. Extract and resolve imports -> construct edges
    edges_to_insert = []
    edges_set = set() # Avoid duplicates
    
    for path, info in all_files_map.items():
        lang = info["language"]
        content = info["content"]
        if not content:
            continue
            
        # Parse raw imports
        raw_imports = []
        if lang == "Python":
            raw_imports = parse_python_imports(content)
        elif lang in ("JavaScript", "TypeScript"):
            raw_imports = parse_js_ts_imports(content)
        elif lang == "Go":
            raw_imports = parse_go_imports(content)
            
        # Resolve imports to in-repo files
        for imp in raw_imports:
            target = resolve_import(imp, path, lang, all_paths, dir_to_file=dir_to_file)
            if target and target != path: # No self-imports
                edge_key = (path, target)
                if edge_key not in edges_set:
                    edges_set.add(edge_key)
                    edges_to_insert.append({
                        "source": path,
                        "target": target,
                        "type": "import"
                    })
                    
    # 3. Compute Degree Centrality (dependents / in-degree scaled logarithmically)
    in_degree = {path: 0 for path in all_paths}
    out_degree = {path: 0 for path in all_paths}
    
    for edge in edges_to_insert:
        src = edge["source"]
        tgt = edge["target"]
        out_degree[src] += 1
        in_degree[tgt] += 1
        
    max_in = max(in_degree.values()) if in_degree else 0
    centrality_map = {}
    for path in all_paths:
        d = in_degree[path]
        if max_in > 0:
            centrality_map[path] = round(math.log1p(d) / math.log1p(max_in), 4)
        else:
            centrality_map[path] = 0.0
        
    # 4. Save Edges and Centrality to Database in bulk
    with get_db_connection() as conn:
        cursor = conn.cursor()
        
        # Clear existing edges for this repository
        cursor.execute("DELETE FROM edges WHERE repo_id = ?", (repo_id,))
        
        # Save edges in bulk
        logger.info(f"Saving {len(edges_to_insert)} dependency edges...")
        edge_tuples = [(repo_id, e["source"], e["target"], e["type"]) for e in edges_to_insert]
        cursor.executemany(
            """
            INSERT OR IGNORE INTO edges (repo_id, source, target, type)
            VALUES (?, ?, ?, ?)
            """,
            edge_tuples
        )
            
        # Save centrality in bulk
        logger.info("Updating file centralities in bulk...")
        centrality_tuples = [(c, repo_id, p) for p, c in centrality_map.items()]
        cursor.executemany(
            "UPDATE files SET centrality = ? WHERE repo_id = ? AND path = ?",
            centrality_tuples
        )
            
    # 5. Extract symbols and construct Vocabulary
    logger.info("Extracting terminology vocabulary...")
    vocabulary_items = []
    
    for path, info in all_files_map.items():
        lang = info["language"]
        content = info["content"]
        
        # Add full path
        vocabulary_items.append({
            "term": path,
            "type": "path",
            "path": path
        })
        
        # Add basename (e.g. login.py and login)
        basename = os.path.basename(path)
        vocabulary_items.append({
            "term": basename,
            "type": "filename",
            "path": path
        })
        name_no_ext = os.path.splitext(basename)[0]
        if name_no_ext and name_no_ext != basename:
            vocabulary_items.append({
                "term": name_no_ext,
                "type": "filename",
                "path": path
            })
            
        # Add module directory
        parts = [p for p in path.split("/") if p]
        if len(parts) > 1:
            # Add top module
            vocabulary_items.append({
                "term": parts[0],
                "type": "module",
                "path": path
            })
            # Add full directory path (minus filename)
            dir_path = "/".join(parts[:-1])
            vocabulary_items.append({
                "term": dir_path,
                "type": "module",
                "path": path
            })
            
        # Extract Symbols from code
        symbols = extract_symbols(content, lang)
        for sym in symbols:
            vocabulary_items.append({
                "term": sym,
                "type": "symbol",
                "path": path
            })
            
    # Save vocabulary to repositories table as JSON
    with get_db_connection() as conn:
        conn.execute(
            "UPDATE repositories SET vocabulary = ? WHERE id = ?",
            (json.dumps(vocabulary_items), repo_id)
        )
        
    logger.info(f"Vocabulary constructed with {len(vocabulary_items)} items for repository ID {repo_id}.")
