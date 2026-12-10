import json
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse


AIML_OUTPUTS_DIR = Path(__file__).resolve().parents[2] / "AIML_Analytics" / "outputs"
JSON_DIR = AIML_OUTPUTS_DIR / "json"
FIGURES_DIR = AIML_OUTPUTS_DIR / "figures"

router = APIRouter(tags=["AI/ML Analytics"])


def _load_json(filename: str) -> dict:
    path = JSON_DIR / filename
    if not path.exists():
        raise HTTPException(
            status_code=404,
            detail=f"Analytics output '{filename}' not found. Run AIML_Analytics/run_all.py first.",
        )
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _build_analytics_payload() -> dict:
    error_metrics = _load_json("error_metrics.json")
    comparison = _load_json("comparison.json")
    stats_summary = _load_json("stats_summary.json")

    matching = comparison.get("matching", {})
    data_source = error_metrics.get("data_source", "real_data")
    qc_status = (
        "Data Cleaned & QC Validated (Real Data)"
        if data_source == "real_data"
        else f"Validated ({data_source})"
    )

    profiles = [
        {
            "depth": row.get("depth"),
            "copernicus_temp": row.get("model_temp_mean"),
            "argo_temp": row.get("argo_temp_mean"),
            "copernicus_sal": row.get("model_sal_mean"),
            "argo_sal": row.get("argo_sal_mean"),
        }
        for row in stats_summary.get("by_depth", [])
        if row.get("depth") is not None
    ]

    return {
        "data_source": data_source,
        "generated_at": error_metrics.get("generated_at"),
        "datasets": "Copernicus Marine & Argo Floats",
        "matched_observations": matching.get(
            "matched_rows",
            error_metrics.get("temperature", {}).get("n"),
        ),
        "matched_profiles": matching.get("matched_profiles"),
        "qc_status": qc_status,
        "temperature": error_metrics.get("temperature", {}),
        "salinity": error_metrics.get("salinity", {}),
        "summary_table": comparison.get("summary_table", []),
        "profiles": profiles,
        "graph_urls": {
            "temperature": "/analytics/figures/comparison_panel.png",
            "salinity": "/analytics/figures/comparison_panel.png",
        },
    }


@router.get("/analytics")
def get_analytics(
    lat: float | None = Query(None),
    lon: float | None = Query(None),
):
    """Return precomputed AI/ML validation metrics and depth profiles for the frontend."""
    return _build_analytics_payload()


@router.get("/api/comparison/")
def get_comparison():
    """Return precomputed AI/ML comparison and error metrics."""
    return _build_analytics_payload()


@router.get("/analytics/figures/{filename}")
def get_analytics_figure(filename: str):
    """Serve pre-generated Matplotlib or Plotly analytics figures."""
    target = (FIGURES_DIR / filename).resolve()
    if target.parent != FIGURES_DIR.resolve() or not target.is_file():
        raise HTTPException(status_code=404, detail="Figure not found.")
    return FileResponse(target)
