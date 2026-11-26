"""
Parses CONTRIBUTING.md for a repository into a short contributor checklist.
"""
import html
import re
from typing import Dict, Any
from backend.db import get_db_connection

# Keyword regex for extracting rule-based bullet points from CONTRIBUTING.md
RULE_KEYWORDS = re.compile(
    r"\b(commit|commits|committing|format|formats|formatting|formatter|test|tests|testing|lint|lints|linting|linter|pr|prs|branch|branches|sign|signs|signing|run|runs|running|build|builds|building|style|styles|styling|ci|check|checks|checking|license|licenses|guideline|guidelines)\b",
    re.IGNORECASE
)

# List marker cleaners
LIST_MARKER_CLEANER = re.compile(r"^[-*+\d\.\s\[\]xX]+(.*?)$")

def extract_checklist(repo_id: int) -> Dict[str, Any]:
    """
    Scans files in SQLite for contribution guidelines, checks for existence,
    extracts actionable rule bullet points from CONTRIBUTING.md, and escapes them for security (7.3).
    """
    with get_db_connection() as conn:
        rows = conn.execute(
            "SELECT path, content FROM files WHERE repo_id = ?",
            (repo_id,)
        ).fetchall()
        
    files_present = {
        "readme": False,
        "contributing": False,
        "license": False,
        "code_of_conduct": False,
        "pr_template": False,
        "issue_template": False
    }
    
    contributing_content = None
    
    for row in rows:
        path_lower = row["path"].lower()
        if "readme" in path_lower:
            files_present["readme"] = True
        if "contributing.md" in path_lower or "contributing.txt" in path_lower or "contributing" in path_lower:
            files_present["contributing"] = True
            if row["content"]:
                contributing_content = row["content"]
        elif "license" in path_lower or "licence" in path_lower:
            files_present["license"] = True
        elif "code_of_conduct" in path_lower:
            files_present["code_of_conduct"] = True
        elif "pull_request_template" in path_lower or "pr_template" in path_lower:
            files_present["pr_template"] = True
        elif "issue_template" in path_lower:
            files_present["issue_template"] = True
            
    guidelines_checklist = []
    
    if contributing_content:
        # Split content into lines and look for lists
        lines = contributing_content.splitlines()
        for line in lines:
            line_str = line.strip()
            # Look for lines that look like list items
            if line_str.startswith(("-", "*", "+", "1.", "2.", "3.", "4.", "5.", "6.", "7.", "8.", "9.")):
                # Filter lines containing keywords indicating rules/guidelines
                if RULE_KEYWORDS.search(line_str):
                    # Clean the list markers
                    match = LIST_MARKER_CLEANER.match(line_str)
                    if match:
                        cleaned_line = match.group(1).strip()
                        if cleaned_line:
                            # 7.3: Strictly escape user content to avoid script injections (XSS)
                            sanitized = html.escape(cleaned_line)
                            # Limit line length to be reasonable
                            if len(sanitized) > 200:
                                sanitized = sanitized[:197] + "..."
                            if sanitized not in guidelines_checklist:
                                guidelines_checklist.append(sanitized)
                                
            # Limit the checklist length to avoid memory bloat
            if len(guidelines_checklist) >= 15:
                break
                
    # If no rule lines are found but CONTRIBUTING is present, provide a general link/indication
    if files_present["contributing"] and not guidelines_checklist:
        guidelines_checklist.append("CONTRIBUTING guidelines file exists in repository. Refer to it for setup guidance.")
        
    return {
        "guidelines": guidelines_checklist,
        "files_present": files_present
    }
