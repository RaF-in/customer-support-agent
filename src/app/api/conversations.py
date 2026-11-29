"""Tenant-scoped conversational endpoints (T6, CR-R1/R2/R4/R5 over HTTP).

    POST /tenants/{t}/conversations                      → 201
    POST /tenants/{t}/conversations/{cid}/messages       → 200
    GET  /tenants/{t}/conversations/{cid}/messages       → 200
    POST /tenants/{t}/conversations/stream               → 200 text/event-stream
    POST /tenants/{t}/conversations/{cid}/messages/stream → 200 text/event-stream

Deliberately thin (the ``api/approvals.py`` shape): parsing + error mapping
only — every semantic lives behind the conversation service. ``tenant_id``
comes from the URL path alone (A3/A4; no auth in MVP). Unknown and
cross-tenant conversation ids raise one byte-identical 404 raised in one
place in the service (no oracle, CR-R12/N3). Bad messages are 422 (the
strip-aware body validator here; the service re-validates — defense in
depth). Infrastructure failures surface as the single 500 the service
raises (CR-N1). ``outcome`` rides every turn response — R5's observability
lever — with the optional ``workflow`` name behind it.

The two ``/stream`` routes (test-frontend A3/A4/A9) are additive beside the
three above: the same turn, delivered as Server-Sent Events over a plain
POST. They reuse ``MessageBody`` and ``_map_turn_errors``, so everything
that can be known before the stream opens keeps its real HTTP status (422
bad message, 404 unknown or cross-tenant conversation, 500 store
unreachable); whatever fails after it opens is an ``error`` event — once the
status line is sent it cannot be taken back. The response body is only an
SSE encoding of the service's events: this layer adds no timeout, no
buffering, and no cancellation — a reader that goes away cancels nothing.
"""

import json
import logging
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException, Path
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, field_validator

from app.application.conversations import (
    ConversationNotFoundError,
    ConversationUnavailableError,
    InvalidMessageError,
    get_transcript as read_transcript,
    send_message,
    start_conversation,
)
from app.application.turn_events import (
    TurnEvent,
    ensure_conversation,
    stream_send_message,
    stream_start_conversation,
)
from app.domain.conversations import ConversationMessageRecord
from app.domain.enums import MessageKind, MessageRole, TurnOutcome
from app.infrastructure.settings import Settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/tenants/{tenant_id}", tags=["conversations"])


class MessageBody(BaseModel):
    """One user message — strip-aware, length-capped (CR edge-case table).

    Whitespace-only is rejected (there is nothing to route); the cap reads
    ``CONVERSATION_MAX_MESSAGE_CHARS`` at call time, so the setting stays a
    live tunable (A13) rather than an import-time constant.
    """

    message: str

    @field_validator("message")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("message must not be empty or whitespace-only")
        cap = Settings().CONVERSATION_MAX_MESSAGE_CHARS
        if len(value) > cap:
            raise ValueError(f"message exceeds the maximum of {cap} characters")
        return value


class TurnResponse(BaseModel):
    """One completed turn: the reply plus what produced it (CR-R1/R5)."""

    conversation_id: UUID
    message_id: UUID
    reply: str
    outcome: TurnOutcome
    workflow: Optional[str] = None


class MessageOut(BaseModel):
    """One transcript row in the declared read shape (CR-R4)."""

    seq: int
    role: MessageRole
    kind: MessageKind
    content: str
    created_at: datetime
    pending_request_id: Optional[UUID] = None
    data: Optional[dict[str, Any]] = None


class TranscriptResponse(BaseModel):
    conversation_id: UUID
    messages: list[MessageOut]


def _map_turn_errors(error: Exception) -> None:
    """Raise the HTTP mapping for one service turn error (single point)."""
    if isinstance(error, InvalidMessageError):
        raise HTTPException(status_code=422, detail=str(error)) from error
    if isinstance(error, ConversationNotFoundError):
        # Unknown and cross-tenant ids land here alike — byte-identical
        # (raised as one string in the service; no oracle, CR-R12).
        raise HTTPException(status_code=404, detail=str(error)) from error
    if isinstance(error, ConversationUnavailableError):
        raise HTTPException(status_code=500, detail=str(error)) from error
    raise error  # unknown — let FastAPI's handler have it (a bug, not a state)


@router.post("/conversations", status_code=201, response_model=TurnResponse)
async def start(
    body: MessageBody,
    tenant_id: str = Path(min_length=1),
    user_id: Optional[str] = Header(default=None, alias="X-User-Id"),
) -> TurnResponse:
    """Start a conversation: the header is created implicitly by this first
    message and the new conversation id rides the 201 (CR-R2).

    The optional ``X-User-Id`` header binds the conversation's owner once,
    at creation (LM A2/A3): caller-asserted identity in MVP — stripped of
    surrounding whitespace, ignored when blank, never per-message (the
    messages endpoint ignores user headers; the bound owner wins).
    """
    cleaned_user = (user_id or "").strip() or None
    try:
        result = await start_conversation(tenant_id, body.message, cleaned_user)
    except (InvalidMessageError, ConversationNotFoundError,
            ConversationUnavailableError) as error:
        _map_turn_errors(error)
    return TurnResponse(
        conversation_id=result.conversation_id,
        message_id=result.message_id,
        reply=result.reply,
        outcome=result.outcome,
        workflow=getattr(result, "workflow", None),
    )


@router.post(
    "/conversations/{conversation_id}/messages",
    status_code=200,
    response_model=TurnResponse,
)
async def message(
    body: MessageBody,
    tenant_id: str = Path(min_length=1),
    conversation_id: UUID = Path(),
) -> TurnResponse:
    """One turn on an existing conversation (CR-R1). Unknown or cross-tenant
    ids → the same 404, never a silent new conversation (CR-R12)."""
    try:
        result = await send_message(tenant_id, conversation_id, body.message)
    except (InvalidMessageError, ConversationNotFoundError,
            ConversationUnavailableError) as error:
        _map_turn_errors(error)
    return TurnResponse(
        conversation_id=result.conversation_id,
        message_id=result.message_id,
        reply=result.reply,
        outcome=result.outcome,
        workflow=getattr(result, "workflow", None),
    )


@router.get(
    "/conversations/{conversation_id}/messages",
    response_model=TranscriptResponse,
)
async def transcript(
    tenant_id: str = Path(min_length=1),
    conversation_id: UUID = Path(),
) -> TranscriptResponse:
    """The read surface: one conversation's messages, chronological by
    ``seq`` (CR-R4) — the async-approval delivery path too (CR-R10)."""
    try:
        rows = await read_transcript(tenant_id, conversation_id)
    except (InvalidMessageError, ConversationNotFoundError,
            ConversationUnavailableError) as error:
        _map_turn_errors(error)
    return TranscriptResponse(
        conversation_id=conversation_id,
        messages=[_row_out(row) for row in rows],
    )


def _row_out(row: ConversationMessageRecord) -> MessageOut:
    return MessageOut(
        seq=row.seq,
        role=row.role,
        kind=row.kind,
        content=row.content,
        created_at=row.created_at,
        pending_request_id=row.pending_request_id,
        data=row.data,
    )


# --------------------------------------------------------------------------
# Streaming turns — SSE over a plain POST (test-frontend A3/A4/A9)
# --------------------------------------------------------------------------

# ``Connection`` is hop-by-hop and meaningful on HTTP/1.1 only (an HTTP/2
# server drops it); the other two ask every proxy in the path not to cache
# or buffer, so events reach the browser as they are published.
_STREAM_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}


def _sse(event: TurnEvent) -> bytes:
    """One event in its wire form: an ``event:`` line, a one-line ``data:``
    JSON line, and the blank line that ends the block. ``json.dumps`` escapes
    every line break inside a string, so the ``data:`` line is always one
    line whatever the reply contains."""
    data = json.dumps(event.data, ensure_ascii=False)
    return f"event: {event.name}\ndata: {data}\n\n".encode("utf-8")


async def _sse_body(events: AsyncIterator[TurnEvent]) -> AsyncIterator[bytes]:
    """Encode the service's events one at a time, as they arrive — nothing
    is collected, so a turn's events are written the moment they publish.
    The last event (``done`` or ``error``) simply ends the iterator, which
    closes the response."""
    async for event in events:
        yield _sse(event)


def _stream_response(events: AsyncIterator[TurnEvent]) -> StreamingResponse:
    return StreamingResponse(
        _sse_body(events),
        media_type="text/event-stream",
        headers=_STREAM_HEADERS,
    )


# OpenAPI for the stream routes' 200: a text/event-stream body — one
# ``TurnEvent`` per block, so a flat string rather than a JSON model.
_STREAM_OK: dict[int, dict[str, Any]] = {
    200: {"content": {"text/event-stream": {"schema": {"type": "string"}}}},
}


@router.post(
    "/conversations/stream",
    status_code=200,
    response_class=StreamingResponse,
    responses=_STREAM_OK,
)
async def start_stream(
    body: MessageBody,
    tenant_id: str = Path(min_length=1),
    user_id: Optional[str] = Header(default=None, alias="X-User-Id"),
) -> StreamingResponse:
    """Start a conversation and stream its first turn as Server-Sent Events
    (``accepted``, progress, ``reply_delta``, then ``done`` or ``error``).

    The same body and the same ``X-User-Id`` handling as ``start``. There is
    deliberately no pre-stream check here: the header is what this request
    creates, so a blank message is a 422 from the body validator and a failed
    creation — the store is unreachable — arrives as an ``error`` event,
    because the response has already opened by then."""
    cleaned_user = (user_id or "").strip() or None
    return _stream_response(
        stream_start_conversation(tenant_id, body.message, cleaned_user)
    )


@router.post(
    "/conversations/{conversation_id}/messages/stream",
    status_code=200,
    response_class=StreamingResponse,
    responses={
        **_STREAM_OK,
        404: {"description": "Unknown conversation id — or another tenant's (indistinguishable)"},
        500: {"description": "The conversation store cannot answer"},
    },
)
async def message_stream(
    body: MessageBody,
    tenant_id: str = Path(min_length=1),
    conversation_id: UUID = Path(),
) -> StreamingResponse:
    """One turn on an existing conversation, streamed (the same events as
    ``start_stream``).

    The conversation is checked to exist for this tenant *before* the
    response is returned — so an unknown or cross-tenant id is the same
    real 404 as ``message`` and ``transcript`` return, never an ``error``
    event on an open stream, and a store that cannot answer is the same
    500. From ``accepted`` on, failures are ``error`` events."""
    try:
        await ensure_conversation(tenant_id, conversation_id)
    except (ConversationNotFoundError, ConversationUnavailableError) as error:
        _map_turn_errors(error)
    return _stream_response(
        stream_send_message(tenant_id, conversation_id, body.message)
    )
