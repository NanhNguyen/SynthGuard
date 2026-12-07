from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

CLASS_NAMES: tuple[str, ...] = ("Analysis", "Backdoor", "Shellcode", "Worms")

DatasetName = Literal["UNSW-NB15"]
GeneratorName = Literal["CTGAN", "TVAE"]
BaselineName = Literal["uniform_subsampling", "noise", "dp"]

DEFAULT_QUOTAS: dict[str, int] = {
    "Analysis": 300,
    "Backdoor": 300,
    "Shellcode": 300,
    "Worms": 100,
}


class RunConfig(BaseModel):
    dataset: DatasetName = "UNSW-NB15"
    generator: GeneratorName = "CTGAN"
    quotas: dict[str, int] = Field(default_factory=lambda: dict(DEFAULT_QUOTAS))
    tau: float = Field(default=0.42, ge=0.0, le=1.0)
    max_attempts: int = Field(default=5, ge=1, le=10)
    seed: int = Field(default=42, ge=0)
    baselines: list[BaselineName] = Field(
        default_factory=lambda: ["uniform_subsampling", "noise"]
    )
    demo_speed: float = Field(default=1.0, ge=0.0)

    @field_validator("quotas")
    @classmethod
    def validate_quotas(cls, value: dict[str, int]) -> dict[str, int]:
        expected = set(CLASS_NAMES)
        actual = set(value.keys())
        if actual != expected:
            missing = sorted(expected - actual)
            extra = sorted(actual - expected)
            parts: list[str] = []
            if missing:
                parts.append(f"missing classes: {missing}")
            if extra:
                parts.append(f"unexpected classes: {extra}")
            raise ValueError(f"quotas must contain exactly {list(CLASS_NAMES)} ({', '.join(parts)})")
        for cls_name, quota in value.items():
            if quota < 0:
                raise ValueError(f"quota for {cls_name} must be >= 0, got {quota}")
        return {cls_name: value[cls_name] for cls_name in CLASS_NAMES}

    @field_validator("baselines")
    @classmethod
    def deduplicate_baselines(cls, value: list[BaselineName]) -> list[BaselineName]:
        seen: set[str] = set()
        result: list[BaselineName] = []
        for item in value:
            if item not in seen:
                seen.add(item)
                result.append(item)
        return result

    @property
    def target_size(self) -> int:
        return sum(self.quotas.values())


PRESETS: dict[str, RunConfig] = {
    "typical": RunConfig(
        dataset="UNSW-NB15",
        generator="CTGAN",
        quotas={"Analysis": 300, "Backdoor": 300, "Shellcode": 300, "Worms": 100},
        tau=0.42,
        max_attempts=5,
        seed=42,
        baselines=["uniform_subsampling", "noise"],
        demo_speed=1.0,
    ),
    "underfilled_rare_class": RunConfig(
        dataset="UNSW-NB15",
        generator="CTGAN",
        quotas={"Analysis": 300, "Backdoor": 300, "Shellcode": 300, "Worms": 150},
        tau=0.32,
        max_attempts=3,
        seed=42,
        baselines=["uniform_subsampling", "noise"],
        demo_speed=1.0,
    ),
    "high_threshold": RunConfig(
        dataset="UNSW-NB15",
        generator="CTGAN",
        quotas={"Analysis": 300, "Backdoor": 300, "Shellcode": 300, "Worms": 100},
        tau=0.65,
        max_attempts=5,
        seed=42,
        baselines=["uniform_subsampling", "noise"],
        demo_speed=1.0,
    ),
}


def get_preset(name: str) -> RunConfig:
    if name not in PRESETS:
        raise KeyError(f"Unknown preset '{name}'. Available presets: {list(PRESETS.keys())}")
    return PRESETS[name].model_copy(deep=True)
