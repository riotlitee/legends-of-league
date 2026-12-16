from pathlib import Path

import pytest
from pydantic import ValidationError

from lol_ingest.registry import (
    EditionSpec,
    LeaguepediaPage,
    Registry,
    load_registry,
    set_status,
)


def spec(**overrides: object) -> dict[str, object]:
    return {
        "tournament": "worlds",
        "year": 2024,
        "name": "2024 World Championship",
        "status": "completed",
        "stages": [{"id": "swiss", "name": "Swiss"}, {"id": "knockout", "name": "Knockout"}],
        "leaguepedia": {
            "basePage": "2024 Season World Championship",
            "pages": [{"page": "Main Event", "tabs": {"Round *": "swiss", "*": "knockout"}}],
        },
        **overrides,
    }


def test_first_matching_tab_glob_wins() -> None:
    page = LeaguepediaPage(page="Main Event", tabs={"Round *": "swiss", "*": "knockout"})

    assert page.stage_for_tab("Round 3") == "swiss"
    assert page.stage_for_tab("Finals") == "knockout"


def test_page_needs_exactly_one_mapping() -> None:
    with pytest.raises(ValidationError, match="exactly one"):
        LeaguepediaPage(page="Main Event")
    with pytest.raises(ValidationError, match="exactly one"):
        LeaguepediaPage(page="Main Event", stage="swiss", tabs={"*": "swiss"})


def test_pages_must_map_to_declared_stages() -> None:
    bad = spec(stages=[{"id": "swiss", "name": "Swiss"}])

    with pytest.raises(ValidationError, match="unknown stages"):
        EditionSpec.model_validate(bad)


def test_select_filters_by_tournament_and_year() -> None:
    registry = Registry.model_validate(
        {"editions": [spec(), spec(year=2023, name="2023 World Championship")]}
    )

    assert [e.slug for e in registry.select("worlds", "all")] == ["worlds-2024", "worlds-2023"]
    assert [e.slug for e in registry.select("all", "2023")] == ["worlds-2023"]
    assert registry.select("msi", "all") == []


def test_duplicate_editions_are_rejected() -> None:
    with pytest.raises(ValidationError, match="duplicate"):
        Registry.model_validate({"editions": [spec(), spec()]})


def test_numbered_tab_globs_pick_out_single_matches() -> None:
    page = LeaguepediaPage(
        page="Play-In", tabs={"Knockout Stage#3": "round-3", "Knockout Stage": "round-2"}
    )

    assert page.stage_for_tab("Knockout Stage", 3) == "round-3"
    assert page.stage_for_tab("Knockout Stage", 1) == "round-2"


def test_set_status_changes_only_that_line(data_dir: Path) -> None:
    registry = data_dir / "editions.yaml"
    before = registry.read_text(encoding="utf-8").splitlines()

    set_status(data_dir, "worlds", 2023, "live")

    after = registry.read_text(encoding="utf-8").splitlines()
    assert [(a, b) for a, b in zip(before, after, strict=True) if a != b] == [
        ("    status: completed", "    status: live")
    ]
    assert load_registry(data_dir).select("worlds", "2023")[0].status == "live"
    with pytest.raises(ValueError, match="worlds-1999"):
        set_status(data_dir, "worlds", 1999, "live")


def test_set_status_keeps_line_endings_and_comments(data_dir: Path) -> None:
    registry = data_dir / "editions.yaml"
    original = registry.read_bytes()
    worlds = b"  - tournament: worlds\n    year: 2023\n"
    start = original.index(worlds)
    status = original.index(b"    status: completed\n", start)
    edited = original[:status] + b"    status: completed  # final\n" + original[status + 22 :]
    registry.write_bytes(edited.replace(b"\n", b"\r\n"))

    set_status(data_dir, "worlds", 2023, "live")

    expected = edited.replace(b"status: completed  # final", b"status: live  # final")
    assert registry.read_bytes() == expected.replace(b"\n", b"\r\n")
    assert load_registry(data_dir).select("worlds", "2023")[0].status == "live"


def test_a_failed_status_check_leaves_the_registry_untouched(
    data_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    registry = data_dir / "editions.yaml"
    original = registry.read_bytes()
    monkeypatch.setattr(
        "lol_ingest.registry.write_text_atomic",
        lambda *_: pytest.fail("the registry must not be written"),
    )

    with pytest.raises(ValueError, match="would break it"):
        set_status(data_dir, "worlds", 2023, "finished")  # not a status

    assert registry.read_bytes() == original


def test_an_edition_without_a_status_line_never_edits_the_next_one(data_dir: Path) -> None:
    registry = data_dir / "editions.yaml"
    text = registry.read_text(encoding="utf-8")
    # Worlds 2024's status, with its value on the next line (valid YAML, but no status line),
    # followed by an edition whose first key isn't `tournament`.
    text = text.replace("    status: completed\n", "    status:\n      completed\n", 1)
    text = text.replace(
        "  - tournament: msi\n    year: 2024\n", "  - year: 2024\n    tournament: msi\n", 1
    )
    registry.write_text(text, encoding="utf-8")
    original = registry.read_bytes()
    assert load_registry(data_dir).select("msi", "2024")[0].status == "completed"

    with pytest.raises(ValueError, match="0 status lines"):
        set_status(data_dir, "worlds", 2024, "live")

    assert registry.read_bytes() == original
