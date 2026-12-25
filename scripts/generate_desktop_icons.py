#!/usr/bin/env python3
"""Generate Editorial Broadcast Studio desktop & system tray icons via Pillow.

Outputs:
- apps/desktop/assets/icon.png      (512x512 RGBA)
- apps/desktop/assets/icon-256.png  (256x256 RGBA)
- apps/desktop/assets/tray-icon.png (32x32 RGBA)
"""

from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = REPO_ROOT / "apps" / "desktop" / "assets"

# Editorial Broadcast Studio signature palette
CHARCOAL_DARK = (26, 25, 23, 255)      # #1A1917
CHARCOAL_SURFACE = (38, 35, 32, 255)   # #262320
CHARCOAL_BORDER = (68, 62, 56, 255)    # #443E38
VERMILION = (200, 62, 43, 255)         # #C83E2B
VERMILION_GLOW = (224, 83, 60, 255)    # #E0533C
WARM_PAPER = (250, 248, 245, 255)      # #FAF8F5
WARM_MUTED = (214, 206, 194, 255)      # #D6CEC2


def _render_master_icon(canvas_px: int = 1024) -> Image.Image:
    """Render a 4x supersampled Editorial Broadcast soundwave emblem."""
    img = Image.new("RGBA", (canvas_px, canvas_px), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = int(canvas_px * 0.055)
    radius = int(canvas_px * 0.225)

    # Outer charcoal squircle base
    draw.rounded_rectangle(
        [pad, pad, canvas_px - pad, canvas_px - pad],
        radius=radius,
        fill=CHARCOAL_DARK,
        outline=CHARCOAL_BORDER,
        width=max(4, int(canvas_px * 0.012)),
    )

    # Inner studio frame inset
    inset = int(canvas_px * 0.105)
    inner_radius = int(canvas_px * 0.175)
    draw.rounded_rectangle(
        [inset, inset, canvas_px - inset, canvas_px - inset],
        radius=inner_radius,
        fill=CHARCOAL_SURFACE,
        outline=(84, 76, 68, 180),
        width=max(2, int(canvas_px * 0.006)),
    )

    # Subtle vermilion top editorial masthead bar
    bar_w = int(canvas_px * 0.34)
    bar_h = int(canvas_px * 0.028)
    bar_x0 = (canvas_px - bar_w) // 2
    bar_y0 = int(canvas_px * 0.175)
    draw.rounded_rectangle(
        [bar_x0, bar_y0, bar_x0 + bar_w, bar_y0 + bar_h],
        radius=bar_h // 2,
        fill=VERMILION,
    )

    # Five symmetric acoustic broadcast wave bars ("声浪工坊")
    cx = canvas_px // 2
    cy = int(canvas_px * 0.535)
    col_w = int(canvas_px * 0.068)
    gap = int(canvas_px * 0.044)
    step = col_w + gap

    # Heights & colors: center peak in warm editorial cream flanked by vermilion broadcast waves
    specs = [
        (-2, 0.20, VERMILION),
        (-1, 0.36, VERMILION_GLOW),
        (0, 0.50, WARM_PAPER),
        (1, 0.36, VERMILION_GLOW),
        (2, 0.20, VERMILION),
    ]

    for offset_idx, h_ratio, color in specs:
        bx = cx + offset_idx * step
        half_h = int(canvas_px * h_ratio * 0.5)
        x0 = bx - col_w // 2
        x1 = bx + col_w // 2
        y0 = cy - half_h
        y1 = cy + half_h
        draw.rounded_rectangle(
            [x0, y0, x1, y1],
            radius=col_w // 2,
            fill=color,
        )

    # Live broadcast vermilion indicator dot in top-right corner of inner bezel
    dot_r = int(canvas_px * 0.030)
    dot_cx = int(canvas_px * 0.80)
    dot_cy = int(canvas_px * 0.20)
    draw.ellipse(
        [dot_cx - dot_r, dot_cy - dot_r, dot_cx + dot_r, dot_cy + dot_r],
        fill=VERMILION_GLOW,
    )

    # Bottom editorial baseline accent
    base_w = int(canvas_px * 0.44)
    base_h = max(4, int(canvas_px * 0.014))
    bx0 = (canvas_px - base_w) // 2
    by0 = int(canvas_px * 0.835)
    draw.rounded_rectangle(
        [bx0, by0, bx0 + base_w, by0 + base_h],
        radius=base_h // 2,
        fill=WARM_MUTED,
    )

    return img


def _render_tray_icon(size_px: int = 32) -> Image.Image:
    """Render a high-contrast 32x32 tray icon legible on both light & dark OS menu bars."""
    scale = 4
    big = size_px * scale
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = 6
    draw.rounded_rectangle(
        [pad, pad, big - pad, big - pad],
        radius=int(big * 0.24),
        fill=CHARCOAL_DARK,
        outline=VERMILION_GLOW,
        width=4,
    )

    cx = big // 2
    cy = big // 2
    col_w = 12
    step = 20
    bars = [(-2, 26, VERMILION_GLOW), (-1, 50, WARM_PAPER), (0, 72, VERMILION_GLOW), (1, 50, WARM_PAPER), (2, 26, VERMILION_GLOW)]
    for idx, bh, color in bars:
        bx = cx + idx * step
        draw.rounded_rectangle(
            [bx - col_w // 2, cy - bh // 2, bx + col_w // 2, cy + bh // 2],
            radius=col_w // 2,
            fill=color,
        )

    return img.resize((size_px, size_px), Image.Resampling.LANCZOS)


def generate_all_icons(output_dir: Path = ASSETS_DIR) -> dict[str, str]:
    output_dir.mkdir(parents=True, exist_ok=True)
    master = _render_master_icon(1024)

    icon_512 = master.resize((512, 512), Image.Resampling.LANCZOS)
    icon_256 = master.resize((256, 256), Image.Resampling.LANCZOS)
    tray_32 = _render_tray_icon(32)

    p512 = output_dir / "icon.png"
    p256 = output_dir / "icon-256.png"
    ptray = output_dir / "tray-icon.png"

    icon_512.save(p512, format="PNG", optimize=True)
    icon_256.save(p256, format="PNG", optimize=True)
    tray_32.save(ptray, format="PNG", optimize=True)

    return {
        "icon_512": str(p512),
        "icon_256": str(p256),
        "tray_32": str(ptray),
    }


if __name__ == "__main__":
    paths = generate_all_icons()
    print(
        f"[icons] Generated Editorial Broadcast Studio icons:\n"
        f"  - 512x512 : {paths['icon_512']}\n"
        f"  - 256x256 : {paths['icon_256']}\n"
        f"  - 32x32   : {paths['tray_32']}"
    )
