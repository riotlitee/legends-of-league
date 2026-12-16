"""The edition registry: which editions exist and where each provider keeps their data."""

import re
from fnmatch import fnmatchcase
from pathlib import Path
from typing import Literal, Self

import yaml
from pydantic import Field, model_validator

from lol_ingest.jsonio import write_text_atomic
from lol_ingest.models.common import CanonicalModel, StageId
from lol_ingest.models.edition import EditionStatus, Stage

TournamentSlug = Literal["worlds", "msi", "first-stand"]


class LeaguepediaPage(CanonicalModel):
    """One Leaguepedia tournament page and how its schedule tabs map onto our stages."""

    page: str
    stage: StageId | None = Field(default=None, description="Stage for every tab on the page.")
    tabs: dict[str, StageId] = Field(
        default={},
        description=(
            "Tab-name glob -> stage. The first matching glob wins. A glob containing '#' is "
            "matched against 'Tab#N' (N = match number in the tab), for tabs mixing two stages."
        ),
    )

    @model_validator(mode="after")
    def _one_mapping(self) -> Self:
        if (self.stage is None) == (not self.tabs):
            raise ValueError(f"{self.page}: set exactly one of 'stage' or 'tabs'")
        return self

    def stage_for_tab(self, tab: str, number: int | None = None) -> StageId | None:
        if self.stage is not None:
            return self.stage
        numbered = f"{tab}#{number}"
        return next(
            (
                stage
                for glob, stage in self.tabs.items()
                if fnmatchcase(numbered if "#" in glob else tab, glob)
            ),
            None,
        )


class LeaguepediaSource(CanonicalModel):
    base_page: str = Field(description="Page holding the edition-wide results table.")
    pages: list[LeaguepediaPage] = Field(min_length=1)


class EditionSpec(CanonicalModel):
    tournament: TournamentSlug
    year: int
    name: str
    status: EditionStatus
    stages: list[Stage] = Field(min_length=1)
    leaguepedia: LeaguepediaSource

    @model_validator(mode="after")
    def _known_stages(self) -> Self:
        known = {stage.id for stage in self.stages}
        for page in self.leaguepedia.pages:
            used = {page.stage} if page.stage else set(page.tabs.values())
            if unknown := used - known:
                raise ValueError(f"{self.slug}: {page.page} maps to unknown stages {unknown}")
        return self

    @property
    def slug(self) -> str:
        return f"{self.tournament}-{self.year}"


class Registry(CanonicalModel):
    editions: list[EditionSpec]

    @model_validator(mode="after")
    def _unique(self) -> Self:
        slugs = [edition.slug for edition in self.editions]
        if duplicates := {slug for slug in slugs if slugs.count(slug) > 1}:
            raise ValueError(f"duplicate editions: {sorted(duplicates)}")
        return self

    def select(self, tournament: str, year: str, status: str = "all") -> list[EditionSpec]:
        """`status` is a registry status, "all", or "active" (live or upcoming: what the live
        sync follows)."""
        statuses = {"all": None, "active": {"live", "upcoming"}}.get(status, {status})
        return [
            edition
            for edition in self.editions
            if tournament in ("all", edition.tournament)
            and year in ("all", str(edition.year))
            and (statuses is None or edition.status in statuses)
        ]


def load_registry(data_dir: Path) -> Registry:
    return _parse_registry((data_dir / "editions.yaml").read_text(encoding="utf-8"))


def _parse_registry(text: str) -> Registry:
    return Registry.model_validate(yaml.safe_load(text))


def _indent(line: str) -> int:
    return len(line) - len(line.lstrip(" "))


def set_status(data_dir: Path, tournament: str, year: int, status: str) -> None:
    """Changes one edition's status in place. The registry is curated by hand, so this edits
    only that line and keeps every other byte (comments, formatting, line endings) as it is.
    The new text is checked before the file is touched, and written atomically, so a failed
    check or an interrupted write leaves the file unchanged."""
    path = data_dir / "editions.yaml"
    # Bytes, not read_text(): universal newlines would turn CRLF into LF.
    text = path.read_bytes().decode("utf-8")
    before = _parse_registry(text)
    # Split on "\n" only (a "\r" stays on its line), so that joining restores every byte.
    lines = text.split("\n")
    start = next(
        (
            i
            for i, line in enumerate(lines)
            if line.strip() == f"- tournament: {tournament}"
            and i + 1 < len(lines)
            and lines[i + 1].strip() == f"year: {year}"
        ),
        None,
    )
    if start is None:
        raise ValueError(f"{tournament}-{year} is not in {path}")
    # The edition's keys sit two columns right of its "- "; its block ends at the next line
    # indented no further than the dash (the next edition, or the end of the list).
    dash = _indent(lines[start])
    status_line = re.compile(rf"^( {{{dash + 2}}}status: *)[^\s#]+(\s*(?:#.*)?)$")
    end = next(
        (
            i
            for i in range(start + 1, len(lines))
            if lines[i].strip()
            and not lines[i].lstrip().startswith("#")
            and _indent(lines[i]) <= dash
        ),
        len(lines),
    )
    found = [i for i in range(start + 1, end) if status_line.match(lines[i])]
    if len(found) != 1:
        raise ValueError(f"{tournament}-{year} has {len(found)} status lines in {path}, not 1")
    [i] = found
    lines[i] = status_line.sub(lambda m: f"{m.group(1)}{status}{m.group(2)}", lines[i])
    new_text = "\n".join(lines)

    # Nothing but that one status may change: check the new text before writing it.
    expected = [
        spec.model_copy(update={"status": status})
        if (spec.tournament, spec.year) == (tournament, year)
        else spec
        for spec in before.editions
    ]
    try:
        after = _parse_registry(new_text).editions
    except (yaml.YAMLError, ValueError) as error:
        raise ValueError(f"editing {path} would break it: {error}") from error
    if after != expected:
        raise ValueError(f"editing {path} would change more than {tournament}-{year}'s status")
    write_text_atomic(path, new_text)
