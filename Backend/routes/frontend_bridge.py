from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import lru_cache
import math
import os
from pathlib import Path

import pandas as pd
import requests
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from database import get_db
from models.model_data import ModelData
from models.observation import Observation
from services.observation_service import get_observations
from services.ocean_service import get_ocean_data as fetch_ocean_data


AIML_PROC_DIR = Path(__file__).resolve().parents[2] / "AIML_Analytics" / "data" / "processed"
IFREMER_ERDDAP_GRIDDAP = "https://erddap.ifremer.fr/erddap/griddap"
OPEN_METEO_MARINE_URL = "https://marine-api.open-meteo.com/v1/marine"

router = APIRouter(tags=["Frontend API Bridge"])


def _has_copernicus_credentials() -> bool:
    if (
        os.environ.get("COPERNICUSMARINE_SERVICE_USERNAME")
        and os.environ.get("COPERNICUSMARINE_SERVICE_PASSWORD")
    ):
        return True
    cred_file = Path.home() / ".copernicusmarine" / ".copernicusmarine-credentials"
    return cred_file.is_file()


@lru_cache(maxsize=1)
def _load_matched_df() -> pd.DataFrame | None:
    path = AIML_PROC_DIR / "matched.csv"
    if not path.is_file():
        return None
    return pd.read_csv(path)


@lru_cache(maxsize=1)
def _load_argo_df() -> pd.DataFrame | None:
    path = AIML_PROC_DIR / "argo_profiles.csv"
    if not path.is_file():
        return None
    return pd.read_csv(path)


def _clean_num(val):
    if val is None or pd.isna(val):
        return None
    val = float(val)
    return val if math.isfinite(val) else None


def _closest_index(values: list[float], target: float) -> int:
    return min(range(len(values)), key=lambda i: abs(values[i] - target))


def _fetch_ifremer_ts(lat: float, lon: float, depth: float) -> dict:
    """Fetch depth-resolved temperature & salinity from Ifremer ERDDAP global climatology."""
    q_lat = max(-80.0, min(80.0, lat))
    q_lon = max(-180.0, min(179.75, lon))
    q_depth = max(5.0, min(1900.0, depth))
    month = datetime.now(timezone.utc).month
    clim_time = f"2010-{month:02d}-16T00:00:00Z"

    url = (
        f"{IFREMER_ERDDAP_GRIDDAP}/SDC_GLO_CLIM_TS_V2_2.json"
        f"?Temperature[({clim_time})][({q_depth})][({q_lat})][({q_lon})],"
        f"Salinity[({clim_time})][({q_depth})][({q_lat})][({q_lon})]"
    )
    resp = requests.get(url, timeout=3.5)
    resp.raise_for_status()
    rows = resp.json().get("table", {}).get("rows", [])
    if not rows:
        return {}
    row = rows[0]
    return {
        "depth": _clean_num(row[1]),
        "latitude": _clean_num(row[2]),
        "longitude": _clean_num(row[3]),
        "temperature": _clean_num(row[4]),
        "salinity": _clean_num(row[5]),
    }


def _fetch_ifremer_bathymetry(lat: float, lon: float) -> float | None:
    """Fetch seafloor depth (m, positive downward) from GEBCO 2021 via Ifremer ERDDAP."""
    q_lat = max(-89.99, min(89.99, lat))
    q_lon = max(-179.99, min(179.99, lon))
    url = f"{IFREMER_ERDDAP_GRIDDAP}/gebco2021.json?elevation[({q_lat})][({q_lon})]"
    resp = requests.get(url, timeout=3.5)
    resp.raise_for_status()
    rows = resp.json().get("table", {}).get("rows", [])
    if not rows:
        return None
    elevation = _clean_num(rows[0][2])
    if elevation is None:
        return None
    return float(-elevation) if elevation < 0 else 0.0


def _fetch_open_meteo_marine(lat: float, lon: float) -> dict:
    """Fetch live sea surface temperature, current velocity (u/v), and timestamp."""
    resp = requests.get(
        OPEN_METEO_MARINE_URL,
        params={
            "latitude": lat,
            "longitude": lon,
            "current": "sea_surface_temperature,ocean_current_velocity,ocean_current_direction",
        },
        timeout=3.5,
    )
    resp.raise_for_status()
    current = resp.json().get("current", {})
    sst = _clean_num(current.get("sea_surface_temperature"))
    vel_kmh = _clean_num(current.get("ocean_current_velocity"))
    direction_deg = _clean_num(current.get("ocean_current_direction"))

    current_u = None
    current_v = None
    if vel_kmh is not None and direction_deg is not None:
        speed_ms = vel_kmh / 3.6
        rad = math.radians(direction_deg)
        current_u = round(speed_ms * math.sin(rad), 4)
        current_v = round(speed_ms * math.cos(rad), 4)

    time_str = current.get("time")
    parsed_time = None
    if time_str:
        parsed_time = datetime.fromisoformat(time_str)
        if parsed_time.tzinfo is None:
            parsed_time = parsed_time.replace(tzinfo=timezone.utc)

    return {
        "time": parsed_time,
        "sst": sst,
        "current_u": current_u,
        "current_v": current_v,
    }


def _fetch_open_ocean_fallback(lat: float, lon: float, depth: float) -> dict:
    """Concurrently query public ERDDAP/Open-Meteo datasets for real ocean values."""
    ts_data: dict = {}
    bathy: float | None = None
    marine_data: dict = {}

    with ThreadPoolExecutor(max_workers=3) as pool:
        f_ts = pool.submit(_fetch_ifremer_ts, lat, lon, depth)
        f_bathy = pool.submit(_fetch_ifremer_bathymetry, lat, lon)
        f_marine = pool.submit(_fetch_open_meteo_marine, lat, lon)

        try:
            ts_data = f_ts.result()
        except Exception:
            ts_data = {}
        try:
            bathy = f_bathy.result()
        except Exception:
            bathy = None
        try:
            marine_data = f_marine.result()
        except Exception:
            marine_data = {}

    temperature = ts_data.get("temperature")
    if temperature is None and depth <= 10.0:
        temperature = marine_data.get("sst")

    return {
        "time": marine_data.get("time") or datetime.now(timezone.utc),
        "depth": ts_data.get("depth") if ts_data.get("depth") is not None else depth,
        "latitude": ts_data.get("latitude") if ts_data.get("latitude") is not None else lat,
        "longitude": ts_data.get("longitude") if ts_data.get("longitude") is not None else lon,
        "temperature": temperature,
        "salinity": ts_data.get("salinity"),
        "current_u": marine_data.get("current_u"),
        "current_v": marine_data.get("current_v"),
        "bathymetry": bathy,
    }


@router.get("/copernicus")
def get_copernicus_point(
    lat: float | None = Query(None),
    lon: float | None = Query(None),
    latitude: float | None = Query(None),
    longitude: float | None = Query(None),
    depth: float = Query(0.0),
    ocean: str | None = Query(None),
    db: Session = Depends(get_db),
):
    """Frontend-compatible ocean model point endpoint (cache -> CMEMS -> public ERDDAP/Open-Meteo)."""
    req_lat = lat if lat is not None else (latitude if latitude is not None else 0.0)
    req_lon = lon if lon is not None else (longitude if longitude is not None else 0.0)
    req_lat = max(-80.0, min(90.0, float(req_lat)))
    req_lon = max(-180.0, min(180.0, float(req_lon)))
    req_depth = max(0.0, float(depth))

    # 1. Check SQLite ModelData cache (within ~0.3 deg and ~15 m depth)
    cached_rows = (
        db.query(ModelData)
        .filter(
            ModelData.latitude >= req_lat - 0.3,
            ModelData.latitude <= req_lat + 0.3,
            ModelData.longitude >= req_lon - 0.3,
            ModelData.longitude <= req_lon + 0.3,
            ModelData.depth >= req_depth - 15.0,
            ModelData.depth <= req_depth + 15.0,
        )
        .all()
    )
    if cached_rows:
        best = min(
            cached_rows,
            key=lambda r: (
                abs(r.latitude - req_lat)
                + abs(r.longitude - req_lon)
                + abs(r.depth - req_depth) / 100.0
            ),
        )
        return {
            "time": best.time.isoformat() if best.time else None,
            "depth": best.depth,
            "latitude": best.latitude,
            "longitude": best.longitude,
            "temperature": best.temperature,
            "salinity": best.salinity,
            "current_u": best.current_u,
            "current_v": best.current_v,
            "bathymetry": best.bathymetry,
        }

    # 2. Live Copernicus Marine query if credentials are configured
    if _has_copernicus_credentials():
        try:
            min_lon = max(-180.0, req_lon - 0.25)
            max_lon = min(180.0, req_lon + 0.25)
            if min_lon >= max_lon:
                min_lon = max(-180.0, max_lon - 0.5)
            min_lat = max(-80.0, req_lat - 0.25)
            max_lat = min(90.0, req_lat + 0.25)
            if min_lat >= max_lat:
                min_lat = max(-80.0, max_lat - 0.5)
            min_d = max(0.0, req_depth - 10.0)
            max_d = max(min_d + 1.0, req_depth + 10.0)

            result = fetch_ocean_data(
                minimum_longitude=min_lon,
                maximum_longitude=max_lon,
                minimum_latitude=min_lat,
                maximum_latitude=max_lat,
                minimum_depth=min_d,
                maximum_depth=max_d,
            )
            d_idx = _closest_index(result["depth"], req_depth)
            lat_idx = _closest_index(result["latitude"], req_lat)
            lon_idx = _closest_index(result["longitude"], req_lon)

            row = ModelData(
                latitude=result["latitude"][lat_idx],
                longitude=result["longitude"][lon_idx],
                depth=result["depth"][d_idx],
                time=result["time"],
                temperature=result["temperature"][d_idx][lat_idx][lon_idx],
                salinity=result["salinity"][d_idx][lat_idx][lon_idx],
                current_u=result["current_u"][d_idx][lat_idx][lon_idx],
                current_v=result["current_v"][d_idx][lat_idx][lon_idx],
                bathymetry=result["bathymetry"][lat_idx][lon_idx],
            )
            db.add(row)
            db.commit()

            return {
                "time": result["time"].isoformat(),
                "depth": row.depth,
                "latitude": row.latitude,
                "longitude": row.longitude,
                "temperature": row.temperature,
                "salinity": row.salinity,
                "current_u": row.current_u,
                "current_v": row.current_v,
                "bathymetry": row.bathymetry,
            }
        except Exception:
            db.rollback()

    # 3. Real public global ocean datasets (Ifremer ERDDAP T/S + GEBCO2021 + Open-Meteo Marine)
    point = _fetch_open_ocean_fallback(req_lat, req_lon, req_depth)

    # Supplement missing T/S near Arabian Sea from matched.csv if available
    if point["temperature"] is None or point["salinity"] is None:
        matched_df = _load_matched_df()
        if matched_df is not None and not matched_df.empty:
            nearby = matched_df[
                (matched_df["lat"] >= req_lat - 1.5)
                & (matched_df["lat"] <= req_lat + 1.5)
                & (matched_df["lon"] >= req_lon - 1.5)
                & (matched_df["lon"] <= req_lon + 1.5)
            ]
            if not nearby.empty:
                score = (
                    (nearby["lat"] - req_lat).abs()
                    + (nearby["lon"] - req_lon).abs()
                    + (nearby["m_depth"] - req_depth).abs() / 1000.0
                )
                best = nearby.loc[score.idxmin()]
                if point["temperature"] is None:
                    point["temperature"] = _clean_num(best["model_temp"])
                if point["salinity"] is None:
                    point["salinity"] = _clean_num(best["model_sal"])

    if any(
        point[k] is not None
        for k in ("temperature", "salinity", "current_u", "current_v", "bathymetry")
    ):
        try:
            db.add(
                ModelData(
                    latitude=point["latitude"],
                    longitude=point["longitude"],
                    depth=point["depth"],
                    time=point["time"],
                    temperature=point["temperature"],
                    salinity=point["salinity"],
                    current_u=point["current_u"],
                    current_v=point["current_v"],
                    bathymetry=point["bathymetry"],
                )
            )
            db.commit()
        except Exception:
            db.rollback()

    return {
        "time": point["time"].isoformat() if point["time"] else None,
        "depth": point["depth"],
        "latitude": point["latitude"],
        "longitude": point["longitude"],
        "temperature": point["temperature"],
        "salinity": point["salinity"],
        "current_u": point["current_u"],
        "current_v": point["current_v"],
        "bathymetry": point["bathymetry"],
    }


@router.get("/argo")
def get_argo_points(
    lat: float | None = Query(None),
    lon: float | None = Query(None),
    latitude: float | None = Query(None),
    longitude: float | None = Query(None),
    depth: float = Query(0.0),
    ocean: str | None = Query(None),
    db: Session = Depends(get_db),
):
    """Frontend-compatible Argo observation endpoint (cache -> live ERDDAP -> processed Argo CSV)."""
    req_lat = lat if lat is not None else (latitude if latitude is not None else 0.0)
    req_lon = lon if lon is not None else (longitude if longitude is not None else 0.0)
    req_lat = max(-89.0, min(89.0, float(req_lat)))
    req_lon = max(-180.0, min(180.0, float(req_lon)))
    req_depth = max(0.0, float(depth))

    min_lat = max(-90.0, req_lat - 3.0)
    max_lat = min(90.0, req_lat + 3.0)
    min_lon = max(-180.0, req_lon - 3.0)
    max_lon = min(180.0, req_lon + 3.0)

    def _sort_and_limit(items: list[dict], limit: int = 150) -> list[dict]:
        items.sort(
            key=lambda o: (
                abs(o["latitude"] - req_lat)
                + abs(o["longitude"] - req_lon)
                + abs((o["depth"] or 0.0) - req_depth) / 1000.0
            )
        )
        return items[:limit]

    # 1. Check SQLite Observation cache
    cached_obs = (
        db.query(Observation)
        .filter(
            Observation.latitude >= min_lat,
            Observation.latitude <= max_lat,
            Observation.longitude >= min_lon,
            Observation.longitude <= max_lon,
        )
        .limit(500)
        .all()
    )
    if cached_obs:
        observations = [
            {
                "platform_number": o.platform_number or 0,
                "source": o.source,
                "time": o.time.isoformat() if o.time else None,
                "latitude": o.latitude,
                "longitude": o.longitude,
                "depth": o.depth,
                "temperature": o.temperature,
                "salinity": o.salinity,
                "current_u": o.current_u,
                "current_v": o.current_v,
            }
            for o in cached_obs
        ]
        observations = _sort_and_limit(observations)
        return {"count": len(observations), "observations": observations}

    # 2. Live Argo ERDDAP query
    try:
        result = get_observations(
            minimum_longitude=min_lon,
            maximum_longitude=max_lon,
            minimum_latitude=min_lat,
            maximum_latitude=max_lat,
            minimum_depth=0.0,
            maximum_depth=max(req_depth + 500.0, 2000.0),
        )
        if result["observations"]:
            for item in result["observations"][:300]:
                existing = (
                    db.query(Observation)
                    .filter(
                        Observation.platform_number == item["platform_number"],
                        Observation.time == item["time"],
                        Observation.latitude == item["latitude"],
                        Observation.longitude == item["longitude"],
                        Observation.depth == item["depth"],
                    )
                    .first()
                )
                if existing is None:
                    db.add(Observation(**item))
            db.commit()

            formatted = [
                {
                    **item,
                    "time": item["time"].isoformat() if item["time"] else None,
                }
                for item in result["observations"]
            ]
            formatted = _sort_and_limit(formatted)
            return {"count": len(formatted), "observations": formatted}
    except Exception:
        db.rollback()

    # 3. Fallback to real processed Argo CSV (Arabian Sea dataset)
    argo_df = _load_argo_df()
    if argo_df is not None and not argo_df.empty:
        nearby = argo_df[
            (argo_df["latitude"] >= min_lat)
            & (argo_df["latitude"] <= max_lat)
            & (argo_df["longitude"] >= min_lon)
            & (argo_df["longitude"] <= max_lon)
        ].copy()
        if not nearby.empty:
            nearby["_score"] = (
                (nearby["latitude"] - req_lat).abs()
                + (nearby["longitude"] - req_lon).abs()
                + (nearby["depth_m"] - req_depth).abs() / 1000.0
            )
            nearby = nearby.sort_values("_score").head(150)
            observations = [
                {
                    "platform_number": int(row["platform_number"]),
                    "source": str(row.get("source", "Argo")),
                    "time": str(row["time"]),
                    "latitude": float(row["latitude"]),
                    "longitude": float(row["longitude"]),
                    "depth": _clean_num(row["depth_m"]),
                    "temperature": _clean_num(row["temperature"]),
                    "salinity": _clean_num(row["salinity"]),
                    "current_u": None,
                    "current_v": None,
                }
                for _, row in nearby.iterrows()
            ]
            return {"count": len(observations), "observations": observations}

    return {"count": 0, "observations": []}
