"""Merge freshly normalized records into the committed edition without silently overwriting.

- New records are added.
- Changed records are applied only if they are not yet verified (or with --force).
- Records the provider no longer returns are kept unless --force is given.
- A difference that comes only from a correction in data/overrides (added, changed or
  withdrawn), with the provider's own record unchanged, is applied: corrections are reviewed.
"""

import hashlib
import json
from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel

from lol_ingest.edition_data import EditionData
from lol_ingest.jsonio import to_json_data
from lol_ingest.models import Gap, Provenance, ProvenanceRecord
from lol_ingest.models.common import Provider
from lol_ingest.models.edition import RecordStatus

ChangeKind = Literal["added", "modified", "removed"]


@dataclass(frozen=True)
class Change:
    key: str
    kind: ChangeKind
    applied: bool
    reason: str = ""


@dataclass
class MergeResult:
    records: dict[str, BaseModel]
    provenance: Provenance
    changes: list[Change] = field(default_factory=list)
    unchanged: int = 0

    @property
    def applied(self) -> list[Change]:
        return [change for change in self.changes if change.applied]

    @property
    def blocked(self) -> list[Change]:
        return [change for change in self.changes if not change.applied]


def content_hash(record: BaseModel) -> str:
    encoded = json.dumps(to_json_data(record), sort_keys=True, ensure_ascii=False).encode()
    # 64 bits is ample for spotting changed records and keeps provenance files small.
    return hashlib.sha256(encoded).hexdigest()[:16]


CORRECTION = "correction"


def _hash(record: BaseModel | None) -> str | None:
    return content_hash(record) if record is not None else None


def _provider_hash(record: BaseModel, provenance: ProvenanceRecord | None) -> str | None:
    """The hash of the provider's version of a committed record; None if it had none."""
    if provenance is None:  # Curated by hand.
        return content_hash(record)
    if provenance.corrections:
        return provenance.provider_hash
    return provenance.hash if provenance.provider else None


def merge(
    existing: tuple[EditionData, Provenance] | None,
    incoming: EditionData,
    *,
    refs: dict[str, str],
    gaps: list[Gap],
    provider: Provider,
    run_id: str,
    force: bool,
    raw: EditionData | None = None,
    corrections: dict[str, list[str]] | None = None,
) -> MergeResult:
    """`raw` is the provider's records before `corrections` (record key -> correction IDs) made
    `incoming` out of them; without corrections, the two are the same."""
    status: RecordStatus = "verified" if incoming.edition.status == "completed" else "provisional"
    old_records = existing[0].records() if existing else {}
    old_provenance = {record.key: record for record in existing[1].records} if existing else {}
    new_records = incoming.records()
    raw_records = raw.records() if raw is not None else new_records
    corrections = corrections or {}

    def provenance_for(key: str, record: BaseModel) -> ProvenanceRecord:
        source = raw_records.get(key)
        applied = corrections.get(key)
        return ProvenanceRecord(
            key=key,
            provider=provider if source is not None else None,
            ref=refs.get(key, "") if source is not None else "",
            hash=content_hash(record),
            import_run=run_id,
            status=status,
            corrections=applied or None,
            provider_hash=_hash(source) if applied else None,
        )

    def correction_only(key: str, old: BaseModel) -> bool:
        """Whether the provider's record is as it was, so a difference comes from corrections."""
        old_prov = old_provenance.get(key)
        corrected = bool(corrections.get(key)) or bool(old_prov and old_prov.corrections)
        return corrected and _provider_hash(old, old_prov) == _hash(raw_records.get(key))

    merged: dict[str, BaseModel] = {}
    provenance: dict[str, ProvenanceRecord] = {}
    result = MergeResult(records=merged, provenance=Provenance())

    for key in sorted(old_records.keys() | new_records.keys()):
        old, new = old_records.get(key), new_records.get(key)
        # Records with no provenance were curated by hand, so they are treated as verified.
        old_prov = old_provenance.get(key)
        old_verified = old is not None and (old_prov is None or old_prov.status == "verified")

        if old is None and new is not None:
            merged[key], provenance[key] = new, provenance_for(key, new)
            reason = CORRECTION if corrections.get(key) else ""
            result.changes.append(Change(key, "added", applied=True, reason=reason))
        elif new is None and old is not None:
            if correction_only(key, old):
                result.changes.append(Change(key, "removed", applied=True, reason=CORRECTION))
            elif force:
                result.changes.append(Change(key, "removed", applied=True, reason="--force"))
            else:
                merged[key] = old
                if old_prov:
                    provenance[key] = old_prov
                result.changes.append(
                    Change(key, "removed", applied=False, reason="no longer returned by provider")
                )
        elif old is not None and new is not None:
            if content_hash(old) == content_hash(new):
                merged[key] = old
                keep = old_prov or provenance_for(key, old)
                if (keep.corrections or None) != (corrections.get(key) or None):
                    # The same values, now from other corrections (or from the provider).
                    keep = provenance_for(key, new)
                if keep.status == "provisional" and status == "verified":
                    keep = keep.model_copy(update={"status": "verified", "import_run": run_id})
                provenance[key] = keep
                result.unchanged += 1
            elif correction_only(key, old):
                merged[key], provenance[key] = new, provenance_for(key, new)
                result.changes.append(Change(key, "modified", applied=True, reason=CORRECTION))
            elif old_verified and not force:
                merged[key] = old
                if old_prov:
                    provenance[key] = old_prov
                result.changes.append(
                    Change(key, "modified", applied=False, reason="record is verified")
                )
            else:
                merged[key], provenance[key] = new, provenance_for(key, new)
                reason = "--force" if old_verified else ""
                result.changes.append(Change(key, "modified", applied=True, reason=reason))

    result.provenance = Provenance(
        gaps=sorted(gaps, key=lambda gap: (gap.record, gap.reason)),
        records=[provenance[key] for key in sorted(provenance)],
    )
    return result
