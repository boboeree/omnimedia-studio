"""Clean facade for Digital Human / Lip-Sync Providers and Zero-Config Presenter PiP Compositor."""

from __future__ import annotations

from .pip_compositor import apply_presenter_pip, render_presenter_pip_badge
from .providers import (
    AVATAR_PRESETS,
    check_digital_human_providers,
    generate_talking_head_clip,
    get_avatar_preset,
    list_avatar_presets,
    resolve_digital_human_config,
)

__all__ = [
    "AVATAR_PRESETS",
    "apply_presenter_pip",
    "check_digital_human_providers",
    "generate_talking_head_clip",
    "get_avatar_preset",
    "list_avatar_presets",
    "render_presenter_pip_badge",
    "resolve_digital_human_config",
]
