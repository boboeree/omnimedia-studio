"""Pluggable Digital Human & Audio-Reactive Presenter PiP Engine."""

from __future__ import annotations

from .facade import (
    AVATAR_PRESETS,
    apply_presenter_pip,
    check_digital_human_providers,
    generate_talking_head_clip,
    list_avatar_presets,
)

__all__ = [
    "AVATAR_PRESETS",
    "apply_presenter_pip",
    "check_digital_human_providers",
    "generate_talking_head_clip",
    "list_avatar_presets",
]
