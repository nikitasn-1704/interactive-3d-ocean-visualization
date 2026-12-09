# The Brine: Interactive 3D Global Ocean Visualization Platform

## Overview
**The Brine** is an interactive browser-based 3D oceanographic visualization platform supporting global exploration across all **five oceans** (**Indian Ocean**, **Pacific Ocean**, **Atlantic Ocean**, **Southern Ocean**, and **Arctic Ocean**).

Users explore a realistic **3D Earth Globe** with latitude/longitude graticule lines, hover to inspect ocean names and coordinates, select any ocean coordinate (by clicking the globe or entering latitude/longitude), fetch live **Copernicus Ocean Model** and **Argo Observation** data from the backend, and transition into the **3D Sea Water Column Visualization** for that region alongside **AI/ML & Analytics** validation results.

---

## Key Features

### 1. Realistic 3D Earth Globe Exploration
- Procedural satellite-style globe with terrain relief, continental biomes, bathymetric ocean shading, polar ice caps, swirling clouds, and atmospheric glow (adapted for both **Dark** and **Light** modes).
- **Latitude & Longitude Grid Lines** with degree markers and labels for all **5 Oceans**, continents, and major countries.
- **Live Coordinate Hover Readout:** Displays ocean name, latitude, and longitude as you move over the globe.
- **Click or Enter Coordinates + Select:** Pick coordinates directly on the globe or via `Latitude` / `Longitude` inputs, then click **Select & Visualize 3D Ocean** to query the backend and open the 3D water column for that location.

### 2. 3D Sea Water Column Visualization
- **Variables (`1`–`3`):** Temperature (`°C`), Salinity (`PSU`), and Bathymetry (`m`).
- **View Modes:**
  - **Layers:** 14 vertical depth slices (`0m`–`2000m`) with depth focus slider and quick pills.
  - **Cross-Sec (`C`):** Interactive 3D vertical slicing plane (Zonal E-W / Meridional N-S) paired with a 2D subsurface transect heatmap drawer.
  - **Streamlines:** 3D Catmull-Rom current tubes with directional velocity cones.
  - **Advection:** Animated 3D ocean current particles.
  - **Isosurface:** Min/max threshold bounds filtering.
- **Controls & Palettes:** Layer opacity, vertical exaggeration, layer toggles (`Seafloor bathymetry`, `Sea surface plane`, `Argo observation markers`, `Bounding grid & depth ticks`, `3D flow advection particles`), `Thermal` / `Haline` / `Turbo` color maps, and camera presets (`3D ISO`, `NADIR`, `TRANSECT`, `ABYSSAL`).

### 3. Backend & AI/ML Integration
- **M1 Backend Data Fetching (`/copernicus` & `/argo`):**
  - **Copernicus Model:** `time`, `depth`, `latitude`, `longitude`, `temperature`, `salinity`, `current_u`, `current_v`, `bathymetry`.
  - **Argo Observations (`observations` list):** `platform_number`, `source`, `time`, `latitude`, `longitude`, `depth`, `temperature`, `salinity`, `current_u`, `current_v`.
- **M3 AI/ML & Analytics Display (`/analytics` or local JSON/CSV):**
  - Displays matched observation/profile counts, data cleaning/QC status, Temperature & Salinity **MAE**, **RMSE**, **Bias**, and **Pearson correlation (`r`)**, comparison profile charts, and CSV/JSON export.

---

## Tech Stack
- **Backend:** Python, FastAPI, Pydantic, Pandas, NumPy, Xarray, Argopy, ERDDAP, GSW (TEOS-10), REST APIs, Swagger UI / OpenAPI, JSON
- **AI/ML:** Python, Pandas, NumPy, Xarray, NetCDF, Scikit-learn (Isolation Forest), Matplotlib, Plotly, Statistical Analysis (MAE, RMSE, Bias, Pearson Correlation), CSV / JSON, FastAPI REST APIs
- **DBMS:** SQLite (`ocean.db`), SQLAlchemy ORM
- **Frontend:** HTML5, CSS3 (Dark & Light Glassmorphism), Vanilla ES6+ JavaScript, Three.js (r128 WebGL & OrbitControls), Chart.js (v4.4.1), Space Grotesk & IBM Plex Mono

---

## File Structure
```text
frontend/
├── index.html                    # Main application entry point (Landing, 3D Globe, 3D Sea, AI/ML Panel)
├── package.json                  # Project scripts (python -m http.server 3000)
├── bundle.js                     # Optional script to generate standalone the-brine.html
├── README.md                     # Project documentation
└── assets/
    ├── css/
    │   └── styles.css            # Dark & Light theme glassmorphism stylesheet
    ├── images/
    │   └── ocean-hero-bg.jpg     # Landing hero background
    ├── vendor/
    │   ├── three.min.js          # Three.js (r128)
    │   ├── OrbitControls.js      # Three.js OrbitControls
    │   └── chart.umd.min.js      # Chart.js (v4.4.1)
    └── js/
        ├── ocean-data.js         # M1 backend client, M3 AI/ML JSON/CSV consumer & 3D column helpers
        ├── ocean-scene.js        # Three.js 3D Globe & 3D Sea Water Column renderer
        ├── comparison-charts.js  # M3 AI/ML Chart.js viewer & 2D cross-section heatmap
        └── app.js                # UI controller, theme switcher & globe/sea view transitions
```

---

## How to Run
From the `frontend/` directory:
```bash
npm start
```
Then open `http://localhost:3000` in your browser.

---

## Keyboard Shortcuts
- `1` / `2` / `3`: Switch sea visualization variable (`Temp`, `Salinity`, `Bathy`)
- `C`: Toggle Spatial Cross-Section mode
- `O`: Open AI/ML Analytics panel
- `Esc`: Close open modals, drawers, or inspector panels
