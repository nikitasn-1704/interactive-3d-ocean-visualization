# Backend — Interactive 3D Ocean Visualization API

FastAPI backend service and SQLite persistence layer for retrieving, preprocessing, and storing real **Copernicus Marine** ocean model fields and **Argo** float observations.

---

## Directory Structure

```text
Backend/
├── models/
│   ├── model_data.py          # SQLAlchemy ModelData table ("model_data")
│   └── observation.py         # SQLAlchemy Observation table ("observations")
├── routes/
│   ├── ocean.py               # GET /api/ocean/ router
│   └── observations.py        # GET /api/observations/ router
├── schemas/
│   ├── ocean.py               # Pydantic OceanData response schema
│   └── observation.py         # Pydantic ObservationPoint & ObservationResponse schemas
├── services/
│   ├── ocean_service.py       # Copernicus Marine remote subsetting & bathymetry fetch
│   ├── ocean_preprocessing.py # Coordinate sorting, deduplication & bathymetry alignment
│   └── observation_service.py # Argopy ERDDAP fetching & TEOS-10 GSW pressure-to-depth conversion
├── database.py                # SQLite engine, SessionLocal, Base, and get_db()
├── main.py                    # FastAPI app entrypoint & table initialization
└── README.md                  # Backend documentation
```

---

## Database Setup

Database configuration lives in `database.py` using SQLAlchemy with a local SQLite database at `Backend/ocean.db` (ignored by git). Tables are created automatically on application startup via `Base.metadata.create_all(bind=engine)`:

- **`model_data`** (`models/model_data.py`): Stores Copernicus grid points (`latitude`, `longitude`, `depth`, `time`, `temperature`, `salinity`, `current_u`, `current_v`, `bathymetry`).
- **`observations`** (`models/observation.py`): Stores Argo observations (`latitude`, `longitude`, `depth`, `time`, `source`, `platform_number`, `temperature`, `salinity`, `current_u`, `current_v`).

---

## API Endpoints

### Health & Status
- `GET /` — Returns `{"message": "Ocean Visualization API is running"}`.
- `GET /health` — Returns `{"status": "healthy"}`.

### Copernicus Ocean Model Data
- `GET /api/ocean/`
  - **Query Parameters:**
    - `minimum_longitude` (float, default `-10.0`)
    - `maximum_longitude` (float, default `0.0`)
    - `minimum_latitude` (float, default `30.0`)
    - `maximum_latitude` (float, default `40.0`)
    - `minimum_depth` (float, default `0.0`)
    - `maximum_depth` (float, default `50.0`)
    - `target_time` (ISO-8601 `datetime`, optional)
  - **Behavior:**
    - For surface-only queries (`maximum_depth <= 1.0`), opens `cmems_mod_glo_phy_anfc_0.083deg_PT1H-m` (`thetao`, `so`, `uo`, `vo`).
    - For deeper queries, opens 6-hourly depth-resolved datasets (`cmems_mod_glo_phy-thetao_anfc_0.083deg_PT6H-i`, `cmems_mod_glo_phy-so_anfc_0.083deg_PT6H-i`, `cmems_mod_glo_phy-cur_anfc_0.083deg_PT6H-i`).
    - Subsets static bathymetry (`cmems_mod_glo_phy_anfc_0.083deg_static`, `deptho`) and aligns it to the model lat/lon grid.
    - Refreshes matching region/time records in `model_data` and returns `OceanData` JSON.

### Argo Float Observations
- `GET /api/observations/`
  - **Query Parameters:**
    - `minimum_longitude` (float, default `-180.0`)
    - `maximum_longitude` (float, default `180.0`)
    - `minimum_latitude` (float, default `-80.0`)
    - `maximum_latitude` (float, default `90.0`)
    - `minimum_depth` (float, default `0.0`)
    - `maximum_depth` (float, default `2000.0`)
    - `start_time` (ISO-8601 `datetime`, optional; defaults to 30 days before current UTC time)
    - `end_time` (ISO-8601 `datetime`, optional; defaults to current UTC time)
  - **Behavior:**
    - Fetches Argo profiles via `argopy` (`src="erddap"`, `mode="standard"`).
    - Converts pressure (`PRES`, dbar) to positive physical depth (`m`) using `-gsw.z_from_p(pressure, latitude)`.
    - Inserts deduplicated records into `observations` and returns `ObservationResponse` (`count`, `observations`).

---

## Running Locally

Install the project dependencies from the repository root (`pip install -r requirements.txt`), then start the server from the `Backend/` directory (required for module imports):

```bash
cd Backend
uvicorn main:app --reload
```

Interactive OpenAPI documentation is available at `http://127.0.0.1:8000/docs`.

> **Note:** Live Copernicus Marine queries require configured Copernicus Marine credentials (`copernicusmarine login` or environment variables), and live Argo queries require network access to the Ifremer ERDDAP server.
