"""SYNTHETIC test data ONLY - to test the code before real data arrives. NOT ocean findings."""
import numpy as np, pandas as pd
from config import *
rng = np.random.default_rng(42)
T = lambda z: 4 + 24 * np.exp(-z / 300)          # fake temperature profile (deg C)
S = lambda z: 35 + 0.8 * np.exp(-z / 200)        # fake salinity profile (PSU)

# fake "model": regular grid, 3 daily time steps
lat, lon = np.arange(8, 14.01, 0.25), np.arange(70, 76.01, 0.25)
times = pd.to_datetime(["2025-01-01 12:00", "2025-01-02 12:00", "2025-01-03 12:00"])
g = pd.MultiIndex.from_product([times, lat, lon, DEPTH_LEVELS],
                               names=["time", "latitude", "longitude", "depth"]).to_frame(index=False)
z, n = g["depth"].values, len(g)
g["thetao"] = T(z) + 0.2 - 0.1 * (g.latitude - 10) + rng.normal(0, .15, n)   # +0.2 built-in bias
g["so"] = S(z) - 0.03 + rng.normal(0, .03, n)
g["uo"], g["vo"] = rng.normal(0.2, .1, n), rng.normal(0.1, .1, n)
g.to_csv(RAW / "SYNTHETIC_model.csv", index=False)

# fake "Argo": 30 profiles at off-grid positions (+2 far away, +2 too late) with dirty values
rows = []
for pid in range(30):
    la, lo = rng.uniform(8, 14), rng.uniform(70, 76)
    if pid >= 28: la = 20.0                                     # outside model area -> must be rejected
    t = pd.Timestamp("2025-01-01 06:00") + pd.Timedelta(hours=float(rng.uniform(0, 48)))
    if pid in (26, 27): t = pd.Timestamp("2025-01-08")          # outside time tolerance
    for zz in np.sort(rng.uniform(3, 1990, 40)):
        rows.append([pid, t, la, lo, zz, T(zz) - 0.1 * (la - 10) + rng.normal(0, .3),
                     S(zz) + rng.normal(0, .05), 1, 1])
a = pd.DataFrame(rows, columns=["profile_id", "time", "latitude", "longitude", "pres", "temp", "psal",
                                "temp_qc", "psal_qc"])
bad = rng.choice(len(a), 40, replace=False)
a.loc[bad[:15], "temp"] = np.nan                                # missing values
a.loc[bad[15:20], "temp"] = 99999                               # fill value
a.loc[bad[20:30], "temp_qc"] = 4                                # Argo "bad" flag
a.loc[bad[30:], "psal"] = np.nan
a.to_csv(RAW / "SYNTHETIC_argo.csv", index=False)
print("Synthetic files written to", RAW)
