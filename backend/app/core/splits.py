from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Any

import numpy as np

from app.core.config import CLASS_NAMES

DATASET_PROFILE: dict[str, int] = {
    "Analysis": 2000,
    "Backdoor": 1746,
    "Shellcode": 1133,
    "Worms": 130,
}

# Official UNSW-NB15 test partition size (untouched, reported as a single count).
IDS_TEST_COUNT: int = 82332

SPLIT_NAMES: tuple[str, ...] = ("D_G", "D_S", "D_H")


@dataclass(frozen=True)
class SplitResult:
    """Contains the public split_manifest and internal record hash sets per split.

    Note: D_H record hashes are kept internal and never placed in split_manifest.
    """

    manifest: dict[str, Any]
    record_ids: dict[str, dict[str, list[str]]]

    def all_ids_for_split(self, split_name: str) -> set[str]:
        ids: set[str] = set()
        for cls_name in CLASS_NAMES:
            ids.update(self.record_ids[cls_name][split_name])
        return ids


def compute_class_split_counts(total: int) -> dict[str, int]:
    """Split a class count into D_G (60%), D_H (20%), and D_S (remainder)."""
    d_g = round(0.6 * total)
    d_h = round(0.2 * total)
    d_s = total - d_g - d_h
    return {"D_G": d_g, "D_S": d_s, "D_H": d_h}


def _generate_fake_hashes(
    rng: np.random.Generator,
    count: int,
    class_name: str,
    split_name: str,
) -> list[str]:
    """Generate deterministic fake SHA-256-like record hashes from the split RNG stream."""
    raw = rng.bytes(count * 16)
    hashes: list[str] = []
    for idx in range(count):
        chunk = raw[idx * 16 : (idx + 1) * 16]
        payload = f"{class_name}:{split_name}:{idx}:".encode("utf-8") + chunk
        digest = hashlib.sha256(payload).hexdigest()[:16]
        hashes.append(digest)
    return hashes


def build_splits(
    rng: np.random.Generator,
    dataset_profile: dict[str, int] | None = None,
    ids_test_count: int = IDS_TEST_COUNT,
) -> SplitResult:
    """Create deterministic D_G, D_S, D_H splits, verify disjointness, and build split_manifest."""
    profile = dataset_profile if dataset_profile is not None else DATASET_PROFILE

    per_class_counts: dict[str, dict[str, int]] = {}
    record_ids: dict[str, dict[str, list[str]]] = {}

    global_sets: dict[str, set[str]] = {name: set() for name in SPLIT_NAMES}

    for cls_name in CLASS_NAMES:
        total = profile[cls_name]
        counts = compute_class_split_counts(total)
        per_class_counts[cls_name] = {
            "total": total,
            "D_G": counts["D_G"],
            "D_S": counts["D_S"],
            "D_H": counts["D_H"],
        }

        cls_ids: dict[str, list[str]] = {}
        for split_name in SPLIT_NAMES:
            hashes = _generate_fake_hashes(rng, counts[split_name], cls_name, split_name)
            cls_ids[split_name] = hashes
            global_sets[split_name].update(hashes)

        # Assert per-class uniqueness and disjointness
        set_g = set(cls_ids["D_G"])
        set_s = set(cls_ids["D_S"])
        set_h = set(cls_ids["D_H"])
        assert len(set_g) == counts["D_G"], f"Duplicate hashes inside D_G for {cls_name}"
        assert len(set_s) == counts["D_S"], f"Duplicate hashes inside D_S for {cls_name}"
        assert len(set_h) == counts["D_H"], f"Duplicate hashes inside D_H for {cls_name}"
        assert set_g.isdisjoint(set_s), f"D_G and D_S overlap for {cls_name}"
        assert set_g.isdisjoint(set_h), f"D_G and D_H overlap for {cls_name}"
        assert set_s.isdisjoint(set_h), f"D_S and D_H overlap for {cls_name}"

        record_ids[cls_name] = cls_ids

    # Assert global disjointness across all classes
    overlap_gs = len(global_sets["D_G"] & global_sets["D_S"])
    overlap_gh = len(global_sets["D_G"] & global_sets["D_H"])
    overlap_sh = len(global_sets["D_S"] & global_sets["D_H"])
    hash_overlap = overlap_gs + overlap_gh + overlap_sh
    assert hash_overlap == 0, f"Expected 0 shared record hashes across D_G, D_S, D_H; found {hash_overlap}"

    totals = {
        "total": sum(v["total"] for v in per_class_counts.values()),
        "D_G": sum(v["D_G"] for v in per_class_counts.values()),
        "D_S": sum(v["D_S"] for v in per_class_counts.values()),
        "D_H": sum(v["D_H"] for v in per_class_counts.values()),
    }

    dh_access_log = [
        {
            "stage": "privacy_audit",
            "purpose": "Independent privacy evaluation against sealed holdout D_H",
            "records_exposed": 0,
        }
    ]

    manifest: dict[str, Any] = {
        "dataset": "UNSW-NB15",
        "per_class": per_class_counts,
        "totals": totals,
        "IDS_TEST": ids_test_count,
        "hash_overlap": hash_overlap,
        "dh_access_log": dh_access_log,
        "simulated": True,
    }

    return SplitResult(manifest=manifest, record_ids=record_ids)


def generate_split_manifest(rng: np.random.Generator) -> dict[str, Any]:
    """Convenience helper that returns only the split_manifest dict."""
    return build_splits(rng).manifest
