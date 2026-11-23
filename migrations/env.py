import os

from alembic import context
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from backend.db.models import Base
from backend.db.session import sqlalchemy_url

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

url = (
    context.config.attributes.get("url")
    or os.environ.get("DATABASE_URL_UNPOOLED")
    or os.environ["DATABASE_URL"]
)
engine = create_engine(sqlalchemy_url(url), poolclass=NullPool)

with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
