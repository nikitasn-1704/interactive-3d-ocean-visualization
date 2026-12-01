import numpy as np
import xarray as xr


MODEL_DIMS = (
    "depth",
    "latitude",
    "longitude",
)


def _prepare_model_variable(
    data: xr.DataArray,
) -> xr.DataArray:
    """
    Prepare one real 3D model variable without changing
    the scientific values.

    Operations:
    - enforce depth/latitude/longitude order
    - sort coordinates
    - remove duplicate coordinates
    - convert non-finite values to missing values
    """

    data = data.transpose(*MODEL_DIMS)

    data = data.sortby(
        list(MODEL_DIMS)
    )

    for dimension in MODEL_DIMS:
        data = data.drop_duplicates(
            dim=dimension
        )

    data = data.where(
        np.isfinite(data)
    )

    return data


def _verify_common_model_grid(
    reference: xr.DataArray,
    *others: xr.DataArray,
) -> None:
    """
    Verify that all model variables use the same
    depth/latitude/longitude grid.

    We raise an error instead of silently changing
    or interpolating real scientific data.
    """

    for data in others:

        for dimension in MODEL_DIMS:

            if not np.array_equal(
                reference[dimension].values,
                data[dimension].values,
            ):
                raise RuntimeError(
                    "Model variables do not share "
                    "the same spatial/depth grid."
                )


def preprocess_model_variables(
    temperature: xr.DataArray,
    salinity: xr.DataArray,
    current_u: xr.DataArray,
    current_v: xr.DataArray,
):
    """
    Preprocess the real 3D model variables and verify
    that they share a common grid.
    """

    temperature = _prepare_model_variable(
        temperature
    )

    salinity = _prepare_model_variable(
        salinity
    )

    current_u = _prepare_model_variable(
        current_u
    )

    current_v = _prepare_model_variable(
        current_v
    )

    _verify_common_model_grid(
        temperature,
        salinity,
        current_u,
        current_v,
    )

    return (
        temperature,
        salinity,
        current_u,
        current_v,
    )

def preprocess_bathymetry(
    bathymetry: xr.DataArray,
    latitude: np.ndarray,
    longitude: np.ndarray,
) -> xr.DataArray:
    """
    Preprocess real bathymetry and align it with
    the model latitude/longitude grid.
    """

    # Normalize latitude coordinate name
    if "latitude" not in bathymetry.coords:
        if "lat" in bathymetry.coords:
            bathymetry = bathymetry.rename({"lat": "latitude"})
        elif "y" in bathymetry.coords:
            bathymetry = bathymetry.rename({"y": "latitude"})
        else:
            raise ValueError(
                "Bathymetry latitude coordinate not found. "
                f"Available coordinates: {list(bathymetry.coords)}"
            )

    # Normalize longitude coordinate name
    if "longitude" not in bathymetry.coords:
        if "lon" in bathymetry.coords:
            bathymetry = bathymetry.rename({"lon": "longitude"})
        elif "x" in bathymetry.coords:
            bathymetry = bathymetry.rename({"x": "longitude"})
        else:
            raise ValueError(
                "Bathymetry longitude coordinate not found. "
                f"Available coordinates: {list(bathymetry.coords)}"
            )

    # Sort coordinates
    bathymetry = bathymetry.sortby("latitude")
    bathymetry = bathymetry.sortby("longitude")

    # Remove duplicate coordinates
    bathymetry = bathymetry.drop_duplicates(
        dim="latitude"
    )

    bathymetry = bathymetry.drop_duplicates(
        dim="longitude"
    )

    # Align bathymetry with the model grid
    bathymetry = bathymetry.sel(
    latitude=np.asarray(latitude).reshape(-1),
    longitude=np.asarray(longitude).reshape(-1),
    method="nearest",
)

    # Preserve missing values; do not fabricate data
    bathymetry = bathymetry.where(
        np.isfinite(bathymetry)
    )

    return bathymetry