from datetime import datetime

from fastapi import APIRouter, Query

from schemas.ocean import OceanData
from services.ocean_service import get_ocean_data as fetch_ocean_data


router = APIRouter(
    prefix="/api/ocean",
    tags=["Ocean Data"]
)


@router.get("/", response_model=OceanData)
def get_ocean_data(
    minimum_longitude: float = Query(-10.0),
    maximum_longitude: float = Query(0.0),
    minimum_latitude: float = Query(30.0),
    maximum_latitude: float = Query(40.0),
    minimum_depth: float = Query(0.0),
    maximum_depth: float = Query(50.0),
    target_time: datetime | None = Query(None),
):
    return fetch_ocean_data(
        minimum_longitude=minimum_longitude,
        maximum_longitude=maximum_longitude,
        minimum_latitude=minimum_latitude,
        maximum_latitude=maximum_latitude,
        minimum_depth=minimum_depth,
        maximum_depth=maximum_depth,
        target_time=(
            target_time.isoformat()
            if target_time is not None
            else None
        ),
    )