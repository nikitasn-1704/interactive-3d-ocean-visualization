# AI/ML & Analytics Module

Data cleaning, spatiotemporal/depth matching, statistical validation, anomaly detection, and visualization pipeline comparing **Copernicus Marine** ocean model outputs against **Argo** float observations.

---

## Directory Structure

```text
AIML_Analytics/
├── data/
│   └── processed/
│       ├── argo_profiles.csv          # Converted & QC-filtered Argo profile dataset
│       └── matched.csv                # Matched model-vs-Argo pairs
├── outputs/
│   ├── figures/
│   │   ├── comparison_panel.png       # 3x2 Matplotlib summary panel (Temp & Salinity)
│   │   ├── temp_scatter.html          # Interactive Plotly scatter (Model vs Argo Temp)
│   │   ├── temp_profile.html          # Interactive Plotly depth profile (Temp)
│   │   ├── temp_error_hist.html       # Interactive Plotly error histogram (Temp)
│   │   ├── sal_scatter.html           # Interactive Plotly scatter (Model vs Argo Salinity)
│   │   ├── sal_profile.html           # Interactive Plotly depth profile (Salinity)
│   │   └── sal_error_hist.html        # Interactive Plotly error histogram (Salinity)
│   └── json/
│       ├── stats_summary.json         # Overall & per-depth descriptive statistics
│       ├── comparison.json            # Matching info, summary table & per-profile curves
│       └── error_metrics.json         # MAE, RMSE, Bias & Pearson r (overall & by depth)
├── config.py                          # File paths, column maps, QC rules & matching tolerances
├── convert_argo.py                    # Raw Argo NetCDF -> data/processed/argo_profiles.csv
├── load_data.py                       # Loads Argo CSV & samples Copernicus NetCDF datasets
├── clean_data.py                      # QC filtering, fill-value handling & plausible bounds
├── stats_analysis.py                  # Descriptive stats overall and across 14 depth levels
├── match_data.py                      # Spatial, temporal & depth matching between model and Argo
├── compare.py                         # Computes MAE, RMSE, Bias (model - obs) & Pearson r
├── export_json.py                     # Builds and writes JSON payloads to outputs/json/
├── plots.py                           # Generates PNG and interactive Plotly HTML figures
├── run_all.py                         # Orchestrates the full pipeline (run_pipeline())
├── anomaly.py                         # Optional Isolation Forest anomaly flagging on matched.csv
├── utils.py                           # Nearest-grid, depth-snapping & JSON-safe helpers
├── inspect_argo.py                    # Utility to inspect raw Argo NetCDF structure
├── inspect_copernicus.py              # Utility to inspect raw Copernicus NetCDF dimensions/ranges
├── make_test_data.py                  # Generates synthetic model/Argo CSVs for offline testing
├── config_synthetic_backup.py         # Backup config for synthetic CSV testing
├── load_data_synthetic_backup.py      # Backup loader for synthetic CSV/single-NetCDF testing
├── requirements.txt                   # Analytics Python dependencies
└── README.md                          # Module documentation
```

---

## Pipeline Overview

1. **Argo Conversion (`convert_argo.py`):** Reads raw Argo `.nc` files from `data/raw/argo/`, prioritizes `*_ADJUSTED` measurements with QC flags `1` or `2` (falling back to raw values), deduplicates records, and writes `data/processed/argo_profiles.csv`.
2. **Data Loading (`load_data.py`):** Reads `data/processed/argo_profiles.csv` and samples `data/raw/copernicus/copernicus_temperature.nc`, `copernicus_salinity.nc`, and `copernicus_currents.nc` at the nearest timestamp and lat/lon for each Argo profile.
3. **Cleaning & QC (`clean_data.py`):** Normalizes timestamps and longitudes (`-180` to `180`), replaces fill codes (`-999`, `-9999`, `9999`, `99999`, `1e20`) with `NaN`, enforces plausible physical bounds, and removes duplicates.
4. **Statistical Summary (`stats_analysis.py`):** Computes `count`, `mean`, `std`, `min`, `median`, and `max` for temperature, salinity, and current speed overall and across the 14 frontend depth levels (`0`–`2000` m).
5. **Model–Observation Matching (`match_data.py`):** Pairs Argo profiles with Copernicus model depths within configured tolerances (`MAX_DIST_DEG = 0.25`, `MAX_TIME_DAYS = 1.0`, `DEPTH_TOL_ABS = 5.0` m, `DEPTH_TOL_REL = 0.10`) and writes `data/processed/matched.csv`.
6. **Comparison & Error Metrics (`compare.py`):** Computes **MAE**, **RMSE**, **Bias** (`model - observation`), and **Pearson correlation (`r`)** with `HIGH` (`>= 0.9`), `MODERATE` (`>= 0.7`), and `LOW` (`< 0.7`) labels, overall and by depth.
7. **Export & Visualization (`export_json.py`, `plots.py`):** Writes JSON outputs to `outputs/json/` and charts to `outputs/figures/`.
8. **Anomaly Detection (`anomaly.py`, optional):** Runs `IsolationForest(contamination=0.03, random_state=42)` on `(err_temp, err_sal, m_depth)` from `data/processed/matched.csv` and saves `data/processed/matched_with_anomalies.csv`.

---

## Running the Pipeline

Install dependencies from `AIML_Analytics/`:

```bash
cd AIML_Analytics
pip install -r requirements.txt
```

### Run Full Pipeline
Requires raw Copernicus NetCDF files in `data/raw/copernicus/` and `data/processed/argo_profiles.csv` (already included, or regenerate from `data/raw/argo/` using `python convert_argo.py`):

```bash
python run_all.py
```

Or import directly from Python:

```python
from run_all import run_pipeline
payloads = run_pipeline(make_plots=True)
```

### Run Optional Anomaly Detection
Uses the existing `data/processed/matched.csv`:

```bash
python anomaly.py
```
