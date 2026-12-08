"""A. Load + inspect. Run:  python load_data.py"""
import pandas as pd
from pathlib import Path
from config import *

def read_file(path):
    path = Path(path)
    if path.suffix == ".nc":                      # NetCDF: gridded cube -> flat table
        import xarray as xr                       # only needed for NetCDF
        ds = xr.open_dataset(path)
        print(ds)                                 # shows dimensions, coordinates, variables, units
        return ds.to_dataframe().reset_index()    # one row per (time, depth, lat, lon)
    return pd.read_csv(path)                      # CSV: already a table

def standardise(df, colmap, name):
    """Keep only needed columns and rename YOUR names -> OUR names (time, lat, lon, depth, ...)."""
    keep = {}
    for ours, theirs in colmap.items():
        if theirs in df.columns: keep[theirs] = ours
        elif ours not in OPTIONAL:
            raise KeyError(f"[{name}] column '{theirs}' not found. Available: {list(df.columns)}")
    return df[list(keep)].rename(columns=keep)

def inspect(df, name):
    print(f"\n===== {name} =====\nshape: {df.shape}\n\ndtypes:\n{df.dtypes}")
    print(f"\nmissing values per column:\n{df.isna().sum()}\n\nhead:\n{df.head()}")
    print(f"\nsummary:\n{df.describe().T}")

def load_all():
    model = standardise(read_file(MODEL_FILE), MODEL_COLS, "model")
    argo = standardise(read_file(ARGO_FILE), ARGO_COLS, "argo")
    if "profile_id" not in argo:                  # no ID column? one profile = same time+lat+lon
        argo["profile_id"] = argo.groupby(["time", "lat", "lon"]).ngroup()
    return model, argo

if __name__ == "__main__":
    m, a = load_all()
    inspect(m, "MODEL"); inspect(a, "ARGO")
