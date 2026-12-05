import os
import subprocess
from datetime import datetime, timezone
from fpdf import FPDF

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
EVIDENCE = os.path.join(ROOT, "evidence")


def safe_latin(text: str) -> str:
    replacements = {
        "\u2014": "--",
        "\u2013": "-",
        "\u2022": "*",
        "\u2192": "->",
        "\u203a": ">",
        "\u00d7": "x",
        "\u2713": "[OK]",
        "\u2714": "[OK]",
        "\u2500": "-",
        "\u2502": "|",
        "\u251c": "+",
        "\u2514": "+",
        "\u250c": "+",
        "\u2510": "+",
        "\u2518": "+",
        "\u2524": "+",
        "\u252c": "+",
        "\u2534": "+",
        "\u253c": "+",
        "\u2264": "<=",
        "\u2265": ">=",
        "\u00b7": "*",
    }
    for k, v in replacements.items():
        text = text.replace(k, v)
    return text.encode("latin-1", errors="replace").decode("latin-1")


def read_text(rel_path: str, max_lines: int = 80) -> str:
    p = os.path.join(ROOT, rel_path)
    if not os.path.exists(p):
        return f"[Not captured yet: {rel_path}]"
    with open(p, "r", encoding="utf-8", errors="replace") as f:
        raw_lines = [ln.rstrip("\r\n") for ln in f.readlines()]
    lines = [ln for ln in raw_lines if ln.strip()]
    cleaned = []
    for ln in lines[:max_lines]:
        s = safe_latin(ln)
        s = "".join(ch for ch in s if ord(ch) >= 32 or ch == "\t")
        cleaned.append(s)
    if len(lines) > max_lines:
        cleaned.append(f"... ({len(lines) - max_lines} more lines in {rel_path})")
    return "\n".join(cleaned)


def collect_inventory():
    skip_dirs = {"node_modules", ".next", "dist", "__pycache__", ".pytest_cache", ".git", ".local-pglite", "video-tmp"}
    files = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in sorted(dirnames) if d not in skip_dirs]
        for fn in sorted(filenames):
            if fn.endswith((".mp4", ".pdf", ".webm", ".tsbuildinfo")):
                continue
            rel = os.path.relpath(os.path.join(dirpath, fn), ROOT).replace("\\", "/")
            files.append(rel)
    return files


class EvidencePDF(FPDF):
    def header(self):
        if self.page_no() == 1:
            return
        self.set_font("Helvetica", "B", 8)
        self.set_text_color(100, 116, 139)
        self.cell(0, 6, "StreamSphere (Project 14) -- Submission Evidence & Audit Report", align="L")
        self.cell(0, 6, f"Page {self.page_no()}", align="R", new_x="LMARGIN", new_y="NEXT")
        self.set_draw_color(226, 232, 240)
        self.line(10, 14, 200, 14)
        self.ln(3)

    def section_title(self, title: str):
        self.ln(3)
        self.set_fill_color(30, 41, 59)
        self.set_text_color(255, 255, 255)
        self.set_font("Helvetica", "B", 11)
        self.cell(0, 8, safe_latin(f"  {title}"), fill=True, new_x="LMARGIN", new_y="NEXT")
        self.set_fill_color(255, 255, 255)
        self.set_text_color(15, 23, 42)
        self.ln(2)

    def sub_title(self, title: str):
        self.ln(2)
        self.set_font("Helvetica", "B", 10)
        self.set_text_color(36, 87, 197)
        self.cell(0, 6, safe_latin(title), new_x="LMARGIN", new_y="NEXT")
        self.set_text_color(15, 23, 42)

    def body_para(self, text: str):
        self.set_font("Helvetica", "", 9.2)
        self.multi_cell(0, 4.8, safe_latin(text))
        self.ln(1)

    def log_block(self, title: str, text: str):
        self.sub_title(title)
        self.set_fill_color(248, 250, 252)
        self.set_font("Courier", "", 7.2)
        self.multi_cell(0, 3.6, safe_latin(text), border=1, fill=True)
        self.ln(2)


def build_pdf():
    pdf = EvidencePDF()
    pdf.set_auto_page_break(auto=True, margin=15)

    # === COVER PAGE ===
    pdf.add_page()
    pdf.ln(18)
    pdf.set_font("Helvetica", "B", 24)
    pdf.set_text_color(36, 87, 197)
    pdf.cell(0, 12, "StreamSphere (Project 14)", align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 13)
    pdf.set_text_color(51, 65, 85)
    pdf.cell(0, 8, "Video Content, Playback Entitlements & Subscription Platform", align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)
    pdf.set_font("Helvetica", "I", 10)
    pdf.cell(0, 6, "Submission Evidence, Test Logs, Architecture & Role Walkthrough Report", align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(8)
    pdf.set_font("Helvetica", "", 9.5)
    pdf.cell(0, 6, f"Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}", align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.cell(0, 6, "GitHub: https://github.com/DeeppParmar/StreamSpare", align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.cell(0, 6, "Supabase Project: streamsphere (tjopkcmzpixxmerjvyrd, ap-south-1)", align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(10)

    # === SECTION 1: EXECUTIVE SUMMARY & ARCHITECTURE ===
    pdf.section_title("1. Executive Summary & System Architecture")
    pdf.body_para(
        "StreamSphere is a multi-role OTT streaming, playback entitlement, media processing, and subscription "
        "platform built for Project 14. It combines a Next.js App Router frontend (web/), a modular Node.js/Express "
        "REST API (api/), a Python FastAPI media validation & recommendation service (py/ + api/py/index.py), and "
        "PostgreSQL (Supabase in production with RLS enabled across all 19 tables, and PGlite fallback locally)."
    )
    pdf.body_para(
        "Domain-Specific Capstone Proof: Expired subscribers are blocked server-side at BOTH playback authorization "
        "(POST /api/v1/playback/authorize -> 403 SUBSCRIPTION_EXPIRED) and signed manifest verification "
        "(GET /api/v1/stream/manifest -> checks live subscription status & revokes stale playback sessions, blocking "
        "replay of previously issued signed playback URLs). Concurrent device limits and idempotent transcoding jobs "
        "are enforced in PostgreSQL transactions."
    )

    # === SECTION 2: MANDATORY ASSESSMENTS A01 - A15 COMPLIANCE MATRIX ===
    pdf.add_page()
    pdf.section_title("2. Mandatory Assessments Compliance Matrix (A01 - A15)")
    assessments = [
        ("A01", "Streaming frontend", "Role-differentiated Next.js App Router UI: /browse, /watch/[id], /playlists, /account, /studio, /ops, /support, /admin"),
        ("A02", "Streaming backend APIs", "Modular Express REST APIs (/api/v1/*): auth, catalog, media/upload, playback, progress, playlists, plans, ops, support, admin"),
        ("A03", "Media database", "3 SQL migrations (001-003): 19 tables with FK constraints, indexes, trgm search, append-only audit trigger, and RLS"),
        ("A04", "Streaming security", "scrypt passwords, JWT + refresh cookie rotation/reuse detection, RBAC across 5 roles, HMAC-SHA256 signed URLs"),
        ("A05", "Python media processing", "FastAPI /v1/media/validate & /v1/media/transcode with service-token auth + deterministic TypeScript fallback"),
        ("A06", "FastAPI recommendations", "Personalized ranking (/v1/recommendations) & analytics (/v1/analytics/summary) with cold-start fallback"),
        ("A07", "Playback session engine", "Device registration, plan concurrent-device limits, session heartbeats, expiry & live subscription enforcement"),
        ("A08", "Media integrations", "Sandbox CDN signed manifest, idempotent payment webhook (/webhooks/payment), email notification_logs"),
        ("A09", "Docker media infrastructure", "Multi-service docker-compose.yml (postgres, py, api, web) + .env.example"),
        ("A10", "Git media workflow", "Versioned migrations, optimistic locking on catalog updates, clean commit history on StreamSpare repo"),
        ("A11", "Streaming CI/CD", "GitHub Actions workflow (.github/workflows/ci.yml) + Vercel serverless config (vercel.json)"),
        ("A12", "Streaming testing", "API security/RBAC/device/capstone tests (5/5), Python pytest (4/4), Web test (1/1), Playwright E2E"),
        ("A13", "Streaming API docs", "OpenAPI 3.1 specification in docs/openapi.yaml covering all endpoints"),
        ("A14", "Streaming deployment", "Supabase Postgres provisioned (tjopkcmzpixxmerjvyrd) + Vercel serverless Next/Express/FastAPI setup"),
        ("A15", "Incident simulation", "Transcoding failure simulation (/ops/jobs/:id/fail) & retry recovery (/ops/jobs/:id/retry) + audit trail"),
    ]
    pdf.set_font("Helvetica", "B", 8.2)
    pdf.set_fill_color(241, 245, 249)
    pdf.cell(14, 6, "ID", border=1, fill=True)
    pdf.cell(44, 6, "Assessment", border=1, fill=True)
    pdf.cell(132, 6, "Implemented Evidence", border=1, fill=True, new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 7.8)
    for aid, name, desc in assessments:
        pdf.cell(14, 6, aid, border=1)
        pdf.cell(44, 6, safe_latin(name), border=1)
        pdf.cell(132, 6, safe_latin(desc), border=1, new_x="LMARGIN", new_y="NEXT")

    # === SECTION 3: REPOSITORY FILE INVENTORY & GIT HISTORY ===
    pdf.add_page()
    pdf.section_title("3. Repository File Inventory & Git Commit History")
    inventory = collect_inventory()
    groups = {
        "Database Migrations (db/)": [f for f in inventory if f.startswith("db/")],
        "Express Backend API (api/src/)": [f for f in inventory if f.startswith("api/src/")],
        "Python Media & Recommender Service (py/ & api/py/)": [f for f in inventory if f.startswith("py/") or f.startswith("api/py/")],
        "Next.js Frontend & Serverless Bridge (web/src/)": [f for f in inventory if f.startswith("web/src/")],
        "DevOps, CI/CD, Docs & Scripts": [f for f in inventory if f.startswith((".github/", "docs/", "scripts/")) or f in ("vercel.json", "docker-compose.yml", "package.json", "requirements.txt", "README.md", ".env.example")],
    }
    for gname, flist in groups.items():
        pdf.sub_title(f"{gname} ({len(flist)} files)")
        pdf.set_font("Courier", "", 7.0)
        pdf.multi_cell(0, 3.6, safe_latin(", ".join(flist) if flist else "None"), align="L")
        pdf.ln(1)

    try:
        git_log = subprocess.check_output(["git", "log", "--oneline", "-n", "15"], cwd=ROOT, text=True).strip()
    except Exception:
        git_log = "[git repository initialized]"
    pdf.log_block("GitHub Repository (https://github.com/DeeppParmar/StreamSpare) -- Commit History", git_log)

    # === SECTION 4: CAPTURED EXECUTION LOGS ===
    pdf.add_page()
    pdf.section_title("4. Captured Execution Logs & Verification Evidence")
    pdf.log_block("4.1 Express API Security, RBAC, Device Limit & Capstone Tests (evidence/api-tests.log)", read_text("evidence/api-tests.log", 75))
    pdf.log_block("4.2 Python FastAPI Media & Recommendations Tests (evidence/py-tests.log)", read_text("evidence/py-tests.log", 35))
    pdf.log_block("4.3 Next.js Web Auth Token Store Test (evidence/web-tests.log)", read_text("evidence/web-tests.log", 25))

    # === SECTION 5: KNOWN LIMITATIONS & MANUAL STEPS ===
    pdf.add_page()
    pdf.section_title("5. Known Limitations & Manual Production Steps")
    pdf.sub_title("Sandbox Boundaries (docs/LIMITATIONS.md)")
    pdf.body_para(read_text("docs/LIMITATIONS.md", 40))
    pdf.sub_title("Manual Production Deployment Steps (docs/MANUAL_STEPS.md)")
    pdf.body_para(read_text("docs/MANUAL_STEPS.md", 40))

    # === SECTION 6: ROLE-DIFFERENTIATED UI & E2E WALKTHROUGH SCREENSHOTS ===
    shots = [
        ("01-login.png", "Login Screen with All 5 Roles + Expired-Subscriber Test Account"),
        ("02-viewer-browse.png", "Viewer -- Catalog Discovery, Search & FastAPI Recommendations"),
        ("03-viewer-player.png", "Viewer -- Interactive HTML5 Video Player & Progress Sync"),
        ("04-viewer-playlists.png", "Viewer -- Playlists & Watch History"),
        ("05-viewer-account.png", "Viewer -- Subscription Plans & Registered Devices"),
        ("06-expired-blocked.png", "Capstone Security -- Expired Subscriber Blocked from Playback"),
        ("07-editor-studio.png", "Content Editor -- Content Studio, Media Upload & Publishing"),
        ("08-ops-analytics.png", "Media Ops Engineer -- Streaming & Category Analytics"),
        ("09-ops-job-retried.png", "Media Ops Engineer -- Failed Transcoding Job Retried & Completed"),
        ("10-support-desk.png", "Subscription Support -- Subscriber Lookup & Entitlement Override"),
        ("11-admin-users.png", "Administrator -- Users & Role Management"),
        ("12-admin-audit.png", "Administrator -- Append-Only Audit Log"),
    ]
    shots_dir = os.path.join(EVIDENCE, "screenshots")
    for idx in range(0, len(shots), 2):
        pdf.add_page()
        if idx == 0:
            pdf.section_title("6. Role-Differentiated UI & End-to-End Walkthrough Evidence")
        for fname, caption in shots[idx : idx + 2]:
            fpath = os.path.join(shots_dir, fname)
            if os.path.exists(fpath):
                pdf.sub_title(caption)
                pdf.image(fpath, w=180)
                pdf.ln(4)

    out_root = os.path.join(ROOT, "StreamSphere_Submission_Evidence.pdf")
    out_docs = os.path.join(ROOT, "docs", "StreamSphere_Submission_Evidence.pdf")
    out_dl = r"C:\Users\Abhi\Downloads\StreamSphere_Submission_Evidence.pdf"
    pdf.output(out_root)
    pdf.output(out_docs)
    pdf.output(out_dl)
    print(f"Generated PDF: {out_root} ({pdf.page_no()} pages)")
    print(f"Copied PDF:    {out_docs}")
    print(f"Copied PDF:    {out_dl}")


if __name__ == "__main__":
    build_pdf()
