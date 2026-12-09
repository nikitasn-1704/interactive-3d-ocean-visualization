"""B. Cleaning + quality checks. Run:  python clean_data.py"""
import numpy as np, pandas as pd
from config import *
from load_data import load_all

def clean(df, name):
    df = df.copy(); n0 = len(df)
    df["time"] = pd.to_datetime(df["time"], errors="coerce", utc=True).dt.tz_localize(None)
    for c in df.columns:                                       # text/odd values -> NaN
        if c not in ("time", "profile_id"): df[c] = pd.to_numeric(df[c], errors="coerce")
    for c in ("temp", "sal", "u", "v"):                        # fill codes (e.g. 99999) -> NaN
        if c in df: df[c] = df[c].where(~df[c].isin(FILL_VALUES))
    for v in ("temp", "sal"):                                  # Argo QC: keep only trusted flags
        if f"{v}_qc" in df: df.loc[~df[f"{v}_qc"].isin(QC_GOOD), v] = np.nan
    df["lon"] = ((df["lon"] + 180) % 360) - 180                # unify longitude to -180..180
    df = df.dropna(subset=["time", "lat", "lon", "depth"])     # a point without position = useless
    df = df[df["lat"].between(-90, 90) & df["depth"].between(*PLAUSIBLE["depth"])]
    for v, (lo, hi) in PLAUSIBLE.items():                      # physically impossible -> NaN
        if v != "depth" and v in df: df.loc[(df[v] < lo) | (df[v] > hi), v] = np.nan
    key = [c for c in ("profile_id", "time", "lat", "lon", "depth") if c in df]
    df = df.drop_duplicates(subset=key)
    vars_ = [c for c in ("temp", "sal", "u", "v") if c in df]
    print(f"[{name}] rows {n0} -> {len(df)} | missing % per variable:")
    print((df[vars_].isna().mean() * 100).round(2).to_string())
    return df.reset_index(drop=True)

if __name__ == "__main__":
    m, a = load_all()
    PROC.mkdir(parents=True, exist_ok=True)
    clean(m, "model").to_csv(PROC / "model_clean.csv", index=False)
    clean(a, "argo").to_csv(PROC / "argo_clean.csv", index=False)
