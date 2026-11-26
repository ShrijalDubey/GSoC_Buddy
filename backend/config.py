from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field, AliasChoices

# Resolve .env from the backend/ directory regardless of cwd
_HERE = Path(__file__).parent
_ENV_CANDIDATES = [_HERE / ".env", _HERE.parent / ".env"]
_ENV_FILE = next((str(p) for p in _ENV_CANDIDATES if p.exists()), ".env")

class Settings(BaseSettings):
    github_token: str = Field(default="", validation_alias=AliasChoices("GSOC_BUDDY_GITHUB_TOKEN", "GITHUB_TOKEN"))
    groq_api_key: str = Field(default="", validation_alias=AliasChoices("GSOC_BUDDY_GROQ_API_KEY", "GROQ_API_KEY"))
    groq_model: str = Field(default="openai/gpt-oss-120b", validation_alias=AliasChoices("GSOC_BUDDY_GROQ_MODEL", "GROQ_MODEL"))
    groq_fallback_model: str = Field(default="openai/gpt-oss-20b", validation_alias=AliasChoices("GSOC_BUDDY_GROQ_FALLBACK_MODEL", "GROQ_FALLBACK_MODEL"))
    mapper_backend: str = Field(default="keyword", validation_alias=AliasChoices("GSOC_BUDDY_MAPPER_BACKEND", "MAPPER_BACKEND"))
    allowed_origins: List[str] = Field(
        default=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:5174",
            "http://127.0.0.1:5174",
            "http://localhost:3000",
        ],
        validation_alias=AliasChoices("GSOC_BUDDY_ALLOWED_ORIGINS", "ALLOWED_ORIGINS")
    )
    max_repo_files: int = Field(default=2000, validation_alias=AliasChoices("GSOC_BUDDY_MAX_REPO_FILES", "MAX_REPO_FILES"))
    max_content_files: int = Field(default=150, validation_alias=AliasChoices("GSOC_BUDDY_MAX_CONTENT_FILES", "MAX_CONTENT_FILES"))
    max_file_content_bytes: int = Field(default=60000, validation_alias=AliasChoices("GSOC_BUDDY_MAX_FILE_CONTENT_BYTES", "MAX_FILE_CONTENT_BYTES"))
    max_issues_per_repo: int = Field(default=3000, validation_alias=AliasChoices("GSOC_BUDDY_MAX_ISSUES_PER_REPO", "MAX_ISSUES_PER_REPO"))
    sync_interval_minutes: int = Field(default=360, validation_alias=AliasChoices("GSOC_BUDDY_SYNC_INTERVAL_MINUTES", "SYNC_INTERVAL_MINUTES"))
    database_url: str = Field(default="postgresql://postgres:postgres@localhost:5432/gsoc_buddy", validation_alias=AliasChoices("GSOC_BUDDY_DATABASE_URL", "DATABASE_URL"))
    github_client_id: str = Field(default="", validation_alias=AliasChoices("GSOC_BUDDY_GITHUB_CLIENT_ID", "GITHUB_CLIENT_ID"))
    github_client_secret: str = Field(default="", validation_alias=AliasChoices("GSOC_BUDDY_GITHUB_CLIENT_SECRET", "GITHUB_CLIENT_SECRET"))
    github_redirect_uri: str = Field(default="", validation_alias=AliasChoices("GSOC_BUDDY_GITHUB_REDIRECT_URI", "GITHUB_REDIRECT_URI"))
    encryption_key: str = Field(default="", validation_alias=AliasChoices("GSOC_BUDDY_ENCRYPTION_KEY", "ENCRYPTION_KEY"))
    jwt_secret: str = Field(default="jwt_fallback_secret_key_123", validation_alias=AliasChoices("GSOC_BUDDY_JWT_SECRET", "JWT_SECRET"))
    app_env: str = Field(default="development", validation_alias=AliasChoices("GSOC_BUDDY_APP_ENV", "APP_ENV"))

    model_config = SettingsConfigDict(
        env_file=_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore"
    )

# Instantiate settings
settings = Settings()
