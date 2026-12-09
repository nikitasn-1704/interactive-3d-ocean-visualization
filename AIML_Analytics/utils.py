import numpy as np, pandas as pd
from config import DEPTH_LEVELS, DEPTH_TOL_ABS, DEPTH_TOL_REL

def to_days(t):
    """Datetime column -> float days since 1970, so time gaps are simple subtraction."""
    return (pd.to_datetime(t) - pd.Timestamp("1970-01-01")) / pd.Timedelta("1D")

def nearest(values, grid):
    """For every value, return the closest number that exists in `grid` (fast, sorted search)."""
    grid = np.sort(np.unique(np.asarray(grid, dtype=float)))
    v = np.asarray(values, dtype=float)
    if len(grid) == 1:
        return np.full(v.shape, grid[0])
    i = np.clip(np.searchsorted(grid, v), 1, len(grid) - 1)   # position just right of v
    left, right = grid[i - 1], grid[i]
    return np.where(np.abs(v - left) <= np.abs(v - right), left, right)

def depth_level(depth):
    """Snap depths to the frontend DEPTH_LEVELS; depths too far from any level become NaN."""
    d = np.asarray(depth, dtype=float)
    lv = nearest(d, DEPTH_LEVELS)
    ok = np.abs(d - lv) <= np.maximum(DEPTH_TOL_ABS, DEPTH_TOL_REL * lv)
    return np.where(ok, lv, np.nan)

def num(x):
    """NaN -> None, so JSON stays valid (JSON has no NaN)."""
    return None if x is None or pd.isna(x) else float(x)
