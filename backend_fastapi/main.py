"""
BriefReady — Companion Python FastAPI + SQLite reference backend.
Mirrors the live Express/TypeScript backend running on port 3000 inside AI Studio.

Run locally:
    cd backend_fastapi
    pip install -r requirements.txt
    uvicorn main:app --reload --port 8000
"""
import json
import os
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from models import BriefItem, CreateBriefRequest, ReplyRequest, UpdateItemRequest

load_dotenv()

DB_PATH = os.getenv("BRIEFREADY_DB", "briefready.db")
VAGUE_TERMS = ("modern", "simple", "clean", "quickly", "soon", "asap", "urgent", "before the festival", "jaldi")

GAP_CHECKLIST = [
    ("project_scope", "Project scope", 1, "What is the main goal of this project?"),
    ("pages_features", "Pages and features", 1, "Which exact pages and features do you need in version 1?"),
    ("deadline", "Deadline", 1, "What exact date must the website be live?"),
    ("content_assets", "Content and assets", 2, "Who will provide the text, images, and photos, and by when?"),
    ("definition_of_done", "Definition of Done", 2, "What must work for you to consider the project finished?"),
    ("visual_style", "Design and visual style", 2, "Which two websites represent the visual style you want?"),
    ("client_responsibilities", "Client responsibilities", 3, "Who will review drafts and give final approval?"),
    ("technical_requirements", "Technical requirements", 3, "Do you own a domain/hosting or need integrations?"),
    ("dependencies", "Dependencies", 4, "Are there any external approvals or third-party blockers?"),
    ("budget", "Budget", 4, "What budget range have you set aside for this project?"),
]

app = FastAPI(title="BriefReady API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("ALLOWED_ORIGIN", "http://localhost:3000")],
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS briefs (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            payload TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    return conn


def verify_quote(quote: str | None, source_texts: list[str]) -> tuple[bool, str | None]:
    if not quote:
        return False, None
    cleaned = quote.strip().strip("\"'“”")
    if len(cleaned) < 2:
        return False, None
    for text in reversed(source_texts):
        idx = text.lower().find(cleaned.lower())
        if idx != -1:
            return True, text[idx : idx + len(cleaned)]
    return False, None


def detect_vague(quote: str) -> list[str]:
    lower = quote.lower()
    return [term for term in VAGUE_TERMS if re.search(rf"\b{re.escape(term)}\b", lower)]


@app.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "ai_configured": bool(os.getenv("GEMINI_API_KEY"))}


@app.get("/briefs")
def list_briefs() -> dict[str, Any]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT payload FROM briefs ORDER BY updated_at DESC"
        ).fetchall()
    return {"briefs": [json.loads(r[0]) for r in rows]}


@app.get("/briefs/{brief_id}")
def get_brief(brief_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT payload FROM briefs WHERE id = ?", (brief_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Brief not found")
    return {"brief": json.loads(row[0])}


@app.post("/briefs", status_code=201)
def create_brief(req: CreateBriefRequest) -> dict[str, Any]:
    text = req.text.strip()
    now = datetime.now(timezone.utc).isoformat()
    brief_id = f"brief_{uuid.uuid4().hex[:8]}"
    items: list[BriefItem] = []

    # Deterministic baseline extraction (plug in Gemini structured output in production)
    found_keys: set[str] = set()
    if re.search(r"\bwebsite\b", text, re.I):
        ok, exact = verify_quote("website", [text])
        if ok and exact:
            found_keys.add("project_scope")
            items.append(
                BriefItem(
                    id=f"item_{uuid.uuid4().hex[:8]}",
                    category_key="project_scope",
                    category="Project scope",
                    value="Website deliverable",
                    label="confirmed",
                    source_quote=exact,
                    quote_verified=True,
                    priority=1,
                )
            )
    vague_hits = detect_vague(text)
    if any(t in ("modern", "simple", "clean") for t in vague_hits):
        term = next(t for t in vague_hits if t in ("modern", "simple", "clean"))
        _, exact = verify_quote(term, [text])
        found_keys.add("visual_style")
        items.append(
            BriefItem(
                id=f"item_{uuid.uuid4().hex[:8]}",
                category_key="visual_style",
                category="Design and visual style",
                value=f'Style described as "{term}"',
                label="unclear",
                source_quote=exact,
                quote_verified=bool(exact),
                vague_terms=[term],
                question="Which two websites represent the visual style you want?",
                priority=2,
            )
        )
    if any(t in ("quickly", "soon", "asap", "urgent", "before the festival") for t in vague_hits):
        term = next(t for t in vague_hits if t in ("quickly", "soon", "asap", "urgent", "before the festival"))
        _, exact = verify_quote(term, [text])
        found_keys.add("deadline")
        items.append(
            BriefItem(
                id=f"item_{uuid.uuid4().hex[:8]}",
                category_key="deadline",
                category="Deadline",
                value=f'Timing stated as "{term}"',
                label="unclear",
                source_quote=exact,
                quote_verified=bool(exact),
                vague_terms=[term],
                question="What exact date must the website be live?",
                priority=1,
            )
        )

    for key, cat, prio, q in GAP_CHECKLIST:
        if key not in found_keys:
            items.append(
                BriefItem(
                    id=f"item_{uuid.uuid4().hex[:8]}",
                    category_key=key,
                    category=cat,
                    value="To be confirmed",
                    label="missing",
                    question=q,
                    priority=prio,
                )
            )

    record = {
        "id": brief_id,
        "title": "Client Request",
        "created_at": now,
        "updated_at": now,
        "messages": [{"id": "msg_initial", "role": "initial", "text": text, "created_at": now}],
        "items": [i.model_dump() for i in items],
    }
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO briefs (id, title, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (brief_id, record["title"], json.dumps(record), now, now),
        )
    return {"brief": record}


@app.patch("/briefs/{brief_id}/items/{item_id}")
def update_item(brief_id: str, item_id: str, req: UpdateItemRequest) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT payload FROM briefs WHERE id = ?", (brief_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Brief not found")
        record = json.loads(row[0])
        source_texts = [m["text"] for m in record["messages"]]
        target = next((it for it in record["items"] if it["id"] == item_id), None)
        if not target:
            raise HTTPException(status_code=404, detail="Item not found")

        if req.value is not None:
            target["value"] = req.value
        if req.source_quote is not None:
            ok, exact = verify_quote(req.source_quote, source_texts)
            target["source_quote"] = exact if ok else req.source_quote
            target["quote_verified"] = ok
        if req.label is not None:
            if req.label == "confirmed" and not target.get("quote_verified"):
                target["label"] = "unclear"
                target["downgrade_reason"] = "Exact quote not found in client text."
            else:
                target["label"] = req.label
        if req.client_answer is not None:
            target["client_answer"] = req.client_answer
        if req.question is not None:
            target["question"] = req.question

        now = datetime.now(timezone.utc).isoformat()
        record["updated_at"] = now
        conn.execute(
            "UPDATE briefs SET payload = ?, updated_at = ? WHERE id = ?",
            (json.dumps(record), now, brief_id),
        )
    return {"brief": record, "item": target}


@app.post("/briefs/{brief_id}/reply")
def merge_reply(brief_id: str, req: ReplyRequest) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT payload FROM briefs WHERE id = ?", (brief_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Brief not found")
        record = json.loads(row[0])
        now = datetime.now(timezone.utc).isoformat()
        record["messages"].append(
            {"id": f"msg_{uuid.uuid4().hex[:8]}", "role": "reply", "text": req.text.strip(), "created_at": now}
        )
        record["updated_at"] = now
        conn.execute(
            "UPDATE briefs SET payload = ?, updated_at = ? WHERE id = ?",
            (json.dumps(record), now, brief_id),
        )
    return {"brief": record}


@app.delete("/briefs/{brief_id}")
def delete_brief(brief_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM briefs WHERE id = ?", (brief_id,))
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="Brief not found")
    return {"deleted": True, "id": brief_id}
