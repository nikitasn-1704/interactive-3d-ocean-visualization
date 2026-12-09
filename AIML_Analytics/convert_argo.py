
from pathlib import Path
import numpy as np
import pandas as pd
import xarray as xr

# ==========================================
# 1. INPUT AND OUTPUT PATHS
# ==========================================

INPUT = Path("data/raw/argo")
OUTPUT = Path("data/processed/argo_profiles.csv")

# Process ALL files. Do not skip R or SR files.
files = sorted(INPUT.rglob("*.nc"))

print(f"Total Argo files found: {len(files)}", flush=True)

rows = []
errors = 0

GOOD_FLAGS = {"1", "2"}


# ==========================================
# 2. HELPER FUNCTIONS
# ==========================================

def qc_good(value):
    if isinstance(value, (bytes, np.bytes_)):
        value = value.decode("utf-8", errors="ignore")

    return str(value).strip() in GOOD_FLAGS


def decode_char_array(values):
    """Convert NetCDF character arrays into readable strings."""

    if isinstance(values, (bytes, np.bytes_)):
        return values.decode("utf-8", errors="ignore").strip()

    if isinstance(values, str):
        return values.strip()

    values = np.asarray(values).ravel()
    result = ""

    for value in values:
        if isinstance(value, (bytes, np.bytes_)):
            result += value.decode("utf-8", errors="ignore")
        else:
            result += str(value)

    return result.replace("\x00", "").strip()


def clean_array(values):
    arr = np.ma.asarray(values)
    arr = np.asarray(arr.filled(np.nan), dtype=float)

    arr[~np.isfinite(arr)] = np.nan
    arr[np.abs(arr) >= 90000] = np.nan

    return arr


def get_measurement(ds, adjusted, raw, index):

    # Prefer adjusted measurements
    if adjusted in ds:

        values = clean_array(ds[adjusted].values[index])

        if adjusted + "_QC" in ds:

            flags = ds[adjusted + "_QC"].values[index]
            valid = np.array([qc_good(x) for x in flags])

            values[~valid] = np.nan

        else:
            values[:] = np.nan

    else:
        values = np.full(ds.sizes["N_LEVELS"], np.nan)

    # Fall back to raw measurements
    if raw in ds:

        raw_values = clean_array(ds[raw].values[index])

        if raw + "_QC" in ds:

            raw_flags = ds[raw + "_QC"].values[index]
            raw_valid = np.array([qc_good(x) for x in raw_flags])

            raw_values[~raw_valid] = np.nan

        else:
            raw_valid = np.isfinite(raw_values)

        use_raw = ~np.isfinite(values) & raw_valid
        values[use_raw] = raw_values[use_raw]

    return values


# ==========================================
# 3. PROCESS ALL ARGO NETCDF FILES
# ==========================================

for file_number, file in enumerate(files, start=1):

    print(
        f"\nProcessing [{file_number}/{len(files)}]: {file.name}",
        flush=True
    )

    try:

        with xr.open_dataset(
            file,
            engine="netcdf4",
            decode_cf=False
        ) as ds:

            n_profiles = ds.sizes["N_PROF"]

            for p in range(n_profiles):

                # Location
                latitude = float(ds["LATITUDE"].values[p])
                longitude = float(ds["LONGITUDE"].values[p])

                if not np.isfinite(latitude) or not np.isfinite(longitude):
                    continue

                if not (-90 <= latitude <= 90):
                    continue

                if not (-180 <= longitude <= 180):
                    continue

                # Measurements
                pressure = get_measurement(
                    ds, "PRES_ADJUSTED", "PRES", p
                )

                temperature = get_measurement(
                    ds, "TEMP_ADJUSTED", "TEMP", p
                )

                salinity = get_measurement(
                    ds, "PSAL_ADJUSTED", "PSAL", p
                )

                # Date conversion
                juld = float(ds["JULD"].values[p])

                if not np.isfinite(juld) or juld >= 90000:
                    continue

                observation_time = (
                    pd.Timestamp("1950-01-01")
                    + pd.to_timedelta(juld, unit="D")
                )

                # Platform number
                platform = decode_char_array(
                    ds["PLATFORM_NUMBER"].values[p]
                )

                # Cycle number
                cycle = int(ds["CYCLE_NUMBER"].values[p])

                # Keep only valid measurements
                valid = (
                    np.isfinite(pressure)
                    & np.isfinite(temperature)
                    & np.isfinite(salinity)
                    & (pressure >= 0)
                )

                # Unique profile identifier
                profile_id = f"{platform}_{cycle}_{file.stem}_{p}"

                # Store observations
                for level in np.where(valid)[0]:

                    rows.append({

                        "profile_id": profile_id,
                        "platform_number": platform,
                        "cycle_number": cycle,
                        "latitude": latitude,
                        "longitude": longitude,
                        "time": observation_time,
                        "depth_m": float(pressure[level]),
                        "pressure_dbar": float(pressure[level]),
                        "temperature": float(temperature[level]),
                        "salinity": float(salinity[level]),
                        "source": "Argo"
                    })

        print("  Completed successfully", flush=True)

    except Exception as e:

        errors += 1
        print(f"  ERROR: {e}", flush=True)


# ==========================================
# 4. REMOVE EXACT DUPLICATE OBSERVATIONS
# ==========================================

OUTPUT.parent.mkdir(parents=True, exist_ok=True)

df = pd.DataFrame(rows)

if not df.empty:

    df = df.sort_values(
        ["profile_id", "depth_m"]
    ).reset_index(drop=True)

    duplicate_columns = [
        "platform_number",
        "cycle_number",
        "latitude",
        "longitude",
        "time",
        "depth_m",
        "pressure_dbar",
        "temperature",
        "salinity",
        "source"
    ]

    original_rows = len(df)

    df = df.drop_duplicates(
        subset=duplicate_columns,
        keep="first"
    ).reset_index(drop=True)

    duplicates_removed = original_rows - len(df)

    # Save processed dataset
    df.to_csv(OUTPUT, index=False)


    # ======================================
    # 5. CONVERSION SUMMARY
    # ======================================

    print("\n========== CONVERSION SUMMARY ==========")

    print("Files found:", len(files))
    print("Files processed:", len(files) - errors)
    print("Files with errors:", errors)
    print("Rows before deduplication:", original_rows)
    print("Duplicate observations removed:", duplicates_removed)
    print("Valid observation rows:", len(df))
    print("Unique profiles:", df["profile_id"].nunique())
    print("Unique platforms:", df["platform_number"].nunique())
    print("Output file:", OUTPUT)

    print("\nMissing values:")
    print(df.isna().sum())

    print("\nFirst 5 rows:")
    print(df.head().to_string(index=False))

    print("\nArgo conversion completed successfully!")

else:

    print("\nNo valid observations extracted.")
    print("Check input files and quality flags.")
