"""config.py - the ONLY file you edit when real data arrives."""
from pathlib import Path
BASE = Path(__file__).parent
RAW, PROC = BASE / "data/raw", BASE / "data/processed"
FIG, JSON_OUT = BASE / "outputs/figures", BASE / "outputs/json"

# <-- CHANGE: paths to your real files (.csv or .nc). Defaults = SYNTHETIC test data.
MODEL_FILE = RAW / "SYNTHETIC_model.csv"
ARGO_FILE = RAW / "SYNTHETIC_argo.csv"
TAG = " [SYNTHETIC TEST DATA]" if "SYNTHETIC" in MODEL_FILE.name else ""

# <-- CHANGE: left = OUR fixed names (never edit), right = column name in YOUR file.
MODEL_COLS = {"time": "time", "lat": "latitude", "lon": "longitude", "depth": "depth",
              "temp": "thetao", "sal": "so", "u": "uo", "v": "vo"}      # u, v optional
ARGO_COLS = {"profile_id": "profile_id", "time": "time", "lat": "latitude", "lon": "longitude",
             "depth": "pres", "temp": "temp", "sal": "psal",             # pres (dbar) ~ metres
             "temp_qc": "temp_qc", "sal_qc": "psal_qc"}                  # QC columns optional
OPTIONAL = ("u", "v", "temp_qc", "sal_qc", "profile_id")

FILL_VALUES = [-999, -9999, 9999, 99999, 1e20]       # "no data" codes -> NaN
QC_GOOD = [1, 2]                                     # Argo QC flags we trust (1=good, 2=prob. good)
PLAUSIBLE = {"temp": (-2, 40), "sal": (2, 42), "depth": (0, 6000), "u": (-5, 5), "v": (-5, 5)}

# Matching tolerances (see Section 6D). Justify them in your report.
MAX_DIST_DEG = 0.25      # max lat/lon gap (deg) between float and model grid cell (~28 km)
MAX_TIME_DAYS = 1.0      # max time gap (days) between float profile and model time step
DEPTH_TOL_ABS, DEPTH_TOL_REL = 5.0, 0.10   # depth gap allowed: max(5 m, 10% of depth)

# Depth levels shown in the frontend chart (read from the UI screenshot) - used for depth-wise stats
DEPTH_LEVELS = [0, 10, 25, 50, 100, 150, 200, 300, 450, 650, 900, 1250, 1600, 2000]
