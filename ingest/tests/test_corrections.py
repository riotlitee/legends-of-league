"""Reviewed corrections in data/overrides, applied on every import of the real Worlds 2024
fixture (a completed edition, so its records are verified)."""

import copy
import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from lol_ingest.corrections import CorrectionsError, load_corrections
from lol_ingest.pipeline import RunOptions, UsageError, run
from lol_ingest.providers.leaguepedia.fetch import Snapshot
from lol_ingest.registry import EditionSpec
from lol_ingest.report import EditionReport, render_json, render_markdown

FINAL = "ser:worlds-2024-knockout-finals-01"
FINAL_MATCH = "2024 Season World Championship/Main Event_Finals_1"
ROSTER = "roster:team:bilibili-gaming/player:bin-chen-ze-bin/top"
GROUP = "group:play-in/team:vikings-esports"

HEADER = """\
  - id: {id}
    author: someone
    date: "2026-12-17"
    reason: Leaguepedia has it wrong.
    sources: [https://example.org/vod]
"""


def correction(fix_id: str, body: str) -> str:
    return HEADER.format(id=fix_id) + body


PATCH_FIX = correction(
    "final-patch",
    f"""\
    set:
      record: series:{FINAL}
      fields:
        patch: {{from: "14.18", to: "14.19"}}
""",
)


def write_overrides(data_dir: Path, *corrections: str, name: str = "worlds-2024") -> None:
    directory = data_dir / "overrides"
    directory.mkdir(exist_ok=True)
    (directory / f"{name}.yaml").write_text("corrections:\n" + "".join(corrections), "utf-8")


def run_once(
    data_dir: Path, snapshot: Snapshot, when: int, operation: str = "refresh", **options: object
) -> EditionReport:
    def fetch(spec: EditionSpec, use_cache: bool) -> Snapshot:
        return snapshot

    run_options = RunOptions(operation, "worlds", "2024", data_dir, **options)  # type: ignore[arg-type]
    [report] = run(run_options, fetch, datetime(2026, 11, when, tzinfo=UTC))
    return report


def edition_file(data_dir: Path, name: str) -> object:
    return json.loads((data_dir / "tournaments" / "worlds" / "2024" / name).read_text("utf-8"))


def final_series(data_dir: Path) -> dict[str, object]:
    series = edition_file(data_dir, "series.json")
    assert isinstance(series, list)
    found: dict[str, object] = next(s for s in series if s["id"] == FINAL)
    return found


def provenance(data_dir: Path, key: str) -> dict[str, object] | None:
    document = edition_file(data_dir, "provenance.json")
    assert isinstance(document, dict)
    return next((r for r in document["records"] if r["key"] == key), None)


def imported(data_dir: Path, snapshot: Snapshot) -> None:
    """Worlds 2024 imported before any correction: verified, as a completed edition is."""
    assert run_once(data_dir, snapshot, 1, "import").errors == []
    assert provenance(data_dir, f"series:{FINAL}") is not None


def test_a_correction_changes_verified_data_without_force(
    data_dir: Path, snapshot: Snapshot
) -> None:
    imported(data_dir, snapshot)
    write_overrides(data_dir, PATCH_FIX)

    report = run_once(data_dir, snapshot, 2)

    assert report.errors == [] and report.merge is not None and report.merge.blocked == []
    assert final_series(data_dir)["patch"] == "14.19"
    prov = provenance(data_dir, f"series:{FINAL}")
    assert prov is not None
    assert prov["corrections"] == ["final-patch"] and prov["status"] == "verified"
    assert prov["providerHash"] != prov["hash"]
    assert [c.key for c in report.corrected] == [f"series:{FINAL}"]
    assert report.corrections == {"final-patch": "applied"}
    assert "data/overrides/worlds-2024.yaml" in render_markdown([report])
    summary = render_json([report])
    assert summary["corrected"] == 1 and summary["autoMergeSafe"] is False

    # Applied again on every import, with nothing left to change.
    again = run_once(data_dir, snapshot, 3)
    assert again.errors == [] and not again.files_changed and again.corrected == []


def test_a_withdrawn_correction_restores_the_providers_value(
    data_dir: Path, snapshot: Snapshot
) -> None:
    imported(data_dir, snapshot)
    write_overrides(data_dir, PATCH_FIX)
    run_once(data_dir, snapshot, 2)

    (data_dir / "overrides" / "worlds-2024.yaml").unlink()
    report = run_once(data_dir, snapshot, 3)

    assert report.errors == [] and report.merge is not None and report.merge.blocked == []
    assert final_series(data_dir)["patch"] == "14.18"
    prov = provenance(data_dir, f"series:{FINAL}")
    assert prov is not None and "corrections" not in prov and "providerHash" not in prov


def test_the_provider_changing_a_corrected_value_stops_the_import(
    data_dir: Path, snapshot: Snapshot
) -> None:
    imported(data_dir, snapshot)
    write_overrides(data_dir, PATCH_FIX)
    run_once(data_dir, snapshot, 2)

    changed = copy.deepcopy(snapshot.tables)
    next(r for r in changed["matches"] if r["MatchId"] == FINAL_MATCH)["Patch"] = "14.20"
    report = run_once(data_dir, Snapshot(changed), 3)

    assert [issue.code for issue in report.errors] == ["correction-stale"]
    assert final_series(data_dir)["patch"] == "14.19"


def test_the_provider_fixing_the_value_itself_makes_the_correction_redundant(
    data_dir: Path, snapshot: Snapshot
) -> None:
    imported(data_dir, snapshot)
    write_overrides(data_dir, PATCH_FIX)
    run_once(data_dir, snapshot, 2)

    fixed = copy.deepcopy(snapshot.tables)
    next(r for r in fixed["matches"] if r["MatchId"] == FINAL_MATCH)["Patch"] = "14.19"
    report = run_once(data_dir, Snapshot(fixed), 3)

    assert report.errors == []
    assert [w.code for w in report.warnings] == ["correction-redundant"]
    assert final_series(data_dir)["patch"] == "14.19"
    # The record no longer depends on the correction, so it can be deleted.
    prov = provenance(data_dir, f"series:{FINAL}")
    assert prov is not None and "corrections" not in prov


def test_other_provider_changes_to_a_corrected_record_still_need_review(
    data_dir: Path, snapshot: Snapshot
) -> None:
    imported(data_dir, snapshot)
    write_overrides(data_dir, PATCH_FIX)
    run_once(data_dir, snapshot, 2)

    changed = copy.deepcopy(snapshot.tables)
    next(r for r in changed["matches"] if r["MatchId"] == FINAL_MATCH)["IsTiebreaker"] = "1"
    report = run_once(data_dir, Snapshot(changed), 3)

    assert report.merge is not None
    assert [(c.key, c.reason) for c in report.merge.blocked] == [
        (f"series:{FINAL}", "record is verified")
    ]
    assert final_series(data_dir).get("tiebreaker") is False


def test_corrections_add_and_remove_records(data_dir: Path, snapshot: Snapshot) -> None:
    imported(data_dir, snapshot)
    add = correction(
        "vikings-group",
        """\
    add:
      group: {stage: play-in, group: A, team: "team:vikings-esports"}
""",
    )
    remove = correction("bin-not-registered", f"    remove: {ROSTER}\n")
    write_overrides(data_dir, add, remove)

    report = run_once(data_dir, snapshot, 2)

    assert report.errors == []
    assert {(c.key, c.kind) for c in report.corrected} == {(GROUP, "added"), (ROSTER, "removed")}
    groups = edition_file(data_dir, "groups.json")
    assert groups == [{"stage": "play-in", "group": "A", "team": "team:vikings-esports"}]
    prov = provenance(data_dir, GROUP)
    assert prov is not None and "provider" not in prov and prov["corrections"] == ["vikings-group"]
    assert provenance(data_dir, ROSTER) is None

    # Withdrawing both puts the provider's records back as they were.
    write_overrides(data_dir)
    report = run_once(data_dir, snapshot, 3)
    assert report.errors == [] and report.merge is not None and report.merge.blocked == []
    assert not (data_dir / "tournaments" / "worlds" / "2024" / "groups.json").exists()
    assert provenance(data_dir, ROSTER) is not None


def test_a_correction_that_no_longer_fits_is_an_error(data_dir: Path, snapshot: Snapshot) -> None:
    write_overrides(
        data_dir,
        correction(
            "no-such-series",
            "    set: {record: 'series:ser:nope', fields: {patch: {from: null, to: '1'}}}\n",
        ),
        correction(
            "no-such-field",
            f"    set: {{record: 'series:{FINAL}', fields: {{color: {{from: null, to: red}}}}}}\n",
        ),
        correction(
            "conflict", "    add: {placement: {team: 'team:t1', placeFrom: 2, placeTo: 2}}\n"
        ),
    )

    report = run_once(data_dir, snapshot, 1, "import")

    assert sorted(issue.code for issue in report.errors) == [
        "correction-conflict",
        "correction-invalid",
        "correction-target",
    ]
    assert not (data_dir / "tournaments" / "worlds" / "2024").exists()


def test_validate_reports_corrections_not_imported_yet(data_dir: Path, snapshot: Snapshot) -> None:
    imported(data_dir, snapshot)
    write_overrides(data_dir, PATCH_FIX)

    pending = run_once(data_dir, snapshot, 2, "validate")
    assert [w.code for w in pending.warnings] == ["correction-pending"]

    run_once(data_dir, snapshot, 3)
    done = run_once(data_dir, snapshot, 4, "validate")
    assert done.issues == [] and done.corrections == {"final-patch": "no-effect"}


@pytest.mark.parametrize(
    ("name", "text", "message"),
    [
        ("worlds-1999", "corrections: []\n", "no edition 'worlds-1999'"),
        ("worlds-2024", "corrections:\n  - id: x\n", "author"),
        ("worlds-2024", "corrections:\n" + HEADER.format(id="x"), "exactly one of set, add"),
        (
            "worlds-2024",
            "corrections:\n" + correction("x", "    remove: a\n").replace("https://", "ftp://"),
            r"http\(s\) URLs",
        ),
        ("worlds-2024", "corrections: [\n", "while parsing"),
    ],
)
def test_unreadable_overrides_stop_every_run(
    data_dir: Path, snapshot: Snapshot, name: str, text: str, message: str
) -> None:
    (data_dir / "overrides").mkdir()
    (data_dir / "overrides" / f"{name}.yaml").write_text(text, "utf-8")

    with pytest.raises(UsageError, match=message):
        run_once(data_dir, snapshot, 1, "validate")


def test_correction_ids_are_unique_across_files(data_dir: Path) -> None:
    write_overrides(data_dir, correction("same", "    remove: a\n"))
    write_overrides(data_dir, correction("same", "    remove: b\n"), name="msi-2024")

    with pytest.raises(CorrectionsError, match="also used in"):
        load_corrections(data_dir, {"worlds-2024", "msi-2024"})
