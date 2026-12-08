"""E + F. Model-vs-observation comparison and error metrics (error = MODEL - OBSERVATION)."""
import numpy as np, pandas as pd
from utils import depth_level, num

def metrics(obs, mod):
    d = pd.DataFrame({"o": np.asarray(obs), "m": np.asarray(mod)}).dropna()   # only complete pairs
    r = {"n": int(len(d)), "mae": None, "rmse": None, "bias": None, "pearson_r": None}
    if d.empty: return r
    e = d["m"] - d["o"]                                        # error of every pair
    r.update(mae=num(e.abs().mean()),                          # MAE  = mean(|error|)
             rmse=num(np.sqrt((e ** 2).mean())),               # RMSE = sqrt(mean(error^2))
             bias=num(e.mean()))                               # MBE  = mean(error): + means model too high
    if len(d) > 2 and d["o"].std() > 0 and d["m"].std() > 0:
        r["pearson_r"] = num(d["o"].corr(d["m"]))
    return r

def label(r):
    return "N/A" if r is None else "HIGH" if r >= 0.9 else "MODERATE" if r >= 0.7 else "LOW"

VARS = (("temperature", "obs_temp", "model_temp", "degC"), ("salinity", "obs_sal", "model_sal", "PSU"))

def run(matched):
    m = matched.copy()
    m["err_temp"], m["err_sal"] = m["model_temp"] - m["obs_temp"], m["model_sal"] - m["obs_sal"]
    m["level"] = depth_level(m["m_depth"])
    res, table = {}, []
    for name, o, p, unit in VARS:
        r = metrics(m[o], m[p]); r["correlation_label"] = label(r["pearson_r"])
        r["by_depth"] = [{"depth": int(lv), **metrics(g[o], g[p])} for lv, g in m.groupby("level")]
        res[name] = r
        pair = m[[o, p]].dropna()                              # same pairs as the metrics
        table.append({"variable": name, "unit": unit, "model_mean": num(pair[p].mean()),
                      "argo_mean": num(pair[o].mean()), "delta": num((pair[p] - pair[o]).mean())})
    return m, res, table

if __name__ == "__main__":
    from config import PROC
    m, res, table = run(pd.read_csv(PROC / "matched.csv"))
    print(table); print({k: {x: v[x] for x in ("n", "mae", "rmse", "bias", "pearson_r")} for k, v in res.items()})
