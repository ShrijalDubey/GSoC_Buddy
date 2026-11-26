"""
Builds a contributor skill profile from GitHub repos and scores issues/orgs for personal fit.
"""
import re
import json
import logging
import datetime
import httpx
from backend.db import get_db_connection

logger = logging.getLogger("gsoc_buddy.personalization")

def derive_github_profile(user_id: int, access_token: str):
    """
    Fetches the user's languages and topics from GitHub metadata,
    and updates their user profile record in PostgreSQL.
    """
    languages = []
    topics = []
    
    if access_token.startswith("mock_access_token") or user_id == 9919:
        # Mock profile details for development
        languages = ["Python", "Kotlin", "Java", "Markdown"]
        topics = ["Docker", "dependency-injection", "bug", "feature"]
        logger.info(f"Derived mock profile for user ID {user_id}")
    else:
        try:
            # Fetch user repos
            headers = {"Authorization": f"token {access_token}", "Accept": "application/vnd.github.v3+json"}
            repos_resp = httpx.get("https://api.github.com/user/repos?per_page=50&sort=updated", headers=headers, timeout=10.0)
            if repos_resp.status_code == 200:
                repos = repos_resp.json()
                lang_counts = {}
                topic_set = set()
                
                for r in repos:
                    # Collect main language
                    lang = r.get("language")
                    if lang:
                        lang_counts[lang] = lang_counts.get(lang, 0) + 1
                        
                    # Collect topics
                    repo_topics = r.get("topics", [])
                    for t in repo_topics:
                        topic_set.add(t)
                
                # Sort languages by frequency
                sorted_langs = sorted(lang_counts.items(), key=lambda x: x[1], reverse=True)
                languages = [l[0] for l in sorted_langs[:5]]
                topics = list(topic_set)[:10]
                logger.info(f"Successfully derived profile from GitHub for user ID {user_id}: langs={languages}, topics={topics}")
        except Exception as e:
            logger.error(f"Failed to derive GitHub profile for user ID {user_id}: {e}", exc_info=True)
            # Default fallback
            languages = ["Python", "JavaScript"]
            topics = []

    # Save to PostgreSQL user_profiles table
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    langs_json = json.dumps(languages)
    topics_json = json.dumps(topics)
    
    with get_db_connection() as conn:
        existing = conn.execute("SELECT user_id FROM user_profiles WHERE user_id = ?", (user_id,)).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE user_profiles 
                SET languages = ?, topics = ?, updated_at = ?
                WHERE user_id = ?
                """,
                (langs_json, topics_json, now, user_id)
            )
        else:
            conn.execute(
                """
                INSERT INTO user_profiles (user_id, languages, topics, manual_languages, manual_topics, manual_files, created_at, updated_at)
                VALUES (?, ?, ?, '[]', '[]', '[]', ?, ?)
                """,
                (user_id, langs_json, topics_json, now, now)
            )


def calculate_personalized_score(issue: dict, profile: dict) -> tuple[float, list[str]]:
    """
    Computes a personalized match score and human-readable reasons
    for an issue based on the user's skill profile.
    """
    user_langs = set([l.lower() for l in profile.get("languages", [])] + [l.lower() for l in profile.get("manual_languages", [])])
    user_topics = set([t.lower() for t in profile.get("topics", [])] + [t.lower() for t in profile.get("manual_topics", [])])
    user_files = [f.lower() for f in profile.get("manual_files", [])]
    
    boost = 0.0
    reasons = []
    
    # 1. Check file language matches
    lang_extensions = {
        "python": [".py"],
        "kotlin": [".kt"],
        "java": [".java"],
        "go": [".go"],
        "javascript": [".js", ".jsx"],
        "typescript": [".ts", ".tsx"],
        "html": [".html"],
        "css": [".css"],
        "markdown": [".md"],
        "c++": [".cpp", ".h", ".cc", ".cxx"],
        "c": [".c", ".h"]
    }
    
    issue_languages = set()
    for m in issue.get("mappings", []):
        path_lower = m.get("file_path", "").lower()
        for lang, exts in lang_extensions.items():
            if any(path_lower.endswith(ext) for ext in exts):
                issue_languages.add(lang)
                
    matched_langs = []
    for l in user_langs:
        if l in issue_languages:
            # Find the original case from profile or capitalised
            matched_langs.append(l.capitalize() if l != "javascript" and l != "typescript" else ("JavaScript" if l == "javascript" else "TypeScript"))
            
    if matched_langs:
        boost += 0.3
        reasons.append(f"Matches language: {', '.join(matched_langs)}")
        
    # 2. Check label/topic matches (using word boundary to prevent partial word collisions)
    issue_labels_lower = [label.lower() for label in issue.get("labels", [])]
    matched_topics = []
    for t in user_topics:
        t_clean = t.strip()
        if not t_clean:
            continue
        pattern = rf"\b{re.escape(t_clean)}\b"
        if any(re.search(pattern, label) for label in issue_labels_lower):
            matched_topics.append(t)
            
    if matched_topics:
        boost += 0.2
        reasons.append(f"Matches topic: {', '.join(matched_topics)}")
        
    # 3. Check preferred file path pattern matches
    matched_paths = False
    for user_file_pat in user_files:
        for m in issue.get("mappings", []):
            if user_file_pat in m.get("file_path", "").lower():
                matched_paths = True
                break
        if matched_paths:
            break
            
    if matched_paths:
        boost += 0.4
        reasons.append("Matches preferred files")

    # 4. Check domain & role match bonuses
    user_domains = set([d.lower() for d in profile.get("domains", [])])
    if user_domains:
        matched_doms = []
        for dom in user_domains:
            if any(dom in label for label in issue_labels_lower):
                matched_doms.append(dom.title())
        if matched_doms:
            boost += 0.25
            reasons.append(f"Matches domain: {', '.join(matched_doms)}")

    user_roles = set([r.lower() for r in profile.get("roles", [])])
    if "docs" in user_roles and any("doc" in l for l in issue_labels_lower):
        boost += 0.2
        reasons.append("Matches documentation role")
    if "testing" in user_roles and any("test" in l for l in issue_labels_lower):
        boost += 0.2
        reasons.append("Matches testing role")

    # 5. Check experience alignment
    exp = profile.get("experience", "beginner").lower()
    if exp == "beginner" and issue.get("difficulty") == "easy":
        boost += 0.15
        reasons.append("Beginner-friendly issue")
        
    base_score = float(issue.get("first_pr_confidence") or 0.0)
    # Balanced blend: 75% base confidence + 25% personal match boost (capped at 1.0)
    total_score = min(1.0, round(0.75 * base_score + 0.25 * min(1.0, boost), 4))
    
    return total_score, reasons
