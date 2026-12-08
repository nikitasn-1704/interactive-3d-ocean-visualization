
from datetime import datetime, timezone

from fastapi import APIRouter, Query, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models.observation import Observation
from schemas.observation import ObservationResponse
from services.observation_service import get_observations


router = APIRouter(
    prefix="/api/observations",
    tags=["Ocean Observations"],
)


@router.get(
    "/",
    response_model=ObservationResponse,
)
def fetch_observations(
    minimum_longitude: float = Query(-180.0),
    maximum_longitude: float = Query(180.0),
    minimum_latitude: float = Query(-80.0),
    maximum_latitude: float = Query(90.0),
    minimum_depth: float = Query(0.0),
    maximum_depth: float = Query(2000.0),
    start_time: datetime | None = Query(None),
    end_time: datetime | None = Query(None),
    db: Session = Depends(get_db),
):
    try:
        result = get_observations(
            minimum_longitude=minimum_longitude,
            maximum_longitude=maximum_longitude,
            minimum_latitude=minimum_latitude,
            maximum_latitude=maximum_latitude,
            minimum_depth=minimum_depth,
            maximum_depth=maximum_depth,
            start_time=(
                start_time.astimezone(timezone.utc)
                if start_time is not None else None
            ),
            end_time=(
                end_time.astimezone(timezone.utc)
                if end_time is not None else None
            ),
        )

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )

    except FileNotFoundError:
        raise HTTPException(
            status_code=503,
            detail="Argo data provider is currently unavailable. Please try again later.",
        )

    try:
        for item in result["observations"]:
            existing = db.query(Observation).filter(
                Observation.platform_number == item["platform_number"],
                Observation.time == item["time"],
                Observation.latitude == item["latitude"],
                Observation.longitude == item["longitude"],
                Observation.depth == item["depth"],
            ).first()

            if existing is None:
                db.add(Observation(**item))

        db.commit()

    except Exception:
        db.rollback()
        raise

    return result
