import os
from datetime import datetime, timedelta, timezone

import certifi
import gsw
import numpy as np
import pandas as pd

import argopy
from argopy import DataFetcher


# -------------------------------------------------------------------
# Use the installed CA bundle for secure HTTPS connections.
#
# This fixes the Windows certificate-chain issue we encountered
# without disabling SSL verification.
# -------------------------------------------------------------------

os.environ.setdefault(
    "SSL_CERT_FILE",
    certifi.where(),
)

os.environ.setdefault(
    "REQUESTS_CA_BUNDLE",
    certifi.where(),
)


# -------------------------------------------------------------------
# Observation source
# -------------------------------------------------------------------

ARGO_SOURCE = "erddap"


# -------------------------------------------------------------------
# Helper: normalize datetime to UTC
# -------------------------------------------------------------------

def to_utc_datetime(
    value: datetime,
) -> datetime:
    """
    Convert a datetime value to timezone-aware UTC.
    """

    if value.tzinfo is None:
        value = value.replace(
            tzinfo=timezone.utc
        )

    return value.astimezone(
        timezone.utc
    )


# -------------------------------------------------------------------
# Helper: safely convert a numeric value
# -------------------------------------------------------------------

def safe_float(
    value,
):
    """
    Convert a numeric value to Python float.

    Return None for missing/non-finite values.
    """

    try:
        value = float(value)

    except (TypeError, ValueError):
        return None

    if not np.isfinite(value):
        return None

    return value


# -------------------------------------------------------------------
# Convert Argo pressure to physical depth
# -------------------------------------------------------------------

def pressure_to_depth(
    pressure,
    latitude,
):
    """
    Convert Argo pressure (dbar) to positive depth (m).

    TEOS-10 GSW returns z as a negative vertical coordinate
    below the sea surface, so the sign is reversed here.

    The calculation uses the actual Argo latitude for each
    observation point.
    """

    pressure = np.asarray(
        pressure,
        dtype=float,
    )

    latitude = np.asarray(
        latitude,
        dtype=float,
    )

    depth = -gsw.z_from_p(
        pressure,
        latitude,
    )

    return np.asarray(
        depth,
        dtype=float,
    )


# -------------------------------------------------------------------
# Fetch REAL Argo observations
# -------------------------------------------------------------------

def get_observations(
    minimum_longitude: float = -180,
    maximum_longitude: float = 180,
    minimum_latitude: float = -80,
    maximum_latitude: float = 90,
    minimum_depth: float = 0,
    maximum_depth: float = 2000,
    start_time: datetime | None = None,
    end_time: datetime | None = None,
):
    """
    Fetch and preprocess real Argo observations for a
    geographic/depth/time region.

    Returned observations contain:
        latitude
        longitude
        time
        depth
        temperature
        salinity
        platform number
        source

    Current velocity is intentionally not fabricated for
    Argo profile observations.
    """

    # ---------------------------------------------------------------
    # 1. Validate geographic request
    # ---------------------------------------------------------------

    if not (
        -180 <= minimum_longitude <= 180
        and -180 <= maximum_longitude <= 180
    ):
        raise ValueError(
            "Longitude must be between -180 and 180 degrees."
        )

    if minimum_longitude >= maximum_longitude:
        raise ValueError(
            "minimum_longitude must be less than "
            "maximum_longitude."
        )

    if not (
        -90 <= minimum_latitude <= 90
        and -90 <= maximum_latitude <= 90
    ):
        raise ValueError(
            "Latitude must be between -90 and 90 degrees."
        )

    if minimum_latitude >= maximum_latitude:
        raise ValueError(
            "minimum_latitude must be less than "
            "maximum_latitude."
        )

    # ---------------------------------------------------------------
    # 2. Validate depth request
    # ---------------------------------------------------------------

    if minimum_depth < 0:
        raise ValueError(
            "minimum_depth cannot be negative."
        )

    if maximum_depth < minimum_depth:
        raise ValueError(
            "maximum_depth must be greater than "
            "or equal to minimum_depth."
        )

    # ---------------------------------------------------------------
    # 3. Determine observation time window
    # ---------------------------------------------------------------

    now = datetime.now(
        timezone.utc
    )

    if start_time is None:
        start_time = (
            now - timedelta(days=30)
        )

    else:
        start_time = to_utc_datetime(
            start_time
        )

    if end_time is None:
        end_time = now

    else:
        end_time = to_utc_datetime(
            end_time
        )

    if start_time > end_time:
        raise ValueError(
            "start_time must be earlier than "
            "or equal to end_time."
        )

    # ---------------------------------------------------------------
    # 4. Convert requested depth range into a conservative
    #    pressure-fetch range.
    #
    # Argo regional fetching uses pressure for the vertical
    # selection. We fetch a little beyond the requested physical
    # depth and then perform the exact depth filtering after
    # converting the real pressure observations to depth.
    # ---------------------------------------------------------------

    pressure_minimum = 0.0

    pressure_maximum = max(
        100.0,
        (maximum_depth * 1.05) + 20.0,
    )

    # ---------------------------------------------------------------
    # 5. Build the real Argo geographic/time selection
    # ---------------------------------------------------------------

    region = [
        minimum_longitude,
        maximum_longitude,
        minimum_latitude,
        maximum_latitude,
        pressure_minimum,
        pressure_maximum,
        start_time.strftime(
            "%Y-%m-%dT%H:%M:%S"
        ),
        end_time.strftime(
            "%Y-%m-%dT%H:%M:%S"
        ),
    ]

    # ---------------------------------------------------------------
    # 6. Fetch REAL Argo data from the official Ifremer ERDDAP
    #
    # Standard mode applies Argopy's quality filtering to the
    # physical Argo observations.
    # ---------------------------------------------------------------

    with argopy.set_options(
        src=ARGO_SOURCE,
        mode="standard",
    ):
        fetcher = (
            DataFetcher()
            .region(region)
        )

        dataset = fetcher.to_xarray(
                errors="raise"
        )


            
        # -----------------------------------------------------------
        # 7. Confirm the expected Argo physical variables exist
        # -----------------------------------------------------------

        required_variables = {
            "LATITUDE",
            "LONGITUDE",
            "TIME",
            "PRES",
            "TEMP",
            "PSAL",
            "PLATFORM_NUMBER",
        }

        missing_variables = (
            required_variables
            - set(dataset.variables)
        )

        if missing_variables:

            raise RuntimeError(
                "The returned Argo dataset is missing "
                f"required variables: "
                f"{sorted(missing_variables)}"
            )

        # -----------------------------------------------------------
        # 8. Convert the observation dataset to a tabular form
        # -----------------------------------------------------------

        dataframe = dataset[
            [
                "LATITUDE",
                "LONGITUDE",
                "TIME",
                "PRES",
                "TEMP",
                "PSAL",
                "PLATFORM_NUMBER",
            ]
        ].to_dataframe(
            dim_order=[
                "N_POINTS"
            ]
        ).reset_index()

        # -----------------------------------------------------------
        # 9. Remove observations without the coordinates needed
        #    for spatial/depth/time integration
        # -----------------------------------------------------------

        dataframe = dataframe.dropna(
            subset=[
                "LATITUDE",
                "LONGITUDE",
                "TIME",
                "PRES",
            ]
        )

        if dataframe.empty:

            return {
                "count": 0,
                "observations": [],
            }

        # -----------------------------------------------------------
        # 10. Convert real pressure observations to real depth
        # -----------------------------------------------------------

        dataframe["depth"] = pressure_to_depth(
            pressure=dataframe["PRES"].to_numpy(
                dtype=float
            ),
            latitude=dataframe["LATITUDE"].to_numpy(
                dtype=float
            ),
        )

        # -----------------------------------------------------------
        # 11. Remove invalid/non-physical depth results
        # -----------------------------------------------------------

        dataframe = dataframe[
            np.isfinite(
                dataframe["depth"].to_numpy(
                    dtype=float
                )
            )
        ]

        # -----------------------------------------------------------
        # 12. Apply the exact requested physical-depth range
        # -----------------------------------------------------------

        dataframe = dataframe[
            (
                dataframe["depth"]
                >= minimum_depth
            )
            & (
                dataframe["depth"]
                <= maximum_depth
            )
        ]

        # -----------------------------------------------------------
        # 13. Keep only observations where at least one of the
        #     required overlapping model variables is actually
        #     measured.
        #
        #     We do NOT manufacture missing T/S values.
        # -----------------------------------------------------------

        temperature_available = (
            pd.to_numeric(
                dataframe["TEMP"],
                errors="coerce",
            ).notna()
        )

        salinity_available = (
            pd.to_numeric(
                dataframe["PSAL"],
                errors="coerce",
            ).notna()
        )

        dataframe = dataframe[
            temperature_available
            | salinity_available
        ]

        if dataframe.empty:

            return {
                "count": 0,
                "observations": [],
            }

        # -----------------------------------------------------------
        # 14. Sort observations for predictable profile handling
        # -----------------------------------------------------------

        dataframe = dataframe.sort_values(
            by=[
                "TIME",
                "PLATFORM_NUMBER",
                "depth",
            ]
        )

        # -----------------------------------------------------------
        # 15. Build clean API records
        # -----------------------------------------------------------

        observations = []

        for _, row in dataframe.iterrows():

            latitude = safe_float(
                row["LATITUDE"]
            )

            longitude = safe_float(
                row["LONGITUDE"]
            )

            depth = safe_float(
                row["depth"]
            )

            temperature = safe_float(
                row["TEMP"]
            )

            salinity = safe_float(
                row["PSAL"]
            )

            if (
                latitude is None
                or longitude is None
                or depth is None
            ):
                continue

            timestamp = pd.Timestamp(
                row["TIME"]
            ).to_pydatetime()

            if timestamp.tzinfo is None:
                timestamp = timestamp.replace(
                    tzinfo=timezone.utc
                )
            else:
                timestamp = (
                    timestamp.astimezone(
                        timezone.utc
                    )
                )

            try:
                platform_number = int(
                    row["PLATFORM_NUMBER"]
                )

            except (
                TypeError,
                ValueError,
            ):
                continue

            observations.append(
                {
                    "platform_number": (
                        platform_number
                    ),
                    "source": "Argo",
                    "time": timestamp,
                    "latitude": latitude,
                    "longitude": longitude,
                    "depth": depth,
                    "temperature": temperature,
                    "salinity": salinity,

                    # Do NOT fabricate current observations.
                    "current_u": None,
                    "current_v": None,
                }
            )

        # -----------------------------------------------------------
        # 16. Return the real processed observations
        # -----------------------------------------------------------

        return {
            "count": len(observations),
            "observations": observations,
        }