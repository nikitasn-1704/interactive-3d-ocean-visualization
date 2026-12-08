
from datetime import datetime

from fastapi import APIRouter, Query, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models.model_data import ModelData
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
    db: Session = Depends(get_db),
):
    try:
        result = fetch_ocean_data(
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
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc)
        )

    records = []

    try:
        db.query(ModelData).filter(
            ModelData.time == result["time"],
            ModelData.latitude >= minimum_latitude,
            ModelData.latitude <= maximum_latitude,
            ModelData.longitude >= minimum_longitude,
            ModelData.longitude <= maximum_longitude,
            ModelData.depth >= minimum_depth,
            ModelData.depth <= maximum_depth,
        ).delete(synchronize_session=False)

        for k, depth in enumerate(result["depth"]):
            for i, latitude in enumerate(result["latitude"]):
                for j, longitude in enumerate(result["longitude"]):

                    temperature = result["temperature"][k][i][j]
                    salinity = result["salinity"][k][i][j]
                    current_u = result["current_u"][k][i][j]
                    current_v = result["current_v"][k][i][j]
                    bathymetry = result["bathymetry"][i][j]

                    if all(
                        value is None
                        for value in (
                            temperature,
                            salinity,
                            current_u,
                            current_v,
                            bathymetry,
                        )
                    ):
                        continue

                    records.append(
                        ModelData(
                            latitude=latitude,
                            longitude=longitude,
                            depth=depth,
                            time=result["time"],
                            temperature=temperature,
                            salinity=salinity,
                            current_u=current_u,
                            current_v=current_v,
                            bathymetry=bathymetry,
                        )
                    )

        db.add_all(records)
        db.commit()

    except Exception:
        db.rollback()
        raise

    return result
