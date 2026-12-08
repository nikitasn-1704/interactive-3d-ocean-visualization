
"""Match each Argo profile with its corresponding Copernicus sample."""

import numpy as np
import pandas as pd

from config import *


def run(model, argo):
    model = model.copy()
    argo = argo.copy()

    model["time"] = pd.to_datetime(model["time"])
    argo["time"] = pd.to_datetime(argo["time"])

    model["profile_id"] = model["profile_id"].astype(str)
    argo["profile_id"] = argo["profile_id"].astype(str)

    model_groups = {
        str(pid): group.sort_values("depth")
        for pid, group in model.groupby("profile_id")
    }

    matched_rows = []
    rejected_distance = 0
    rejected_time = 0
    rejected_depth = 0

    for profile_id, observations in argo.groupby("profile_id"):

        model_profile = model_groups.get(str(profile_id))

        if model_profile is None or model_profile.empty:
            rejected_depth += len(observations)
            continue

        first_obs = observations.iloc[0]
        first_model = model_profile.iloc[0]

        # Check geographical distance
        lat_gap = first_obs["lat"] - first_model["lat"]
        lon_gap = (
            first_obs["lon"] - first_model["lon"]
        ) * np.cos(np.radians(first_obs["lat"]))

        distance = np.hypot(lat_gap, lon_gap)

        if distance > MAX_DIST_DEG:
            rejected_distance += len(observations)
            continue

        # Check time difference
        time_gap = abs(
            (first_obs["time"] - first_model["time"]).total_seconds()
        ) / 86400

        if time_gap > MAX_TIME_DAYS:
            rejected_time += len(observations)
            continue

        model_depths = model_profile["depth"].to_numpy()

        for _, obs in observations.iterrows():

            # Find closest Copernicus depth
            idx = np.argmin(np.abs(model_depths - obs["depth"]))
            selected = model_profile.iloc[idx]

            depth_gap = abs(obs["depth"] - selected["depth"])
            allowed_gap = max(
                DEPTH_TOL_ABS,
                DEPTH_TOL_REL * obs["depth"]
            )

            if depth_gap > allowed_gap:
                rejected_depth += 1
                continue

            matched_rows.append({
                "profile_id": profile_id,
                "lat": obs["lat"],
                "lon": obs["lon"],
                "time": obs["time"],
                "depth": obs["depth"],
                "m_depth": selected["depth"],
                "obs_temp": obs["temp"],
                "obs_sal": obs["sal"],
                "model_temp": selected["temp"],
                "model_sal": selected["sal"]
            })

    if not matched_rows:
        raise SystemExit(
            "No matched observations. Check profile IDs, time and depth."
        )

    result = pd.DataFrame(matched_rows)

    # Average observations mapped to the same model depth
    output = result.groupby(
        ["profile_id", "m_depth"], as_index=False
    ).agg({
        "lat": "first",
        "lon": "first",
        "time": "first",
        "depth": "mean",
        "obs_temp": "mean",
        "obs_sal": "mean",
        "model_temp": "first",
        "model_sal": "first"
    })

    info = {
        "tolerances": {
            "max_dist_deg": MAX_DIST_DEG,
            "max_time_days": MAX_TIME_DAYS,
            "depth_tol_abs_m": DEPTH_TOL_ABS,
            "depth_tol_rel": DEPTH_TOL_REL
        },
        "argo_rows": int(len(argo)),
        "argo_profiles": int(argo["profile_id"].nunique()),
        "matched_rows": int(len(output)),
        "matched_profiles": int(output["profile_id"].nunique()),
        "rejected_by": {
            "distance": rejected_distance,
            "time": rejected_time,
            "depth": rejected_depth
        }
    }

    print("\nMATCHING RESULTS:")
    print(info)

    return output, info


if __name__ == "__main__":
    from load_data import load_all

    m, a = load_all()
    out, info = run(m, a)

    PROC.mkdir(parents=True, exist_ok=True)
    out.to_csv(PROC / "matched.csv", index=False)

    print("\nMatched sample:")
    print(out.head())
