
"""Load real Argo observations and sample Copernicus at each profile."""

import pandas as pd
import numpy as np
import xarray as xr

from config import (
    MODEL_FILE, SALINITY_FILE, CURRENTS_FILE,
    ARGO_FILE, ARGO_COLS
)


def load_all():
    print("Loading Argo observations...")

    raw = pd.read_csv(ARGO_FILE)

    # Convert actual Argo column names to pipeline names
    rename = {actual: standard for standard, actual in ARGO_COLS.items()}
    argo = raw[list(rename)].rename(columns=rename)

    argo["time"] = pd.to_datetime(argo["time"], errors="coerce")
    argo["profile_id"] = argo["profile_id"].astype(str)

    argo = argo.dropna(
        subset=["time", "lat", "lon", "depth", "temp", "sal"]
    ).reset_index(drop=True)

    print("Argo observations:", len(argo))
    print("Unique profiles:", argo["profile_id"].nunique())

    print("\nOpening Copernicus datasets...")

    model_rows = []

    # Open datasets without converting their entire grids into DataFrames
    with (
        xr.open_dataset(MODEL_FILE) as temp_ds,
        xr.open_dataset(SALINITY_FILE) as sal_ds,
        xr.open_dataset(CURRENTS_FILE) as current_ds
    ):

        profiles = argo.groupby("profile_id", sort=False)

        total = len(profiles)

        for number, (profile_id, group) in enumerate(profiles, start=1):

            # One location and time for each Argo profile
            p = group.iloc[0]

            # Select nearest Copernicus time and geographical location
            selectors = {
                "time": p["time"],
                "latitude": float(p["lat"]),
                "longitude": float(p["lon"])
            }

            t = temp_ds["thetao"].sel(
                **selectors, method="nearest"
            )

            s = sal_ds["so"].sel(
                **selectors, method="nearest"
            )

            u = current_ds["uo"].sel(
                **selectors, method="nearest"
            )

            v = current_ds["vo"].sel(
                **selectors, method="nearest"
            )

            # One row for every Copernicus depth at this profile location
            for i, depth in enumerate(t["depth"].values):

                model_rows.append({
                    "profile_id": profile_id,
                    "time": t["time"].values,
                    "lat": float(t["latitude"].values),
                    "lon": float(t["longitude"].values),
                    "depth": float(depth),
                    "temp": float(t.values[i]),
                    "sal": float(s.values[i]),
                    "u": float(u.values[i]),
                    "v": float(v.values[i])
                })

            if number % 25 == 0 or number == total:
                print(f"Processed profiles: {number}/{total}")

    model = pd.DataFrame(model_rows)

    print("\nCopernicus sampling complete.")
    print("Model rows:", len(model))
    print("Argo rows:", len(argo))

    return model, argo


if __name__ == "__main__":
    model, argo = load_all()

    print("\nMODEL SAMPLE:")
    print(model.head())

    print("\nARGO SAMPLE:")
    print(argo.head())

    print("\nModel shape:", model.shape)
    print("Argo shape:", argo.shape)
