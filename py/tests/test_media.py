from fastapi.testclient import TestClient
from app.main import SERVICE_TOKEN, app

client = TestClient(app)


def test_health():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_requires_service_token():
    r = client.post("/v1/media/validate", json={"filename": "a.mp4", "mime_type": "video/mp4", "size_bytes": 2048})
    assert r.status_code == 401


def test_validate_and_transcode():
    headers = {"X-Service-Token": SERVICE_TOKEN}
    r = client.post(
        "/v1/media/validate",
        headers=headers,
        json={"filename": "movie.mp4", "mime_type": "video/mp4", "size_bytes": 500000, "resolution": "4K"},
    )
    assert r.status_code == 200
    assert r.json()["valid"] is True
    assert "1080p" in r.json()["recommended_profiles"]

    t = client.post("/v1/media/transcode", headers=headers, json={"job_id": "j1", "slug": "orbital"})
    assert t.status_code == 200
    assert t.json()["status"] == "COMPLETED"


def test_recommendations_cold_start_and_history():
    headers = {"X-Service-Token": SERVICE_TOKEN}
    catalog = [
        {"id": "1", "title": "Space A", "category": "Sci-Fi", "content_type": "MOVIE", "required_tier_rank": 1, "poster_color": "#000", "release_year": 2026, "duration_seconds": 3600},
        {"id": "2", "title": "Space B", "category": "Sci-Fi", "content_type": "MOVIE", "required_tier_rank": 1, "poster_color": "#000", "release_year": 2025, "duration_seconds": 3600},
        {"id": "3", "title": "Doc C", "category": "Documentary", "content_type": "DOCUMENTARY", "required_tier_rank": 0, "poster_color": "#000", "release_year": 2025, "duration_seconds": 1800},
    ]
    r = client.post(
        "/v1/recommendations",
        headers=headers,
        json={"user_id": "u1", "catalog": catalog, "history": [{"content_id": "1", "completed": True}]},
    )
    assert r.status_code == 200
    items = r.json()["items"]
    assert items[0]["id"] == "2"
    assert "Sci-Fi" in items[0]["reason"]
