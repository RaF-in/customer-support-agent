"""Orchestrator event helpers (test-frontend A5/A6).

The graph knows nothing of transport (Module Boundaries): nodes publish
progress and reply pieces as LangGraph *custom events* through the stream
writer, and only a caller iterating ``astream`` with the ``custom`` stream
mode ever sees them — the conversation service's event sink. Under
``ainvoke`` the payloads go to a stream nobody reads, and with no graph run
active the writer lookup raises ``RuntimeError``; both are silent no-ops, so
the same node code serves the streaming and the non-streaming endpoints.

Custom payload convention: ``{"name": <event>, "data": {<fields>}}`` — the
wire contract's ``event:`` / ``data:`` pair, passed through to the sink
unchanged. The names are fixed (ARCH TurnEvent table): ``route``, ``plan``,
``workflow_started``, ``workflow_finished``, ``approval_pending``,
``reply_delta``. ``accepted``, ``done`` and ``error`` are the service's and
are never written from the graph.

Events are explicit, never auto-emitted: the planner's JSON and the
executor's reasoning must not reach a customer's stream, so only
customer-facing reply call sites publish tokens (A5).

This is a leaf module — LangGraph / LangChain only, nothing from ``app``.
"""

from collections.abc import AsyncIterator, Sequence
from typing import Any

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import BaseMessage
from langgraph.config import get_stream_writer

# The one event this module's reply helper writes; progress events are named
# by their callers (``emit_progress``) and fixed by the ARCH table.
REPLY_DELTA = "reply_delta"


def _publish(event: str, data: dict[str, Any]) -> None:
    """Write one custom event; silent when no stream can receive it.

    Outside a graph run the writer lookup raises ``RuntimeError`` (no
    runnable context). Under ``ainvoke`` the writer exists but nothing reads
    the stream it feeds.
    """
    try:
        get_stream_writer()({"name": event, "data": data})
    except RuntimeError:
        pass


def emit_progress(event: str, payload: dict[str, Any]) -> None:
    """Publish one progress event (a no-op unless a stream is reading)."""
    _publish(event, payload)


def _text_pieces(content: Any) -> list[str]:
    """The text a chat chunk carries: a string is one piece; a list of
    content blocks contributes its text blocks only (a string element is
    text; anything else — reasoning, tool calls, a usage-only chunk — is
    not customer-facing)."""
    if isinstance(content, str):
        return [content]
    if isinstance(content, list):
        pieces: list[str] = []
        for block in content:
            if isinstance(block, str):
                pieces.append(block)
            elif (
                isinstance(block, dict)
                and block.get("type") == "text"
                and isinstance(block.get("text"), str)
            ):
                pieces.append(block["text"])
        return pieces
    return []


async def stream_reply(
    model: BaseChatModel, messages: Sequence[BaseMessage]
) -> AsyncIterator[str]:
    """Yield the reply's text pieces as the model produces them, publishing
    each as a ``reply_delta`` event.

    Raises whatever the model raises, at the point it raises it — a caller's
    fallback must wrap the whole loop, not the first call. A model without
    streaming support still works: ``BaseChatModel.astream`` falls back to
    the non-streaming call and yields one chunk. Empty pieces are skipped,
    never published. Nothing here logs content.
    """
    async for chunk in model.astream(messages):
        for piece in _text_pieces(chunk.content):
            if piece:
                _publish(REPLY_DELTA, {"text": piece})
                yield piece
