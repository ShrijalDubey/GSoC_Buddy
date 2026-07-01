import os
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field

class Settings(BaseSettings):
    github_token: str = Field(default="", validation_alias="GITHUB_TOKEN")
    groq_api_key: str = Field(default="", validation_alias="GROQ_API_KEY")
    mapper_backend: str = Field(default="keyword", validation_alias="MAPPER_BACKEND")
    allowed_origins: List[str] = Field(
        default=["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:3000"],
        validation_alias="ALLOWED_ORIGINS"
    )
    max_repo_files: int = Field(default=500, validation_alias="MAX_REPO_FILES")
    database_path: str = Field(default="meridian.db", validation_alias="DATABASE_PATH")

    # Load from environment variables or .env file
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )

# Instantiate settings
settings = Settings()
