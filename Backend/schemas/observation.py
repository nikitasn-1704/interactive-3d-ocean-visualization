from datetime import datetime

from pydantic import BaseModel


class ObservationPoint(BaseModel):
    platform_number: int
    source: str

    time: datetime

    latitude: float
    longitude: float
    depth: float

    temperature: float | None
    salinity: float | None

    current_u: float | None
    current_v: float | None


class ObservationResponse(BaseModel):
    count: int
    observations: list[ObservationPoint]