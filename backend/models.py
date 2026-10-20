from typing import List, Optional, Literal
from pydantic import BaseModel, Field

class FileNode(BaseModel):
    path: str
    module: str
    language: str
    centrality: float = 0.0
    open_issue_count: int = 0

class Edge(BaseModel):
    source: str
    target: str
    type: str = "import"

class Issue(BaseModel):
    id: int
    number: int
    title: str
    body: str
    labels: List[str] = Field(default_factory=list)
    comment_count: int = 0
    created_at: str
    updated_at: str
    assignees: List[str] = Field(default_factory=list)
    is_stale: bool = False
    difficulty: Literal["easy", "medium", "hard"] = "medium"
    difficulty_score: Optional[float] = None
    difficulty_reasons: List[str] = Field(default_factory=list)
    difficulty_confidence: Optional[float] = None
    reactions: int = 0
    author_association: Optional[str] = None
    first_pr_confidence: float = 0.0

class Mapping(BaseModel):
    issue_id: int
    file_path: str
    confidence: float
    matched_term: str

class RepoHealth(BaseModel):
    median_first_response_hours: Optional[float] = None
    merge_rate: Optional[float] = None
    setup_hint: str = ""

# Additional models for API requests/responses
class Repository(BaseModel):
    id: Optional[int] = None
    owner: str
    repo: str
    ingested_at: Optional[str] = None
    default_branch: str = "main"
    health: Optional[RepoHealth] = None

class MappingFeedback(BaseModel):
    issue_id: int
    file_path: str
    feedback_type: Literal["up", "down"]

class IssueDifficultyFeedbackRequest(BaseModel):
    suggested_level: Literal["easy", "medium", "hard", "easier", "harder"]
