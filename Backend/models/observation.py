from sqlalchemy import Column, Integer, Float, String, DateTime
from database import Base


class Observation(Base):
    __tablename__ = "observations"

    id = Column(Integer, primary_key=True, index=True)

    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)

    depth = Column(Float, nullable=False)
    time = Column(DateTime, nullable=False)

    source = Column(String, nullable=False)
    platform_number = Column(Integer, nullable=True)

    temperature = Column(Float)
    salinity = Column(Float)

    current_u = Column(Float)
    current_v = Column(Float)