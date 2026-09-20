from fastapi import FastAPI
from database import Base, engine
from models.model_data import ModelData
from models.observation import Observation
from routes.ocean import router as ocean_router

app = FastAPI(
    title="Interactive 3D Ocean Visualization API",
    description="Backend API for the Interactive 3D Ocean Visualization Platform",
    version="1.0.0"
)

Base.metadata.create_all(bind=engine)

app.include_router(ocean_router)


@app.get("/")
def root():
    return {
        "message": "Ocean Visualization API is running"
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy"
    }