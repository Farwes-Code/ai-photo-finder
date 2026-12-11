from fastapi.testclient import TestClient

from app.config import settings
from app.main import app

client = TestClient(app)


def test_health_endpoint():
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "ai-photo-finder-ai-service"


def test_internal_status_requires_api_key():
    response = client.get("/internal/v1/status")
    assert response.status_code == 401


def test_internal_status_with_valid_api_key():
    response = client.get(
        "/internal/v1/status",
        headers={"X-Internal-Api-Key": settings.internal_api_key},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["framework"] == "FastAPI"
    assert "models_loaded" in data
