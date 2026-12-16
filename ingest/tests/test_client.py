import urllib.parse
from pathlib import Path
from typing import Any

import pytest

from lol_ingest.providers.leaguepedia import client as client_module
from lol_ingest.providers.leaguepedia.client import (
    PAGE_SIZE,
    CargoClient,
    LeaguepediaError,
    _RetryableError,
    parse_field,
    retry_after_seconds,
)


class FakeWiki:
    """Answers MediaWiki login and cargoquery requests from an in-memory table."""

    def __init__(self, rows: list[dict[str, str]], *, rate_limited: int = 0) -> None:
        self.rows = rows
        self.rate_limited = rate_limited
        self.calls: list[dict[str, str]] = []
        self.login_result = "Success"
        self.logged_in = False
        # Queued failures for the next cargoquery requests: an API error code, or an exception.
        self.failures: list[str | Exception] = []
        self.ignore_offset = False

    def __call__(self, url: str, body: bytes | None) -> dict[str, Any]:
        query = body.decode() if body else url.split("?", 1)[1]
        params = dict(urllib.parse.parse_qsl(query))
        self.calls.append(params)
        if params.get("meta") == "tokens":
            return {"query": {"tokens": {"logintoken": "token+\\"}}}
        if params["action"] == "login":
            self.logged_in = self.login_result == "Success"
            return {"login": {"result": self.login_result, "reason": "bad password"}}
        if params.get("assert") == "user" and not self.logged_in:
            return {"error": {"code": "assertuserfailed"}}
        if self.rate_limited:
            self.rate_limited -= 1
            return {"error": {"code": "ratelimited"}}
        if self.failures:
            failure = self.failures.pop(0)
            if isinstance(failure, Exception):
                raise failure
            return {"error": {"code": failure}}
        offset, limit = int(params["offset"]), int(params["limit"])
        if self.ignore_offset:
            offset = 0
        return {"cargoquery": [{"title": row} for row in self.rows[offset : offset + limit]]}


def client(wiki: FakeWiki, sleeps: list[float], **kwargs: Any) -> CargoClient:
    return CargoClient("bot@app", "secret", transport=wiki, sleep=sleeps.append, **kwargs)


def test_fields_are_aliased_without_underscores() -> None:
    assert parse_field("DateTime_UTC") == ("DateTime_UTC", "DateTimeUTC")
    assert parse_field("N_GameInMatch=GameN") == ("N_GameInMatch", "GameN")


def test_logs_in_once_then_follows_pagination() -> None:
    wiki = FakeWiki([{"GameId": str(n)} for n in range(PAGE_SIZE + 3)])

    rows = client(wiki, []).query("ScoreboardGames", ["GameId", "Missing"], order_by="GameId")

    assert len(rows) == PAGE_SIZE + 3
    assert rows[0] == {"GameId": "0", "Missing": ""}
    actions = [call["action"] for call in wiki.calls]
    assert actions == ["query", "login", "cargoquery", "cargoquery"]
    assert [call.get("offset") for call in wiki.calls[2:]] == ["0", str(PAGE_SIZE)]


def test_retries_rate_limits_with_backoff() -> None:
    wiki = FakeWiki([{"GameId": "1"}], rate_limited=2)
    sleeps: list[float] = []

    rows = client(wiki, sleeps, min_interval=0).query("ScoreboardGames", ["GameId"])

    assert rows == [{"GameId": "1"}]
    assert sleeps == [2, 4]


def test_gives_up_after_max_retries() -> None:
    wiki = FakeWiki([], rate_limited=10)

    with pytest.raises(LeaguepediaError, match="rate limit"):
        client(wiki, [], min_interval=0, max_retries=2).query("ScoreboardGames", ["GameId"])


def test_cache_answers_repeat_queries(tmp_path: Path) -> None:
    wiki = FakeWiki([{"GameId": "1"}])
    first = client(wiki, [], cache_dir=tmp_path).query("ScoreboardGames", ["GameId"])
    calls = len(wiki.calls)

    second = client(wiki, [], cache_dir=tmp_path).query("ScoreboardGames", ["GameId"])

    assert first == second and len(wiki.calls) == calls


def test_requires_credentials() -> None:
    with pytest.raises(LeaguepediaError, match="LEAGUEPEDIA_BOT_USER"):
        CargoClient("", "", transport=FakeWiki([]))


def test_reports_login_failure() -> None:
    wiki = FakeWiki([])
    wiki.login_result = "Failed"

    with pytest.raises(LeaguepediaError, match="bad password"):
        client(wiki, []).query("Teams", ["Name"])


def test_queries_assert_the_login_and_log_in_again_when_it_expires() -> None:
    wiki = FakeWiki([{"GameId": "1"}])
    cargo = client(wiki, [])
    cargo.query("ScoreboardGames", ["GameId"])
    wiki.logged_in = False  # the session expires between queries

    rows = cargo.query("ScoreboardGames", ["GameId"], where="x")

    assert rows == [{"GameId": "1"}]
    assert all(c.get("assert") == "user" for c in wiki.calls if c["action"] == "cargoquery")
    assert [c["action"] for c in wiki.calls].count("login") == 2


def test_a_session_that_never_holds_is_an_error() -> None:
    wiki = FakeWiki([{"GameId": "1"}])
    wiki.failures = ["assertuserfailed", "assertuserfailed"]

    with pytest.raises(LeaguepediaError, match="session expired"):
        client(wiki, []).query("ScoreboardGames", ["GameId"])


def test_retries_transient_failures() -> None:
    wiki = FakeWiki([{"GameId": "1"}])
    wiki.failures = ["internal_api_error_DBQueryError", _RetryableError("network error")]
    sleeps: list[float] = []

    rows = client(wiki, sleeps, min_interval=0).query("ScoreboardGames", ["GameId"])

    assert rows == [{"GameId": "1"}]
    assert sleeps == [2, 4]


def test_other_api_errors_are_not_retried() -> None:
    wiki = FakeWiki([])
    wiki.failures = ["badparams"]

    with pytest.raises(LeaguepediaError, match="badparams"):
        client(wiki, []).query("ScoreboardGames", ["GameId"])


def test_waits_as_long_as_retry_after_asks_up_to_a_cap() -> None:
    wiki = FakeWiki([{"GameId": "1"}])
    wiki.failures = [
        _RetryableError("HTTP 429", retry_after=30),
        _RetryableError("HTTP 503", retry_after=1),
        _RetryableError("HTTP 429", retry_after=86_400),
    ]
    sleeps: list[float] = []

    client(wiki, sleeps, min_interval=0).query("ScoreboardGames", ["GameId"])

    assert sleeps == [30, 4, client_module.MAX_RETRY_AFTER]


def test_retry_after_headers() -> None:
    assert retry_after_seconds("120") == 120
    assert retry_after_seconds("Wed, 21 Oct 2015 07:28:30 GMT", now=1445412480) == 30
    assert retry_after_seconds("Wed, 21 Oct 2015 07:28:00 GMT", now=1445412480) == 0
    assert retry_after_seconds("soon") is None
    assert retry_after_seconds(None) is None


def test_paging_needs_an_order() -> None:
    wiki = FakeWiki([{"GameId": str(n)} for n in range(PAGE_SIZE + 1)])

    with pytest.raises(LeaguepediaError, match="order_by"):
        client(wiki, []).query("ScoreboardGames", ["GameId"])


def test_a_server_that_repeats_pages_is_an_error() -> None:
    wiki = FakeWiki([{"GameId": str(n)} for n in range(PAGE_SIZE + 1)])
    wiki.ignore_offset = True

    with pytest.raises(LeaguepediaError, match="repeats"):
        client(wiki, []).query("ScoreboardGames", ["GameId"], order_by="GameId")


def test_a_query_that_never_ends_is_an_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(client_module, "MAX_ROWS", 3 * PAGE_SIZE)
    wiki = FakeWiki([{"GameId": str(n)} for n in range(10 * PAGE_SIZE)])

    with pytest.raises(LeaguepediaError, match="more than 1500 rows"):
        client(wiki, []).query("ScoreboardGames", ["GameId"], order_by="GameId")


def test_transport_maps_http_failures(monkeypatch: pytest.MonkeyPatch) -> None:
    import email.message
    import io
    import urllib.error
    import urllib.request

    outcomes: list[Exception | bytes] = []

    class Opener:
        def __init__(self) -> None:
            self.addheaders: list[tuple[str, str]] = []

        def open(self, url: str, data: bytes | None = None, timeout: float = 0) -> io.BytesIO:
            outcome = outcomes.pop(0)
            if isinstance(outcome, Exception):
                raise outcome
            return io.BytesIO(outcome)

    monkeypatch.setattr(urllib.request, "build_opener", lambda *_: Opener())
    send = client_module.urllib_transport()
    headers = email.message.Message()
    headers["Retry-After"] = "42"

    outcomes.append(urllib.error.HTTPError("u", 429, "Too Many", headers, None))
    with pytest.raises(_RetryableError) as limited:
        send("u", None)
    assert limited.value.retry_after == 42

    outcomes.append(b"<html>Bad gateway</html>")
    with pytest.raises(_RetryableError, match="unreadable"):
        send("u", None)

    outcomes.append(urllib.error.HTTPError("u", 403, "Forbidden", email.message.Message(), None))
    with pytest.raises(LeaguepediaError) as forbidden:
        send("u", None)
    assert not isinstance(forbidden.value, _RetryableError)

    outcomes.append(b'{"ok": true}')
    assert send("u", None) == {"ok": True}
