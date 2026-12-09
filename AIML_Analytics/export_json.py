"""Builds the 3 JSON payloads for the FastAPI teammate. All numbers come from the real pipeline."""
import json, datetime as dt
from config import *
from utils import num

def build(stats, info, metrics, table, matched):
    src = "synthetic_test_data" if TAG else "real_data"
    meta = {"data_source": src, "generated_at": dt.datetime.now().isoformat(timespec="seconds")}
    profiles = {}
    for pid, g in matched.sort_values("m_depth").groupby("profile_id"):   # one entry per Argo float profile
        profiles[str(pid)] = {"lat": num(g["lat"].iloc[0]), "lon": num(g["lon"].iloc[0]),
            "time": str(g["time"].iloc[0]), "depth_m": g["m_depth"].tolist(),
            **{c: [num(x) for x in g[c]] for c in ("model_temp", "obs_temp", "model_sal", "obs_sal")}}
    return {"stats_summary": {**meta, **stats},
            "comparison": {**meta, "matching": info, "summary_table": table, "profiles": profiles},
            "error_metrics": {**meta, **metrics}}

def write(payloads):
    JSON_OUT.mkdir(parents=True, exist_ok=True)
    for name, data in payloads.items():
        (JSON_OUT / f"{name}.json").write_text(json.dumps(data, indent=2))
