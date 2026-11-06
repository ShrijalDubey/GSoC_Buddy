import json
import re
import html
import os
from pathlib import Path

def clean_text(raw):
    if not raw:
        return ""
    clean = re.sub(r"<[^>]+>", " ", str(raw))
    clean = html.unescape(clean)
    clean = re.sub(r"\s+", " ", clean).strip()
    return clean

def norm(n):
    return re.sub(r"[^a-z0-9]", "", n.lower())

def make_slug(name):
    s = re.sub(r"[^a-zA-Z0-9]+", "-", name).strip("-").lower()
    return s or "org"

def main():
    root_dir = Path(__file__).resolve().parent.parent.parent
    util_dir = root_dir / "util"
    
    with open(util_dir / "gsoc_organizations_full.json", "r", encoding="utf-8") as f:
        full_orgs = json.load(f)

    with open(util_dir / "gsoc2026_organizations.json", "r", encoding="utf-8") as f:
        o26_orgs = json.load(f)

    aliases = {
        "apache software foundation": "the apache software foundation",
        "ceph": "ceph foundation",
        "gnu mailman": "gnu mailman project"
    }

    o26_map = {}
    for o in o26_orgs:
        n = o["name"].lower().strip()
        n = aliases.get(n, n)
        o26_map[norm(n)] = o

    merged = []
    all_years_set = set()

    for org in full_orgs:
        n_norm = norm(org["name"])
        o_26 = o26_map.get(n_norm)

        slug = o_26.get("slug") if o_26 else make_slug(org["name"])
        logo = org.get("image_url") or (o_26.get("logo_url") if o_26 else "")
        website = org.get("url") or (o_26.get("website_url") if o_26 else "")
        tagline = (o_26.get("tagline") if o_26 else "") or org.get("description", "")[:130]
        license_val = o_26.get("license") if o_26 else ""

        # Categories
        cats = []
        if org.get("category"):
            cats.append(org["category"])
        if o_26 and o_26.get("categories"):
            for c in o_26["categories"]:
                if c not in cats:
                    cats.append(c)
        if not cats:
            cats = ["Open Source"]

        # Technologies
        techs = list(org.get("technologies", []))
        if o_26 and o_26.get("tech_tags"):
            for t in o_26["tech_tags"]:
                if t not in techs:
                    techs.append(t)

        # Topics
        topics = list(org.get("topics", []))
        if o_26 and o_26.get("topic_tags"):
            for t in o_26["topic_tags"]:
                if t not in topics:
                    topics.append(t)

        # Source code / GitHub
        source_code = o_26.get("source_code") if o_26 else ""
        if not source_code:
            u = org.get("url") or ""
            if "github.com" in u:
                source_code = u

        # Ideas link & Guide link
        ideas_link = (o_26.get("ideas_link") if o_26 else "") or org.get("ideas_url") or ""
        guide_link = (o_26.get("contributor_guidance_url") if o_26 else "") or org.get("guide_url") or ""

        # Process Years & Projects
        raw_years = org.get("years", {})
        years_participated = sorted(list(raw_years.keys()), reverse=True)
        all_years_set.update(years_participated)

        total_projects = 0
        clean_years = {}
        for y, ydata in raw_years.items():
            projs = []
            for p in ydata.get("projects", []):
                curl = p.get("code_url")
                if not source_code and curl and "github.com" in curl:
                    m = re.match(r"(https?://github\.com/[^/]+/[^/#?]+)", curl)
                    if m:
                        source_code = m.group(1)
                projs.append({
                    "title": clean_text(p.get("title")),
                    "short_description": clean_text(p.get("short_description")),
                    "description": clean_text(p.get("description")),
                    "student_name": p.get("student_name") or "Contributor",
                    "code_url": p.get("code_url"),
                    "project_url": p.get("project_url")
                })
            num_p = ydata.get("num_projects", len(projs))
            total_projects += num_p
            clean_years[y] = {
                "num_projects": num_p,
                "projects_url": ydata.get("projects_url"),
                "projects": projs
            }

        # Contacts
        contacts = []
        seen_contacts = set()
        if org.get("contact_email"):
            em = org["contact_email"].replace("mailto:", "").strip()
            if em and em not in seen_contacts:
                seen_contacts.add(em)
                contacts.append({"name": "Email", "value": em})
        if org.get("mailing_list"):
            ml = org["mailing_list"].strip()
            if ml and ml not in seen_contacts:
                seen_contacts.add(ml)
                contacts.append({"name": "Mailing List", "value": ml})
        if org.get("irc_channel"):
            irc = org["irc_channel"].strip()
            if irc and irc not in seen_contacts:
                seen_contacts.add(irc)
                contacts.append({"name": "IRC / Chat", "value": irc})
        if o_26:
            for c in (o_26.get("contact_links", []) + o_26.get("direct_comm_methods", []) + o_26.get("social_comm_methods", [])):
                val = c.get("value", "").strip()
                if val and val not in seen_contacts:
                    seen_contacts.add(val)
                    contacts.append({"name": c.get("name", "Contact"), "value": val})

        merged.append({
            "name": org["name"],
            "slug": slug,
            "website_url": website,
            "logo_url": logo,
            "image_background_color": org.get("image_background_color", "#FFFFFF"),
            "tagline": tagline,
            "license": license_val,
            "description": clean_text(org.get("description")),
            "categories": cats,
            "category": cats[0] if cats else "Open Source",
            "tech_tags": techs,
            "technologies": techs,
            "topic_tags": topics,
            "topics": topics,
            "source_code": source_code,
            "ideas_link": ideas_link,
            "contributor_guidance_url": guide_link,
            "years": clean_years,
            "years_participated": years_participated,
            "total_projects": total_projects,
            "contact_links": contacts,
            "irc_channel": org.get("irc_channel") or "",
            "contact_email": org.get("contact_email") or "",
            "mailing_list": org.get("mailing_list") or "",
        })

    # Sort merged orgs: organizations participating in 2026 first, then alphabetically
    merged.sort(key=lambda o: (0 if "2026" in o["years_participated"] else 1, o["name"].lower()))

    # Summary version without deep project details for instant frontend load
    summary = []
    for o in merged:
        summary.append({
            "name": o["name"],
            "slug": o["slug"],
            "website_url": o["website_url"],
            "logo_url": o["logo_url"],
            "image_background_color": o["image_background_color"],
            "tagline": o["tagline"],
            "license": o["license"],
            "description": o["description"],
            "categories": o["categories"],
            "category": o["category"],
            "tech_tags": o["tech_tags"],
            "technologies": o["technologies"],
            "topic_tags": o["topic_tags"],
            "topics": o["topics"],
            "source_code": o["source_code"],
            "ideas_link": o["ideas_link"],
            "contributor_guidance_url": o["contributor_guidance_url"],
            "years_participated": o["years_participated"],
            "total_projects": o["total_projects"],
            "contact_links": o["contact_links"],
            "irc_channel": o["irc_channel"],
            "contact_email": o["contact_email"],
            "mailing_list": o["mailing_list"],
            "years_data": {
                y: {
                    "num_projects": ydata["num_projects"],
                    "projects_url": ydata["projects_url"]
                }
                for y, ydata in o["years"].items()
            }
        })

    # Write output files
    os.makedirs(root_dir / "backend" / "data", exist_ok=True)
    os.makedirs(root_dir / "frontend" / "public" / "data", exist_ok=True)
    os.makedirs(root_dir / "frontend" / "src" / "data", exist_ok=True)

    backend_all = root_dir / "backend" / "data" / "gsoc_organizations_all.json"
    frontend_public_all = root_dir / "frontend" / "public" / "data" / "gsoc_organizations_all.json"
    frontend_public_summary = root_dir / "frontend" / "public" / "data" / "gsoc_organizations_summary.json"
    frontend_src_summary = root_dir / "frontend" / "src" / "data" / "gsoc_organizations.json"

    with open(backend_all, "w", encoding="utf-8") as f:
        json.dump(merged, f, ensure_ascii=False, indent=2)

    with open(frontend_public_all, "w", encoding="utf-8") as f:
        json.dump(merged, f, ensure_ascii=False, indent=2)

    with open(frontend_public_summary, "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, separators=(',', ':'))

    with open(frontend_src_summary, "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, separators=(',', ':'))

    print(f"Successfully merged {len(merged)} organizations!")
    print(f"Years: {sorted(list(all_years_set), reverse=True)}")
    print(f"Total projects: {sum(o['total_projects'] for o in merged)}")
    print(f"Orgs with GitHub source: {sum(1 for o in merged if o['source_code'])}")
    print(f"Saved to:")
    print(f"  {backend_all} ({backend_all.stat().st_size / (1024*1024):.2f} MB)")
    print(f"  {frontend_public_all} ({frontend_public_all.stat().st_size / (1024*1024):.2f} MB)")
    print(f"  {frontend_src_summary} ({frontend_src_summary.stat().st_size / 1024:.2f} KB)")

if __name__ == "__main__":
    main()
