import os
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

SERVICE_TOKEN = os.getenv("SERVICE_TOKEN", "streamsphere-dev-service-token-2026")

app = FastAPI(title="StreamSphere Media & Recommendations Service", version="1.0.0")


def verify_service_token(x_service_token: str | None) -> None:
    if x_service_token != SERVICE_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid service token")


class MediaValidateReq(BaseModel):
    filename: str
    mime_type: str
    size_bytes: int = Field(gt=0)
    resolution: str = "1080p"


class TranscodeReq(BaseModel):
    job_id: str
    slug: str


class CatalogItem(BaseModel):
    id: str
    title: str
    category: str
    content_type: str
    required_tier_rank: int
    poster_color: str
    release_year: int
    duration_seconds: int


class HistoryItem(BaseModel):
    content_id: str
    completed: bool = False


class RecommendReq(BaseModel):
    user_id: str
    catalog: list[CatalogItem]
    history: list[HistoryItem] = []


class AnalyticsReq(BaseModel):
    counts: dict[str, str]
    by_category: list[dict[str, str]]


@app.get("/health")
def health():
    return {"status": "ok", "service": "streamsphere-py"}


@app.post("/v1/media/validate")
def validate_media(req: MediaValidateReq, x_service_token: str | None = Header(default=None)):
    verify_service_token(x_service_token)
    allowed = {"video/mp4", "video/webm", "application/x-mpegURL"}
    valid = req.mime_type in allowed and req.size_bytes > 0
    profiles = ["1080p", "720p", "480p", "HLS"] if req.resolution in {"1080p", "4K"} else ["720p", "480p", "HLS"]
    return {
        "valid": valid,
        "scan_status": "CLEAN" if valid else "REJECTED",
        "recommended_profiles": profiles,
    }


@app.post("/v1/media/transcode")
def transcode_media(req: TranscodeReq, x_service_token: str | None = Header(default=None)):
    verify_service_token(x_service_token)
    return {
        "job_id": req.job_id,
        "status": "COMPLETED",
        "profiles": ["1080p", "720p", "480p", "HLS"],
        "thumbnails": [f"/cdn/sandbox/{req.slug}/thumb-01.jpg", f"/cdn/sandbox/{req.slug}/thumb-02.jpg"],
        "duration_ms": 380,
    }


@app.post("/v1/recommendations")
def recommend(req: RecommendReq, x_service_token: str | None = Header(default=None)):
    verify_service_token(x_service_token)
    watched_ids = {h.content_id for h in req.history}
    watched_cats = {c.category for c in req.catalog if c.id in watched_ids}

    scored = []
    for c in req.catalog:
        score = 50
        reason = "Trending on StreamSphere"
        if c.category in watched_cats and c.id not in watched_ids:
            score += 40
            reason = f"Because you watch {c.category}"
        elif c.id not in watched_ids:
            score += 15
        scored.append({**c.model_dump(), "score": score, "reason": reason})

    scored.sort(key=lambda x: (-x["score"], -x["release_year"]))
    return {"items": scored[:6], "engine": "fastapi-recommender"}


@app.post("/v1/analytics/summary")
def analytics_summary(req: AnalyticsReq, x_service_token: str | None = Header(default=None)):
    verify_service_token(x_service_token)
    c = req.counts
    completed = int(c.get("completed_jobs", "0"))
    failed = int(c.get("failed_jobs", "0"))
    total_jobs = completed + failed
    rate = 100 if total_jobs == 0 else round((completed / total_jobs) * 100)
    return {
        "total_content": int(c.get("total_content", "0")),
        "published_content": int(c.get("published_content", "0")),
        "active_streams": int(c.get("active_streams", "0")),
        "active_subs": int(c.get("active_subs", "0")),
        "expired_subs": int(c.get("expired_subs", "0")),
        "failed_jobs": failed,
        "completed_jobs": completed,
        "job_success_rate": rate,
        "by_category": [{"category": x["category"], "count": int(x["count"])} for x in req.by_category],
    }
