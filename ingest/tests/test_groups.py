"""Group draws: from the wiki's group tables to `group` records, and how they merge."""

import copy
import json
from datetime import UTC, datetime
from pathlib import Path

from lol_ingest.edition_data import load_edition
from lol_ingest.identity import EntityStore
from lol_ingest.models import GroupMember
from lol_ingest.pipeline import RunOptions, run
from lol_ingest.providers.leaguepedia.fetch import Snapshot
from lol_ingest.providers.leaguepedia.normalize import normalize
from lol_ingest.registry import EditionSpec
from lol_ingest.report import EditionReport

MAIN = "2024 Season World Championship/Main Event"
PLAY_IN = "2024 Season World Championship/Play-In"
VKE = "Vikings Esports (2023 Vietnamese Team)"
EDITION = Path("tournaments") / "worlds" / "2024"


def run_op(data_dir: Path, snapshot: Snapshot, operation: str) -> EditionReport:
    options = RunOptions(operation, "worlds", "2024", data_dir)  # type: ignore[arg-type]
    [report] = run(options, lambda spec, cache: snapshot, datetime(2026, 10, 21, tzinfo=UTC))
    return report


def row(page: str, team: str, name: str, display: str = "") -> dict[str, str]:
    return {
        "OverviewPage": page,
        "Team": team,
        "GroupName": name,
        "GroupDisplay": display,
        "GroupN": "1",
    }


def with_groups(snapshot: Snapshot, rows: list[dict[str, str]]) -> Snapshot:
    tables = copy.deepcopy(snapshot.tables)
    tables["groups"] = rows
    return Snapshot(tables)


def test_each_group_lands_in_the_stage_its_teams_played_in(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    # The Main Event page holds two stages; BLG and MDK met in the Swiss stage.
    rows = [
        row(MAIN, "Bilibili Gaming", "A", "Group A"),
        row(MAIN, "MAD Lions KOI", "A", "Group A"),
        row(PLAY_IN, "MAD Lions KOI", "Group B"),
        row(PLAY_IN, VKE, "group b"),
    ]

    result = normalize(with_groups(snapshot, rows), spec, store)

    assert result.data.groups == [
        GroupMember(stage="play-in", group="B", team="team:mad-lions-koi"),
        GroupMember(stage="play-in", group="B", team="team:vikings-esports"),
        GroupMember(stage="swiss", group="A", team="team:bilibili-gaming"),
        GroupMember(stage="swiss", group="A", team="team:mad-lions-koi"),
    ]
    assert result.refs["group:swiss/team:bilibili-gaming"] == f"{MAIN}/A/Bilibili Gaming"


def test_undrawn_unplayed_and_unnamed_groups_are_reported(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    rows = [
        row(MAIN, "TBD", "C"),
        row(MAIN, "T1", "D"),  # T1 played nobody else in group D
        row(MAIN, "T1", "", "Overall standings"),
    ]

    result = normalize(with_groups(snapshot, rows), spec, store)

    assert result.data.groups == []
    assert {(g.record, g.reason) for g in result.gaps} >= {
        (f"group:{MAIN}/C", "teams not decided yet"),
        (f"group:{MAIN}/D", "no series between its teams yet"),
    }
    assert [i.code for i in result.issues if i.code.startswith("group")] == ["group-name"]


def test_groups_are_added_to_a_verified_edition_without_force(
    data_dir: Path, snapshot: Snapshot
) -> None:
    """Draws are new records, so re-importing a completed edition adds them without --force,
    while anything else the provider changed stays blocked for review."""
    run_op(data_dir, snapshot, "import")
    rows = [row(MAIN, "Bilibili Gaming", "A"), row(MAIN, "MAD Lions KOI", "A")]
    changed = with_groups(snapshot, rows)
    changed.tables["matches"][0]["Patch"] = "99.1"

    report = run_op(data_dir, changed, "refresh")

    assert report.merge is not None
    assert {(c.key.split(":")[0], c.kind) for c in report.merge.applied} == {("group", "added")}
    assert [(c.key.split(":")[0], c.kind) for c in report.merge.blocked] == [("series", "modified")]
    saved = load_edition(data_dir / EDITION)
    assert saved is not None and [m.group for m in saved[0].groups] == ["A", "A"]
    on_disk = json.loads((data_dir / EDITION / "groups.json").read_text("utf-8"))
    assert on_disk[0] == {"stage": "swiss", "group": "A", "team": "team:bilibili-gaming"}
    statuses = {r.status for r in saved[1].records if r.key.startswith("group:")}
    assert statuses == {"verified"}


def test_editions_without_groups_have_no_groups_file(data_dir: Path, snapshot: Snapshot) -> None:
    run_op(data_dir, snapshot, "import")

    assert not (data_dir / EDITION / "groups.json").exists()
