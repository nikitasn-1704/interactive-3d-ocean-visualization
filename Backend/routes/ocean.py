from fastapi import APIRouter
from schemas.ocean import OceanData

router = APIRouter(
    prefix="/api/ocean",
    tags=["Ocean Data"]
)


@router.get("/", response_model=OceanData)
def get_ocean_data():
    return {
        "location": "Indian Ocean",
        "temperature": 27.5,
        "salinity": 35.2,
        "depth": 1000,
        "wave_height": 1.8
    }