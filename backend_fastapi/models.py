"""Pydantic schemas for the companion Python FastAPI BriefReady backend."""
from typing import Literal, Optional
from pydantic import BaseModel, Field

BriefLabel = Literal["confirmed", "unclear", "missing"]


class ContradictionPair(BaseModel):
    quote_a: str
    source_message_id_a: str
    quote_b: str
    source_message_id_b: str
    explanation: str
    resolved: bool = False
    resolution_note: Optional[str] = None


class BriefItem(BaseModel):
    id: str
    category_key: str
    category: str
    value: str
    label: BriefLabel
    source_quote: Optional[str] = None
    quote_verified: bool = False
    downgrade_reason: Optional[str] = None
    vague_terms: list[str] = Field(default_factory=list)
    question: Optional[str] = None
    client_answer: Optional[str] = None
    contradiction: Optional[ContradictionPair] = None
    priority: int = 3


class CreateBriefRequest(BaseModel):
    text: str = Field(..., min_length=6, max_length=12000)


class UpdateItemRequest(BaseModel):
    value: Optional[str] = Field(default=None, max_length=500)
    label: Optional[BriefLabel] = None
    source_quote: Optional[str] = Field(default=None, max_length=500)
    question: Optional[str] = Field(default=None, max_length=300)
    client_answer: Optional[str] = Field(default=None, max_length=500)
    resolution_note: Optional[str] = Field(default=None, max_length=400)
    resolve_contradiction: bool = False


class ReplyRequest(BaseModel):
    text: str = Field(..., min_length=2, max_length=12000)
