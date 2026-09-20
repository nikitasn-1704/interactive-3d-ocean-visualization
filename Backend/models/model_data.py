from sqlalchemy import Column, Integer, Float, DateTime
from database import Base


class ModelData(Base):
    __tablename__ = "model_data"

    id = Column(Integer, primary_key=True, index=True)

    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)

    depth = Column(Float, nullable=False)
    time = Column(DateTime, nullable=False)

    temperature = Column(Float)
    salinity = Column(Float)

    current_u = Column(Float)
    current_v = Column(Float)

    bathymetry = Column(Float)