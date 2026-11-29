"""Turn events and the streaming entry points (test-frontend A6/A7/A8/A9).

The seam between the orchestrator graph and HTTP. A streamed turn is the
same ``_run_turn`` as the non-streaming endpoints — given an event sink,
it iterates the graph instead of invoking it and publishes what it sees
(A6: one implementation, optional behaviour). This module owns what the
graph must never know: the per-turn queue, the ``accepted`` / ``done`` /
``error`` envelope events, and the turn's lifecycle.

Lifecycle (A7): the turn runs as its own task, publishing into an
unbounded per-turn queue; the response iterator only reads that queue. A
reader that goes away — a browser that closes or navigates off mid-turn —
therefore cancels nothing: a turn that may already have run actions runs
to completion and commits, and the conversation id in the page URL leads
back to the reply. ``done`` is published only after the transcript
transaction has committed and carries the persisted reply, which is
authoritative over the streamed pieces (A8 — fallback text can replace
tokens already shown).

Errors (A9): whatever the turn raises after the stream opened is one
``error`` event carrying the service's existing detail string for its
class, and it is always the last event. Nothing retries.

Logs carry ids and counts only — never message text, reply text, or token
content. ``ensure_conversation`` is the pre-stream existence check the
messages route needs: it reuses the service's no-oracle lookup, so an
unknown and a cross-tenant id raise the byte-identical error.
"""

import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Optional, Union
from uuid import UUID

from app.application.conversations import (
    ConversationNotFoundError,
    ConversationTurnResult,
    ConversationUnavailableError,
    InvalidMessageError,
    TurnEventSink,
    _coerce_conversation_id,
    _NOT_FOUND_DETAIL,
    _UNAVAILABLE_DETAIL,
    send_message,
    start_conversation,
)
from app.domain import conversations as records

logger = logging.getLogger(__name__)

# The three events this module writes; the graph's progress and reply
# events arrive through the sink and are never produced here.
_ACCEPTED = "accepted"
_DONE = "done"
_ERROR = "error"

# One streamed turn: the service call the entry point runs, given its sink.
Turn = Callable[[TurnEventSink], Awaitable[ConversationTurnResult]]


@dataclass(frozen=True)
class TurnEvent:
    """One line of a turn's stream: the SSE ``event:`` name and the
    ``data:`` object (always JSON-safe — UUIDs are stringified here)."""

    name: str
    data: dict[str, Any]


# Fire-and-forget turn references (the ``_MEMORY_TASKS`` precedent): the
# loop only holds tasks weakly, and a turn must survive its reader.
_TURN_TASKS: set["asyncio.Task[None]"] = set()


@dataclass
class _TurnQueue:
    """The per-turn event sink: an unbounded queue the turn task publishes
    into and exactly one response iterator drains. Bounded by one turn's
    event count and dropped with the turn. ``None`` is the close marker,
    published only once the turn task has finished."""

    queue: "asyncio.Queue[Optional[TurnEvent]]" = field(default_factory=asyncio.Queue)
    conversation_id: Optional[str] = None

    def publish(self, event: str, data: dict[str, Any]) -> None:
        if event == _ACCEPTED:
            self.conversation_id = data.get("conversation_id")
        self.queue.put_nowait(TurnEvent(event, data))

    def close(self) -> None:
        self.queue.put_nowait(None)


def _failure_detail(error: Exception) -> str:
    """The service's single user-meaningful detail for the error's class —
    the same strings the non-streaming endpoints put in their 404 / 422 /
    500 bodies."""
    if isinstance(error, (ConversationNotFoundError, InvalidMessageError)):
        return str(error)
    return _UNAVAILABLE_DETAIL


async def _run_to_end(queue: _TurnQueue, turn: Turn) -> None:
    """The turn task: run the turn to completion whatever the reader does,
    then publish exactly one terminal event and close the queue."""
    try:
        result = await turn(queue.publish)
    except Exception as error:
        queue.publish(_ERROR, {"detail": _failure_detail(error)})
    else:
        queue.publish(
            _DONE,
            {
                "conversation_id": str(result.conversation_id),
                "message_id": str(result.message_id),
                "reply": result.reply,
                "outcome": result.outcome.value,
                "workflow": result.workflow,
                "pending_request_id": (
                    str(result.pending_request_id)
                    if result.pending_request_id
                    else None
                ),
            },
        )
    finally:
        queue.close()


async def _stream(tenant_id: str, queue: _TurnQueue, turn: Turn) -> AsyncIterator[TurnEvent]:
    """Yield the turn's events until its terminal event is delivered. A
    reader that stops earlier leaves the turn task running — never
    cancelled here — and gets one ids-only log line."""
    task = asyncio.create_task(_run_to_end(queue, turn))
    _TURN_TASKS.add(task)
    task.add_done_callback(_TURN_TASKS.discard)
    terminal_delivered = False
    try:
        while True:
            event = await queue.queue.get()
            if event is None:
                return
            terminal_delivered = event.name in (_DONE, _ERROR)
            yield event
    finally:
        if not terminal_delivered:
            logger.info(
                "stream tenant=%s conversation=%s client_left_before_done=1",
                tenant_id,
                queue.conversation_id or "-",
            )


async def stream_start_conversation(
    tenant_id: str, message: str, user_id: Optional[str] = None
) -> AsyncIterator[TurnEvent]:
    """Start a conversation and stream its first turn. ``accepted`` is
    published by the service as soon as the header exists; a blank message
    or a failed creation arrives as ``error`` — the stream is already open
    by then, so there is no pre-stream check on this entry point."""
    queue = _TurnQueue()
    async for event in _stream(
        tenant_id,
        queue,
        lambda publish: start_conversation(tenant_id, message, user_id, events=publish),
    ):
        yield event


async def stream_send_message(
    tenant_id: str, conversation_id: Union[str, UUID], message: str
) -> AsyncIterator[TurnEvent]:
    """One turn on an existing conversation, streamed. A malformed id
    raises before any event (the caller's pre-stream check maps it); from
    ``accepted`` on, every failure is an ``error`` event."""
    cid = _coerce_conversation_id(conversation_id)
    queue = _TurnQueue()
    queue.publish(_ACCEPTED, {"conversation_id": str(cid)})
    async for event in _stream(
        tenant_id, queue, lambda publish: send_message(tenant_id, cid, message, events=publish)
    ):
        yield event


async def ensure_conversation(
    tenant_id: str, conversation_id: Union[str, UUID]
) -> None:
    """The pre-stream existence check: the service's no-oracle lookup, so
    unknown, malformed, and cross-tenant ids raise the byte-identical
    ``ConversationNotFoundError``; a store that cannot answer raises the
    single ``ConversationUnavailableError``. Raises before anything is
    published, so a route can map either to a real HTTP status."""
    cid = _coerce_conversation_id(conversation_id)
    try:
        header = await records._get_conversation(tenant_id, cid)
    except Exception as error:
        logger.exception(
            "conversation check failed (tenant=%s conversation=%s)", tenant_id, cid
        )
        raise ConversationUnavailableError(_UNAVAILABLE_DETAIL) from error
    if header is None:
        raise ConversationNotFoundError(_NOT_FOUND_DETAIL)
