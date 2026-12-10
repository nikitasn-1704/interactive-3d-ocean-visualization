# The Brine — Interactive 3D Ocean Visualization Platform

An interactive 3D oceanographic visualization and model-validation platform for exploring ocean state variables (**Temperature**, **Salinity**, **Currents**, and **Bathymetry**) across all five global oceans using **Copernicus Marine** model data, **Argo** float observations, and statistical/ML analytics.

---

## Project Architecture

```text
.
├── AIML_Analytics/          # Model-vs-observation analytics, QC, matching, metrics & plots
│   ├── data/processed/      # Processed Argo profiles & matched Copernicus-Argo datasets
│   ├── outputs/
│   │   ├── figures/         # Matplotlib comparison panel & interactive Plotly HTML charts
│   │   └── json/            # Precomputed stats_summary.json, comparison.json, error_metrics.json
│   ├── run_all.py           # End-to-end analytics pipeline
│   ├── requirements.txt     # Analytics-specific Python dependencies
│   └── README.md            # AI/ML & Analytics module documentation
├── Backend/                 # FastAPI REST API + SQLite/SQLAlchemy persistence
│   ├── models/              # SQLAlchemy ORM models (ModelData, Observation)
│   ├── routes/              # API routers (/api/ocean/, /api/observations/, /copernicus, /argo, /analytics)
│   ├── schemas/             # Pydantic response schemas
│   ├── services/            # Copernicus Marine & Argo ERDDAP fetch/preprocessing services
│   ├── database.py          # SQLite engine & session setup (Backend/ocean.db)
│   ├── main.py              # FastAPI application entrypoint
│   └── README.md            # Backend & database documentation
├── frontend/                # Browser-based 3D Earth Globe & 3D Sea Water Column UI
│   ├── assets/              # Stylesheets, hero image, vendor libs (Three.js, Chart.js), JS modules
│   ├── bundle.js            # Script to bundle standalone the-brine.html
│   ├── index.html           # Main frontend entrypoint
│   ├── package.json         # Static server scripts (port 3000)
│   └── README.md            # Frontend module documentation
├── requirements.txt         # Full Python environment dependencies (Backend + Analytics)
└── README.md                # Project overview and quickstart
```

---

## Modules

1. **[Backend](./Backend/README.md):** FastAPI service that retrieves Copernicus Marine operational model datasets (`thetao`, `so`, `uo`, `vo`, and static bathymetry `deptho`)—with public ERDDAP (`SDC_GLO_CLIM_TS_V2_2`, `gebco2021`) and Open-Meteo Marine fallback when Copernicus credentials are absent—alongside Argo float observations via `argopy` (ERDDAP) and AI/ML analytics endpoints, caching records in SQLite (`Backend/ocean.db`).
2. **[AI/ML & Analytics](./AIML_Analytics/README.md):** Data cleaning, spatiotemporal/depth matching, summary statistics, error metrics (`MAE`, `RMSE`, `Bias`, `Pearson r`), Isolation Forest anomaly detection, interactive Plotly HTML figures, and JSON exports for frontend/API consumption.
3. **[Frontend](./frontend/README.md):** Interactive Three.js 3D globe and 3D water column visualizer (`Layers`, `Cross-Section`, `Streamlines`, `Advection`, `Isosurface`), Chart.js analytics comparison viewer, and Dark/Light theme UI.

---

## Tech Stack

- **Backend & Database:** Python, FastAPI, Uvicorn, Pydantic, SQLAlchemy, SQLite, `copernicusmarine`, `argopy`, `erddapy`, `xarray`, `gsw`
- **AI/ML & Analytics:** Python, Pandas, NumPy, Xarray, NetCDF4, Scikit-learn (`IsolationForest`), Matplotlib, Plotly
- **Frontend:** HTML5, CSS3, Vanilla ES6+ JavaScript, Three.js (`r128`, `OrbitControls`), Chart.js (`v4.4.1`)

---

## Getting Started

### 1. Python Environment (Backend & Analytics)
Create and activate a virtual environment from the repository root, then install dependencies:

```bash
python -m venv .venv
# Windows (PowerShell):
.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
```

### 2. Run the Backend API
```bash
cd Backend
uvicorn main:app --reload
```
- API root: `http://127.0.0.1:8000/`
- Health check: `http://127.0.0.1:8000/health`
- Interactive Swagger docs: `http://127.0.0.1:8000/docs`

See [`Backend/README.md`](./Backend/README.md) for endpoint details and Copernicus Marine credential notes.

### 3. Run the AI/ML Analytics Pipeline (Optional)
```bash
cd AIML_Analytics
python run_all.py
```
See [`AIML_Analytics/README.md`](./AIML_Analytics/README.md) for raw data prerequisites and generated outputs.

### 4. Run the Frontend
```bash
cd frontend
npm start
```
Open `http://localhost:3000` in your browser. See [`frontend/README.md`](./frontend/README.md) for features, controls, and keyboard shortcuts.
