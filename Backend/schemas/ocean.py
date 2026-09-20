from pydantic import BaseModel


class OceanData(BaseModel):
    location: str
    temperature: float
    salinity: float
    depth: float
    wave_height: float