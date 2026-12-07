from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import numpy as np

RNG_PURPOSES: tuple[str, ...] = (
    "split",
    "generate",
    "risk",
    "baselines",
    "metrics",
)

RngPurpose = Literal["split", "generate", "risk", "baselines", "metrics"]


@dataclass(frozen=True)
class RunRNG:
    """Independent numpy Generators derived from a single run seed via SeedSequence."""

    seed: int
    split: np.random.Generator
    generate: np.random.Generator
    risk: np.random.Generator
    baselines: np.random.Generator
    metrics: np.random.Generator
    stream_seeds: dict[str, int]

    def get(self, purpose: RngPurpose) -> np.random.Generator:
        return getattr(self, purpose)


def derive_rng_streams(seed: int) -> RunRNG:
    """Derive independent numpy Generators for each pipeline purpose from the run seed."""
    root = np.random.SeedSequence(seed)
    children = root.spawn(len(RNG_PURPOSES))

    generators: dict[str, np.random.Generator] = {}
    stream_seeds: dict[str, int] = {}
    for purpose, child in zip(RNG_PURPOSES, children, strict=True):
        stream_seeds[purpose] = int(child.generate_state(1, dtype=np.uint64)[0])
        generators[purpose] = np.random.default_rng(child)

    return RunRNG(
        seed=seed,
        split=generators["split"],
        generate=generators["generate"],
        risk=generators["risk"],
        baselines=generators["baselines"],
        metrics=generators["metrics"],
        stream_seeds=stream_seeds,
    )


def derive_generator(seed: int, purpose: RngPurpose) -> np.random.Generator:
    """Return the independent numpy Generator for a single pipeline purpose."""
    if purpose not in RNG_PURPOSES:
        raise ValueError(f"Unknown RNG purpose '{purpose}'. Expected one of {RNG_PURPOSES}")
    return derive_rng_streams(seed).get(purpose)
