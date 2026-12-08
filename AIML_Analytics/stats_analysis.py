"""C. Statistics of temperature & salinity (overall + per depth level)."""
import numpy as np, pandas as pd
from config import *
from utils import depth_level, num

def describe(s):
    s = s.dropna()
    return {"count": int(s.size), "mean": num(s.mean()), "std": num(s.std()),
            "min": num(s.min()), "median": num(s.median()), "max": num(s.max())}

def run(model, argo):
    model, argo = model.copy(), argo.copy()
    out = {"variables": {}, "by_depth": []}
    for name, col in (("temperature", "temp"), ("salinity", "sal")):
        out["variables"][name] = {"model": describe(model[col]), "argo": describe(argo[col])}
    if {"u", "v"} <= set(model):                               # current speed = sqrt(u^2 + v^2)
        out["variables"]["current_speed"] = {"model": describe(np.hypot(model["u"], model["v"]))}
    for d in (model, argo): d["level"] = depth_level(d["depth"])
    for lv in DEPTH_LEVELS:
        row = {"depth": lv}
        for src, d in (("model", model), ("argo", argo)):
            g = d[d["level"] == lv]
            row.update({f"{src}_temp_mean": num(g["temp"].mean()), f"{src}_temp_std": num(g["temp"].std()),
                        f"{src}_sal_mean": num(g["sal"].mean()), f"{src}_n": int(g["temp"].notna().sum())})
        out["by_depth"].append(row)
    return out

if __name__ == "__main__":
    m, a = (pd.read_csv(PROC / f"{n}_clean.csv", parse_dates=["time"]) for n in ("model", "argo"))
    s = run(m, a)
    print(pd.DataFrame(s["by_depth"]).round(2).to_string()); print(s["variables"]["temperature"])
