
import json
from pathlib import Path

from fastapi import APIRouter, HTTPException


router = APIRouter(
    prefix="/api/comparison",
    tags=["AI/ML Analytics"]
)

# Locate the project root, then the analytics JSON folder
PROJECT_ROOT = Path(__file__).resolve().parents[2]

JSON_FOLDER = (
    PROJECT_ROOT
    / "AIML_Analytics"
    / "outputs"
    / "json"
)


@router.get("/")
def get_comparison_results():

    files = {
        "comparison": "comparison.json",
        "error_metrics": "error_metrics.json",
        "stats_summary": "stats_summary.json",
    }

    results = {}

    try:
        for key, filename in files.items():
            file_path = JSON_FOLDER / filename

            with open(file_path, "r", encoding="utf-8") as file:
                results[key] = json.load(file)

    except FileNotFoundError:
        raise HTTPException(
            status_code=503,
            detail="Analytics results are currently unavailable."
        )

    except json.JSONDecodeError:
        raise HTTPException(
            status_code=500,
            detail="Analytics JSON file contains invalid data."
        )

    return results
