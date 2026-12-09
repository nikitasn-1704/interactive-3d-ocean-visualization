import xarray as xr
from pathlib import Path

folder = Path("data/raw/copernicus")

files = [
    "copernicus_temperature.nc",
    "copernicus_salinity.nc",
    "copernicus_currents.nc"
]

for filename in files:
    path = folder / filename

    print("\n" + "=" * 50)
    print("FILE:", filename)

    with xr.open_dataset(path) as ds:
        print("Dimensions:", dict(ds.sizes))
        print("Variables:", list(ds.data_vars))

        for coord in ["time", "depth", "latitude", "longitude"]:
            if coord in ds.coords:
                values = ds[coord].values
                print(
                    coord,
                    "START:", values.min(),
                    "END:", values.max()
                )