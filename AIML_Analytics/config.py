
"""Configuration for The Brine - Real Ocean Data"""

from pathlib import Path

BASE = Path(__file__).parent

RAW = BASE / "data" / "raw"
PROC = BASE / "data" / "processed"

FIG = BASE / "outputs" / "figures"
JSON_OUT = BASE / "outputs" / "json"

# REAL COPERNICUS DATA
MODEL_FILE = RAW / "copernicus" / "copernicus_temperature.nc"
SALINITY_FILE = RAW / "copernicus" / "copernicus_salinity.nc"
CURRENTS_FILE = RAW / "copernicus" / "copernicus_currents.nc"

# REAL ARGO DATA (already converted to CSV)
ARGO_FILE = PROC / "argo_profiles.csv"

TAG = ""

# Standard names used throughout the pipeline
MODEL_COLS = {
    "time": "time",
    "lat": "latitude",
    "lon": "longitude",
    "depth": "depth",
    "temp": "thetao",
    "sal": "so",
    "u": "uo",
    "v": "vo"
}

ARGO_COLS = {
    "profile_id": "profile_id",
    "time": "time",
    "lat": "latitude",
    "lon": "longitude",
    "depth": "depth_m",
    "temp": "temperature",
    "sal": "salinity"
}

OPTIONAL = ("u", "v", "temp_qc", "sal_qc", "profile_id")

FILL_VALUES = [-999, -9999, 9999, 99999, 1e20]

QC_GOOD = [1, 2]

PLAUSIBLE = {
    "temp": (-2, 40),
    "sal": (2, 42),
    "depth": (0, 6000),
    "u": (-5, 5),
    "v": (-5, 5)
}

# Matching tolerances
MAX_DIST_DEG = 0.25
MAX_TIME_DAYS = 1.0

DEPTH_TOL_ABS = 5.0
DEPTH_TOL_REL = 0.10

# Frontend depth levels
DEPTH_LEVELS = [
    0, 10, 25, 50, 100, 150, 200,
    300, 450, 650, 900, 1250, 1600, 2000
]
