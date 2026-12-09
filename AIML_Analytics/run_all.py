"""Run everything:  python run_all.py   (FastAPI teammate can also:  from run_all import run_pipeline)"""
import numpy as np
import clean_data, stats_analysis, match_data, compare, export_json, plots
from load_data import load_all
from config import PROC

def run_pipeline(make_plots=True):
    model, argo = load_all()
    model, argo = clean_data.clean(model, "model"), clean_data.clean(argo, "argo")
    stats = stats_analysis.run(model, argo)
    matched, info = match_data.run(model, argo)
    if matched.empty: raise SystemExit("No matches - check tolerances / region / time overlap in config.py")
    matched, metrics, table = compare.run(matched)
    matched.to_csv(PROC / "matched.csv", index=False)
    payloads = export_json.build(stats, info, metrics, table, matched)
    export_json.write(payloads)
    if make_plots: plots.make_all(matched)
    return payloads

if __name__ == "__main__":
    p = run_pipeline()
    print("\nDONE. Metrics:", {k: {x: p["error_metrics"][k][x] for x in ("n", "mae", "rmse", "bias", "pearson_r")}
                               for k in ("temperature", "salinity")})
