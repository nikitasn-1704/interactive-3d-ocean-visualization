
import xarray as xr

file_path = r"C:\Users\anany\Downloads\interactive-3d-ocean-visualization-main\interactive-3d-ocean-visualization-main\AIML_Analytics\data\raw\argo\aoml\1902458\profiles\R1902458_124.nc"

ds = xr.open_dataset(file_path)

variables = [
    "PLATFORM_NUMBER",
    "CYCLE_NUMBER",
    "JULD",
    "LATITUDE",
    "LONGITUDE",
    "PRES",
    "PRES_QC",
    "TEMP",
    "TEMP_QC",
    "PSAL",
    "PSAL_QC"
]

for name in variables:
    if name in ds:
        da = ds[name]
        print(f"\n{name}")
        print("Dimensions:", da.dims)
        print("Shape:", da.shape)
        print("Units:", da.attrs.get("units", "Not specified"))
        print("Sample values:", da.values.reshape(-1)[:8])

ds.close()


