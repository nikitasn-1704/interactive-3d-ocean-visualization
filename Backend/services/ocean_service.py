import os

import certifi

from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

import copernicusmarine
import numpy as np
import pandas as pd
import xarray as xr

from services.ocean_preprocessing import (
    preprocess_model_variables,
    preprocess_bathymetry,
)


# ============================================================
# SSL CERTIFICATE CONFIGURATION
# ============================================================

CA_BUNDLE = certifi.where()

os.environ.setdefault("SSL_CERT_FILE", CA_BUNDLE)
os.environ.setdefault("REQUESTS_CA_BUNDLE", CA_BUNDLE)
os.environ.setdefault("CURL_CA_BUNDLE", CA_BUNDLE)


# ============================================================
# REAL COPERNICUS MARINE DATASETS
# ============================================================

# Hourly operational surface fields
SURFACE_DATASET_ID = (
    "cmems_mod_glo_phy_anfc_0.083deg_PT1H-m"
)

# 6-hourly, depth-resolved operational fields
TEMPERATURE_DATASET_ID = (
    "cmems_mod_glo_phy-thetao_anfc_0.083deg_PT6H-i"
)

SALINITY_DATASET_ID = (
    "cmems_mod_glo_phy-so_anfc_0.083deg_PT6H-i"
)

CURRENTS_DATASET_ID = (
    "cmems_mod_glo_phy-cur_anfc_0.083deg_PT6H-i"
)

# Static bathymetry
BATHYMETRY_DATASET_ID = (
    "cmems_mod_glo_phy_anfc_0.083deg_static"
)

# Surface-only requests use the hourly surface dataset.
SURFACE_REQUEST_MAX_DEPTH = 1.0


# ============================================================
# REQUEST VALIDATION
# ============================================================

def _validate_request(
    minimum_longitude: float,
    maximum_longitude: float,
    minimum_latitude: float,
    maximum_latitude: float,
    minimum_depth: float,
    maximum_depth: float,
) -> None:

    if not -180.0 <= minimum_longitude <= 180.0:
        raise ValueError(
            "minimum_longitude must be between -180 and 180."
        )

    if not -180.0 <= maximum_longitude <= 180.0:
        raise ValueError(
            "maximum_longitude must be between -180 and 180."
        )

    if minimum_longitude >= maximum_longitude:
        raise ValueError(
            "minimum_longitude must be smaller than maximum_longitude."
        )

    if not -80.0 <= minimum_latitude <= 90.0:
        raise ValueError(
            "minimum_latitude must be between -80 and 90."
        )

    if not -80.0 <= maximum_latitude <= 90.0:
        raise ValueError(
            "maximum_latitude must be between -80 and 90."
        )

    if minimum_latitude >= maximum_latitude:
        raise ValueError(
            "minimum_latitude must be smaller than maximum_latitude."
        )

    if minimum_depth < 0:
        raise ValueError(
            "minimum_depth cannot be negative."
        )

    if maximum_depth < minimum_depth:
        raise ValueError(
            "maximum_depth must be greater than or equal to minimum_depth."
        )


# ============================================================
# TIME HANDLING
# ============================================================

def _normalise_time(
    value: datetime | None,
) -> datetime:
    """
    Convert a datetime to timezone-aware UTC.
    """

    if value is None:
        return datetime.now(timezone.utc)

    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)

    return value.astimezone(timezone.utc)


def _request_time_window(
    target_time: datetime | None,
) -> tuple[str, str]:
    """
    Request only a small temporal window from Copernicus.

    This avoids opening the complete historical time range.
    """

    if target_time is None:
        centre = datetime.now(timezone.utc)
    else:
        centre = _normalise_time(target_time)

    start = centre - timedelta(hours=24)
    end = centre + timedelta(hours=24)

    return start.isoformat(), end.isoformat()


def _datetime64_to_naive_utc(
    value: datetime,
) -> np.datetime64:
    """
    Convert a Python datetime to timezone-naive UTC
    datetime64[ns] for comparison with xarray coordinates.
    """

    utc_value = _normalise_time(value).replace(
        tzinfo=None
    )

    return np.datetime64(
        utc_value,
        "ns",
    )


# ============================================================
# REMOTE COPERNICUS MODEL ACCESS
# ============================================================

def _open_model_dataset(
    dataset_id: str,
    variables: list[str],
    minimum_longitude: float,
    maximum_longitude: float,
    minimum_latitude: float,
    maximum_latitude: float,
    minimum_depth: float,
    maximum_depth: float,
    start_datetime: str,
    end_datetime: str,
) -> xr.Dataset:
    """
    Remotely open only the requested Copernicus subset.

    The complete global dataset is not downloaded into memory.
    """

    arguments = {
        "dataset_id": dataset_id,
        "variables": variables,
        "minimum_longitude": minimum_longitude,
        "maximum_longitude": maximum_longitude,
        "minimum_latitude": minimum_latitude,
        "maximum_latitude": maximum_latitude,
        "maximum_depth": maximum_depth,
        "start_datetime": start_datetime,
        "end_datetime": end_datetime,
    }

    # The real first model depth is not necessarily exactly 0 m.
    # Do not invent a 0 m coordinate.
    if minimum_depth > 0:
        arguments["minimum_depth"] = minimum_depth

    return copernicusmarine.open_dataset(
        **arguments
    )


def _open_surface_dataset(
    minimum_longitude: float,
    maximum_longitude: float,
    minimum_latitude: float,
    maximum_latitude: float,
    start_datetime: str,
    end_datetime: str,
) -> xr.Dataset:
    """
    Remotely open the real hourly operational surface dataset.
    """

    return copernicusmarine.open_dataset(
        dataset_id=SURFACE_DATASET_ID,
        variables=[
            "thetao",
            "so",
            "uo",
            "vo",
        ],
        minimum_longitude=minimum_longitude,
        maximum_longitude=maximum_longitude,
        minimum_latitude=minimum_latitude,
        maximum_latitude=maximum_latitude,
        start_datetime=start_datetime,
        end_datetime=end_datetime,
    )


def _download_bathymetry(
    minimum_longitude: float,
    maximum_longitude: float,
    minimum_latitude: float,
    maximum_latitude: float,
) -> xr.DataArray:
    """
    Retrieve real Copernicus static bathymetry.

    'bathy' is the Copernicus dataset part.
    'deptho' is the actual scientific bathymetry variable.
    """

    with TemporaryDirectory(
        prefix="brine_bathymetry_"
    ) as temp_dir:

        output_directory = Path(temp_dir)
        output_filename = "bathymetry.nc"
        output_path = (
            output_directory / output_filename
        )

        copernicusmarine.subset(
            dataset_id=BATHYMETRY_DATASET_ID,
            dataset_part="bathy",
            variables=["deptho"],
            minimum_longitude=minimum_longitude,
            maximum_longitude=maximum_longitude,
            minimum_latitude=minimum_latitude,
            maximum_latitude=maximum_latitude,
            output_directory=str(output_directory),
            output_filename=output_filename,
        )

        if not output_path.exists():

            files = list(
                output_directory.glob("*.nc")
            )

            if not files:
                raise RuntimeError(
                    "Copernicus Marine returned no "
                    "bathymetry NetCDF file."
                )

            output_path = files[0]

        with xr.open_dataset(
            output_path
        ) as dataset:

            if "deptho" not in dataset:
                raise RuntimeError(
                    "The Copernicus bathymetry response "
                    "does not contain the real 'deptho' variable."
                )

            bathymetry = dataset["deptho"].load()

            print("LIVE BATHYMETRY DIMS:", bathymetry.dims)
            print("LIVE BATHYMETRY SHAPE:", bathymetry.shape)

            print(
                "LIVE BATHYMETRY COORDINATES:",
                {
                    name: (coord.dims, coord.shape)
                    for name, coord in bathymetry.coords.items()
                },
            )

            return bathymetry

# ============================================================
# MODEL TIME SELECTION
# ============================================================

def _get_model_times(
    dataset: xr.Dataset,
) -> np.ndarray:
    """
    Return dataset timestamps in datetime64[ns] format.
    """

    if "time" not in dataset.coords:
        raise RuntimeError(
            "Copernicus dataset does not contain a time coordinate."
        )

    return dataset["time"].values.astype(
        "datetime64[ns]"
    )


def _find_selected_time(
    temperature_dataset: xr.Dataset,
    salinity_dataset: xr.Dataset,
    currents_dataset: xr.Dataset,
    target_time: datetime | None,
) -> np.datetime64:
    """
    Find one timestamp shared by the real temperature,
    salinity and current datasets.

    Without target_time:
        choose the latest common timestamp that is not
        later than the current UTC time.

    With target_time:
        choose the nearest available common timestamp.
    """

    temperature_times = _get_model_times(
        temperature_dataset
    )

    salinity_times = _get_model_times(
        salinity_dataset
    )

    current_times = _get_model_times(
        currents_dataset
    )

    common_times = np.intersect1d(
        temperature_times,
        salinity_times,
    )

    common_times = np.intersect1d(
        common_times,
        current_times,
    )

    if common_times.size == 0:
        raise RuntimeError(
            "Temperature, salinity and current datasets "
            "have no common timestamp in the requested window."
        )

    if target_time is None:

        now_utc = _datetime64_to_naive_utc(
            datetime.now(timezone.utc)
        )

        usable_times = common_times[
            common_times <= now_utc
        ]

        if usable_times.size == 0:
            raise RuntimeError(
                "No available Copernicus model timestamp "
                "is at or before the current UTC time."
            )

        # Never choose a future forecast timestamp when
        # the request is for the latest available state.
        return usable_times[-1]

    requested_time = _datetime64_to_naive_utc(
        target_time
    )

    distances = np.abs(
        common_times - requested_time
    )

    return common_times[
        np.argmin(distances)
    ]


def _find_surface_time(
    surface_dataset: xr.Dataset,
    target_time: datetime | None,
) -> np.datetime64:
    """
    Select the latest available hourly surface timestamp,
    or the nearest timestamp when target_time is supplied.
    """

    surface_times = _get_model_times(
        surface_dataset
    )

    if surface_times.size == 0:
        raise RuntimeError(
            "Copernicus returned no surface timestamps."
        )

    if target_time is None:

        now_utc = _datetime64_to_naive_utc(
            datetime.now(timezone.utc)
        )

        usable_times = surface_times[
            surface_times <= now_utc
        ]

        if usable_times.size == 0:
            raise RuntimeError(
                "No available hourly Copernicus surface "
                "timestamp is at or before the current UTC time."
            )

        return usable_times[-1]

    requested_time = _datetime64_to_naive_utc(
        target_time
    )

    distances = np.abs(
        surface_times - requested_time
    )

    return surface_times[
        np.argmin(distances)
    ]


# ============================================================
# JSON-SAFE SCIENTIFIC DATA
# ============================================================

def _clean_value(value):

    if isinstance(value, list):
        return [
            _clean_value(item)
            for item in value
        ]

    if isinstance(
        value,
        (float, np.floating),
    ):

        if np.isfinite(value):
            return float(value)

        # Preserve missing scientific values as null.
        # Never invent a replacement value.
        return None

    if isinstance(
        value,
        (int, np.integer),
    ):
        return int(value)

    if value is None:
        return None

    return value


def _dataarray_to_json(
    data: xr.DataArray,
):
    return _clean_value(
        data.values.tolist()
    )


# ============================================================
# MAIN OCEAN DATA SERVICE
# ============================================================

def get_ocean_data(
    minimum_longitude: float,
    maximum_longitude: float,
    minimum_latitude: float,
    maximum_latitude: float,
    minimum_depth: float,
    maximum_depth: float,
    target_time: str | None = None,
):
    """
    Retrieve real operational oceanographic data from
    Copernicus Marine.

    Surface-only requests use the real hourly operational
    surface dataset.

    Deeper requests use the real 6-hourly depth-resolved
    datasets required for 3D exploration.

    Returned fields:
        - temperature
        - salinity
        - eastward current velocity (U)
        - northward current velocity (V)
        - bathymetry

    No fake, random, generated, hard-coded or demo
    scientific measurements are used.
    """

    _validate_request(
        minimum_longitude,
        maximum_longitude,
        minimum_latitude,
        maximum_latitude,
        minimum_depth,
        maximum_depth,
    )

    # --------------------------------------------------------
    # Requested time
    # --------------------------------------------------------

    parsed_target_time = None

    if target_time is not None:

        parsed_target_time = datetime.fromisoformat(
            target_time.replace(
                "Z",
                "+00:00",
            )
        )

    (
        start_datetime,
        end_datetime,
    ) = _request_time_window(
        parsed_target_time
    )

    # --------------------------------------------------------
    # SURFACE OR FULL-DEPTH DATA PATH
    # --------------------------------------------------------

    surface_request = (
        maximum_depth <= SURFACE_REQUEST_MAX_DEPTH
    )

    if surface_request:

        # ====================================================
        # REAL HOURLY SURFACE DATA
        # ====================================================

        surface_dataset = _open_surface_dataset(
            minimum_longitude=minimum_longitude,
            maximum_longitude=maximum_longitude,
            minimum_latitude=minimum_latitude,
            maximum_latitude=maximum_latitude,
            start_datetime=start_datetime,
            end_datetime=end_datetime,
        )

        selected_time = _find_surface_time(
            surface_dataset,
            parsed_target_time,
        )

        model_dataset = surface_dataset.sel(
            time=selected_time
        )

        temperature = model_dataset["thetao"]
        salinity = model_dataset["so"]
        current_u = model_dataset["uo"]
        current_v = model_dataset["vo"]

    else:

        # ====================================================
        # REAL 6-HOURLY FULL-DEPTH DATA
        # ====================================================

        temperature_dataset = _open_model_dataset(
            dataset_id=TEMPERATURE_DATASET_ID,
            variables=["thetao"],
            minimum_longitude=minimum_longitude,
            maximum_longitude=maximum_longitude,
            minimum_latitude=minimum_latitude,
            maximum_latitude=maximum_latitude,
            minimum_depth=minimum_depth,
            maximum_depth=maximum_depth,
            start_datetime=start_datetime,
            end_datetime=end_datetime,
        )

        salinity_dataset = _open_model_dataset(
            dataset_id=SALINITY_DATASET_ID,
            variables=["so"],
            minimum_longitude=minimum_longitude,
            maximum_longitude=maximum_longitude,
            minimum_latitude=minimum_latitude,
            maximum_latitude=maximum_latitude,
            minimum_depth=minimum_depth,
            maximum_depth=maximum_depth,
            start_datetime=start_datetime,
            end_datetime=end_datetime,
        )

        currents_dataset = _open_model_dataset(
            dataset_id=CURRENTS_DATASET_ID,
            variables=["uo", "vo"],
            minimum_longitude=minimum_longitude,
            maximum_longitude=maximum_longitude,
            minimum_latitude=minimum_latitude,
            maximum_latitude=maximum_latitude,
            minimum_depth=minimum_depth,
            maximum_depth=maximum_depth,
            start_datetime=start_datetime,
            end_datetime=end_datetime,
        )

        selected_time = _find_selected_time(
            temperature_dataset,
            salinity_dataset,
            currents_dataset,
            parsed_target_time,
        )

        temperature = (
            temperature_dataset["thetao"]
            .sel(time=selected_time)
        )

        salinity = (
            salinity_dataset["so"]
            .sel(time=selected_time)
        )

        current_u = (
            currents_dataset["uo"]
            .sel(time=selected_time)
        )

        current_v = (
            currents_dataset["vo"]
            .sel(time=selected_time)
        )

    # --------------------------------------------------------
    # LOAD ONLY THE SELECTED DATA
    # --------------------------------------------------------

    temperature = temperature.load()
    salinity = salinity.load()
    current_u = current_u.load()
    current_v = current_v.load()

    # --------------------------------------------------------
    # SYNOPSIS-ALIGNED PREPROCESSING
    # --------------------------------------------------------

    (
        temperature,
        salinity,
        current_u,
        current_v,
    ) = preprocess_model_variables(
        temperature,
        salinity,
        current_u,
        current_v,
    )

    # --------------------------------------------------------
    # COMMON MODEL GRID
    # --------------------------------------------------------

    depths = temperature["depth"]
    latitudes = temperature["latitude"]
    longitudes = temperature["longitude"]

    # --------------------------------------------------------
    # REAL COPERNICUS BATHYMETRY
    # --------------------------------------------------------

    bathymetry = _download_bathymetry(
        minimum_longitude=minimum_longitude,
        maximum_longitude=maximum_longitude,
        minimum_latitude=minimum_latitude,
        maximum_latitude=maximum_latitude,
    )

    bathymetry = bathymetry.squeeze(
        drop=False
    )

    bathymetry = preprocess_bathymetry(
        bathymetry,
        latitude=latitudes,
        longitude=longitudes,
    )

    # --------------------------------------------------------
    # FINAL API RESPONSE
    # --------------------------------------------------------

    return {
        "time": (
            pd.Timestamp(selected_time)
            .to_pydatetime()
        ),

        "depth": [
            float(value)
            for value in depths.values
        ],

        "latitude": [
            float(value)
            for value in latitudes.values
        ],

        "longitude": [
            float(value)
            for value in longitudes.values
        ],

        "temperature": _dataarray_to_json(
            temperature
        ),

        "salinity": _dataarray_to_json(
            salinity
        ),

        "current_u": _dataarray_to_json(
            current_u
        ),

        "current_v": _dataarray_to_json(
            current_v
        ),

        "bathymetry": _dataarray_to_json(
            bathymetry
        ),
    }