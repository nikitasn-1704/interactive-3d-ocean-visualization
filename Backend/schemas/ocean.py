from datetime import datetime

from pydantic import BaseModel


class OceanData(BaseModel):
    time: datetime

    depth: list[float]
    latitude: list[float]
    longitude: list[float]

    temperature: list[list[list[float | None]]]
    salinity: list[list[list[float | None]]]
    current_u: list[list[list[float | None]]]
    current_v: list[list[list[float | None]]]

    bathymetry: list[list[float | None]]