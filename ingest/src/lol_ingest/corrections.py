"""Reviewed corrections to provider data, from `data/overrides/<tournament>-<year>.yaml`.

Each correction changes fields of a record, adds a record or removes one. It names an author, a
reason and at least one source, and is applied to the provider's records on every import, after
normalizing and before merging. A field change names the provider's value it replaces (`from`),
so when the provider changes that value the correction is reported instead of hiding the change.
"""

import json
import re
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Any, Literal, Self

import yaml
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)

from lol_ingest.edition_data import EditionData, Issue, record_key
from lol_ingest.jsonio import to_json_data
from lol_ingest.models import (
    Game,
    GroupMember,
    Placement,
    PlayerGameStats,
    RosterEntry,
    Series,
)

OVERRIDES_DIR = "overrides"

# Record kinds a correction can add, by record-key prefix. Not the edition: every import has one.
ADDABLE: dict[str, type[BaseModel]] = {
    "series": Series,
    "game": Game,
    "stats": PlayerGameStats,
    "roster": RosterEntry,
    "group": GroupMember,
    "placement": Placement,
}


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)


class FieldChange(_Strict):
    # `from` is a keyword; null means the provider leaves the field empty.
    from_: Any = Field(alias="from")
    to: Any


class SetFields(_Strict):
    record: str = Field(description="Record key, e.g. 'series:ser:worlds-2024-knockout-finals-01'.")
    fields: dict[str, FieldChange] = Field(min_length=1, description="camelCase field names.")


class Correction(_Strict):
    id: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    author: str = Field(min_length=1)
    # A string, not a date: the loader keeps YAML timestamps as text.
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    reason: str = Field(min_length=1)
    sources: list[str] = Field(min_length=1)
    set: SetFields | None = None
    add: dict[str, dict[str, Any]] | None = None
    remove: str | None = None

    @model_validator(mode="after")
    def _one_change(self) -> Self:
        if sum(change is not None for change in (self.set, self.add, self.remove)) != 1:
            raise ValueError("needs exactly one of set, add or remove")
        if self.add is not None and (len(self.add) != 1 or next(iter(self.add)) not in ADDABLE):
            raise ValueError(f"add takes one record, under one of {', '.join(ADDABLE)}")
        if not all(re.match(r"^https?://\S+$", source) for source in self.sources):
            raise ValueError("sources must be http(s) URLs")
        date.fromisoformat(self.date)
        return self


class OverridesFile(_Strict):
    corrections: list[Correction] = []

    @field_validator("corrections", mode="before")
    @classmethod
    def _empty(cls, value: Any) -> Any:
        return [] if value is None else value  # `corrections:` with every entry deleted


class _Loader(yaml.SafeLoader):
    """YAML without implicit timestamps, so dates and times compare as the strings that the
    edition's JSON files hold."""


_Loader.yaml_implicit_resolvers = {
    first: [(tag, regex) for tag, regex in resolvers if tag != "tag:yaml.org,2002:timestamp"]
    for first, resolvers in yaml.SafeLoader.yaml_implicit_resolvers.items()
}


class CorrectionsError(ValueError):
    pass


def load_corrections(data_dir: Path, editions: set[str]) -> dict[str, list[Correction]]:
    """Every edition's corrections, by edition slug. A file that can't be read, names an edition
    the registry doesn't have, or reuses a correction ID is an error."""
    directory = data_dir / OVERRIDES_DIR
    result: dict[str, list[Correction]] = {}
    seen: dict[str, str] = {}
    for path in sorted(directory.glob("*.yaml")) if directory.exists() else []:
        where = f"data/{OVERRIDES_DIR}/{path.name}"
        if path.stem not in editions:
            raise CorrectionsError(f"{where}: no edition {path.stem!r} in data/editions.yaml")
        try:
            parsed = OverridesFile.model_validate(
                yaml.load(path.read_text(encoding="utf-8"), Loader=_Loader) or {}
            )
        except (yaml.YAMLError, ValidationError) as error:
            raise CorrectionsError(f"{where}: {error}") from error
        for correction in parsed.corrections:
            if correction.id in seen:
                other = seen[correction.id]
                raise CorrectionsError(f"{where}: ID {correction.id!r} is also used in {other}")
            seen[correction.id] = where
        result[path.stem] = parsed.corrections
    return result


Outcome = Literal["applied", "no-effect", "failed"]


@dataclass
class Corrected:
    data: EditionData
    # Record key -> IDs of the corrections that changed it, in order (removed records included).
    touched: dict[str, list[str]] = field(default_factory=dict)
    outcomes: dict[str, Outcome] = field(default_factory=dict)
    issues: list[Issue] = field(default_factory=list)


def _json(value: Any) -> Any:
    """A YAML value as the edition's JSON files hold it (tuples as lists)."""
    return json.loads(json.dumps(value))


def _properties(model: type[BaseModel]) -> set[str]:
    return set(model.model_json_schema(by_alias=True)["properties"])


def apply_corrections(data: EditionData, corrections: list[Correction]) -> Corrected:
    """`data` with `corrections` applied in order. A correction that no longer matches the
    records (its record is gone, or the provider changed the value it corrects) is an error and
    is left out; one with no effect is reported as an outcome, which callers interpret."""
    records = data.records()
    result = Corrected(data=data)

    def error(correction: Correction, code: str, message: str) -> None:
        result.issues.append(Issue("error", code, f"correction {correction.id}: {message}"))
        result.outcomes[correction.id] = "failed"

    def done(correction: Correction, key: str | None) -> None:
        result.outcomes[correction.id] = "applied" if key else "no-effect"
        if key:
            result.touched.setdefault(key, []).append(correction.id)

    for correction in corrections:
        if correction.set is not None:
            key = correction.set.record
            record = records.get(key)
            if record is None:
                error(correction, "correction-target", f"no record {key}")
                continue
            known = _properties(type(record))
            values = to_json_data(record)
            changed, problem, code = False, None, ""
            for name, change in correction.set.fields.items():
                if name not in known:
                    problem = f"{key} has no field {name!r}"
                    code = "correction-invalid"
                    break
                current, before, after = values.get(name), _json(change.from_), _json(change.to)
                if current == after:
                    continue
                if current != before:
                    code = "correction-stale"
                    problem = (
                        f"{key}.{name} is {json.dumps(current)}, not {json.dumps(before)} as the "
                        "correction expects: the provider changed it, so review the correction"
                    )
                    break
                if after is None:
                    values.pop(name, None)
                else:
                    values[name] = after
                changed = True
            if problem:
                error(correction, code, problem)
                continue
            if changed:
                try:
                    records[key] = type(record).model_validate(values)
                except ValidationError as invalid:
                    error(correction, "correction-invalid", f"{key}: {invalid}")
                    continue
            done(correction, key if changed else None)
        elif correction.add is not None:
            kind, body = next(iter(correction.add.items()))
            try:
                added = ADDABLE[kind].model_validate(body)
            except ValidationError as invalid:
                error(correction, "correction-invalid", str(invalid))
                continue
            key = record_key(added)
            if key in records and records[key] != added:
                error(
                    correction,
                    "correction-conflict",
                    f"{key} already exists with other values: the provider has it now, so "
                    "review the correction (a set, or none at all)",
                )
                continue
            fresh = key not in records
            records[key] = added
            done(correction, key if fresh else None)
        elif correction.remove is not None:
            key = correction.remove
            if key.startswith("edition:"):
                error(correction, "correction-invalid", "the edition record can't be removed")
                continue
            removed = records.pop(key, None) is not None
            done(correction, key if removed else None)

    result.data = EditionData.from_records(records)
    return result
