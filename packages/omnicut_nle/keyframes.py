"""Pure-math AE Keyframe Cubic-Bezier & Spring Interpolation Engine + FFmpeg Expression Compiler.

Inspired by Motion Canvas & @theatre/core mathematical curve evaluation (100% clean-room Python):
- Supports `linear`, `ease_in`, `ease_out`, `ease_in_out`, `cubic_bezier`, and `spring_overshoot`.
- Evaluates 8 animatable properties (`x`, `y`, `scale`, `rotation`, `opacity`, `brightness`, `contrast`, `saturation`).
- Compiles keyframe sequences into valid FFmpeg `libavutil/eval` time expressions (`if(between(t,...),...)`).
"""

from __future__ import annotations

import math
from typing import Any

ANIMATABLE_PROPERTIES: tuple[str, ...] = (
    "x",
    "y",
    "scale",
    "rotation",
    "opacity",
    "brightness",
    "contrast",
    "saturation",
)

PROPERTY_DEFAULTS: dict[str, float] = {
    "x": 0.0,
    "y": 0.0,
    "scale": 1.0,
    "rotation": 0.0,
    "opacity": 1.0,
    "brightness": 0.0,
    "contrast": 1.0,
    "saturation": 1.0,
}

SUPPORTED_EASINGS: tuple[str, ...] = (
    "linear",
    "ease_in",
    "ease_out",
    "ease_in_out",
    "cubic_bezier",
    "spring_overshoot",
)

DEFAULT_BEZIER_BY_EASING: dict[str, tuple[float, float, float, float]] = {
    "linear": (0.0, 0.0, 1.0, 1.0),
    "ease_in": (0.42, 0.0, 1.0, 1.0),
    "ease_out": (0.0, 0.0, 0.58, 1.0),
    "ease_in_out": (0.42, 0.0, 0.58, 1.0),
    "cubic_bezier": (0.22, 1.0, 0.36, 1.0),
    "spring_overshoot": (0.34, 1.56, 0.64, 1.0),
}


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _bezier_coord(u: float, p1: float, p2: float) -> float:
    """Evaluate 1D cubic Bezier coordinate B(u) with P0=0, P3=1."""
    inv = 1.0 - u
    return 3.0 * inv * inv * u * p1 + 3.0 * inv * u * u * p2 + u * u * u


def _bezier_slope(u: float, p1: float, p2: float) -> float:
    """Evaluate derivative dB(u)/du for Newton-Raphson root finding."""
    inv = 1.0 - u
    return 3.0 * inv * inv * p1 + 6.0 * inv * u * (p2 - p1) + 3.0 * u * u * (1.0 - p2)


def solve_cubic_bezier(
    progress: float,
    x1: float = 0.22,
    y1: float = 1.0,
    x2: float = 0.36,
    y2: float = 1.0,
) -> float:
    """Evaluate CSS / After Effects cubic-bezier(x1, y1, x2, y2) at normalized progress in [0, 1]."""
    p = _clamp(float(progress), 0.0, 1.0)
    if p <= 0.0:
        return 0.0
    if p >= 1.0:
        return 1.0

    cx1 = _clamp(float(x1), 0.0, 1.0)
    cx2 = _clamp(float(x2), 0.0, 1.0)
    cy1 = float(y1)
    cy2 = float(y2)

    if abs(cx1 - cy1) < 1e-6 and abs(cx2 - cy2) < 1e-6:
        return p

    # 1. Newton-Raphson refinement (8 iterations)
    u = p
    for _ in range(8):
        err = _bezier_coord(u, cx1, cx2) - p
        if abs(err) < 1e-7:
            return _bezier_coord(u, cy1, cy2)
        slope = _bezier_slope(u, cx1, cx2)
        if abs(slope) < 1e-6:
            break
        u = _clamp(u - err / slope, 0.0, 1.0)

    # 2. Guaranteed bisection fallback for steep/flat tangents
    lo, hi = 0.0, 1.0
    u = p
    for _ in range(14):
        x_est = _bezier_coord(u, cx1, cx2)
        if abs(x_est - p) < 1e-7:
            break
        if p > x_est:
            lo = u
        else:
            hi = u
        u = 0.5 * (lo + hi)

    return _bezier_coord(u, cy1, cy2)


def evaluate_easing(
    progress: float,
    easing: str = "linear",
    bezier: list[float] | tuple[float, ...] | None = None,
) -> float:
    """Evaluate normalized easing progress p in [0, 1] -> eased progress."""
    p = _clamp(float(progress), 0.0, 1.0)
    if p <= 0.0:
        return 0.0
    if p >= 1.0:
        return 1.0

    mode = str(easing or "linear").strip().lower().replace("-", "_")
    if mode == "linear":
        return p
    if mode == "ease_in":
        return p * p * p
    if mode == "ease_out":
        inv = 1.0 - p
        return 1.0 - inv * inv * inv
    if mode == "ease_in_out":
        if p < 0.5:
            return 4.0 * p * p * p
        return 1.0 - ((-2.0 * p + 2.0) ** 3) / 2.0
    if mode in ("spring", "spring_overshoot", "bounce"):
        # Under-damped spring envelope reaching exact 1.0 at p=1.0 with crisp ~10% overshoot
        return 1.0 - math.exp(-6.5 * p) * math.cos(3.2 * math.pi * p) * (1.0 - p)
    if mode == "cubic_bezier" or (bezier and len(bezier) >= 4):
        pts = list(bezier) if (bezier and len(bezier) >= 4) else list(DEFAULT_BEZIER_BY_EASING["cubic_bezier"])
        return solve_cubic_bezier(p, pts[0], pts[1], pts[2], pts[3])

    return p


def normalize_keyframe_list(
    keyframes: Any,
    prop: str | None = None,
) -> list[dict[str, Any]]:
    """Normalize single-property or multi-property keyframe containers into a time-sorted list."""
    if not keyframes:
        return []

    raw_items: list[Any] = []
    if isinstance(keyframes, dict):
        if prop and isinstance(keyframes.get(prop), list):
            raw_items = keyframes[prop]
        elif "keyframes" in keyframes and isinstance(keyframes["keyframes"], list):
            raw_items = keyframes["keyframes"]
        elif len(keyframes) == 1:
            first_val = next(iter(keyframes.values()))
            if isinstance(first_val, list):
                raw_items = first_val
    elif isinstance(keyframes, (list, tuple)):
        raw_items = list(keyframes)

    normalized: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_items):
        if not isinstance(item, dict):
            continue
        item_prop = str(item.get("property") or item.get("prop") or "").strip()
        if prop and item_prop and item_prop != prop:
            continue
        t_raw = item.get(
            "t",
            item.get(
                "t_rel",
                item.get("time_offset_sec", item.get("time_sec", item.get("time", 0.0))),
            ),
        )
        val_raw = item.get("value", item.get("val", PROPERTY_DEFAULTS.get(prop or item_prop or "scale", 0.0)))
        try:
            t_sec = max(0.0, float(t_raw))
            val = float(val_raw)
        except (TypeError, ValueError):
            continue

        easing = str(item.get("easing") or item.get("curve") or "ease_in_out").strip().lower().replace("-", "_")
        if easing not in SUPPORTED_EASINGS:
            easing = "cubic_bezier" if item.get("bezier") or item.get("control_points") else "linear"

        raw_bez = item.get("bezier") or item.get("control_points")
        if isinstance(raw_bez, (list, tuple)) and len(raw_bez) >= 4:
            try:
                bez = [round(float(raw_bez[i]), 4) for i in range(4)]
            except (TypeError, ValueError):
                bez = list(DEFAULT_BEZIER_BY_EASING.get(easing, (0.25, 0.1, 0.25, 1.0)))
        else:
            bez = list(DEFAULT_BEZIER_BY_EASING.get(easing, (0.25, 0.1, 0.25, 1.0)))

        normalized.append(
            {
                "id": str(item.get("id") or f"kf_{item_prop or prop or 'p'}_{idx:02d}"),
                "property": item_prop or (prop or ""),
                "t": round(t_sec, 4),
                "t_rel": round(t_sec, 4),
                "time_sec": round(t_sec, 4),
                "value": round(val, 5),
                "easing": easing,
                "bezier": bez,
            }
        )

    normalized.sort(key=lambda k: (k["t"], k["id"]))
    # Deduplicate identical timestamps by keeping the latest entry at timestamp t
    deduped: list[dict[str, Any]] = []
    for kf in normalized:
        if deduped and abs(deduped[-1]["t"] - kf["t"]) < 1e-5:
            deduped[-1] = kf
        else:
            deduped.append(kf)
    return deduped


def evaluate_property_at(
    keyframes: Any,
    t_rel: float,
    prop: str | None = None,
    default: float | None = None,
) -> float:
    """Evaluate an animated property at clip-relative timestamp `t_rel` (seconds)."""
    fallback = (
        float(default)
        if default is not None
        else float(PROPERTY_DEFAULTS.get(str(prop or ""), 0.0))
    )
    kfs = normalize_keyframe_list(keyframes, prop=prop)
    if not kfs:
        return fallback

    t = float(t_rel)
    if len(kfs) == 1 or t <= kfs[0]["t"]:
        return float(kfs[0]["value"])
    if t >= kfs[-1]["t"]:
        return float(kfs[-1]["value"])

    for i in range(len(kfs) - 1):
        k0 = kfs[i]
        k1 = kfs[i + 1]
        t0 = float(k0["t"])
        t1 = float(k1["t"])
        if t0 <= t <= t1:
            span = max(1e-6, t1 - t0)
            raw_p = (t - t0) / span
            # Segment easing uses incoming curve defined on k1 (or k0 if k0 explicitly holds curve and k1 is default)
            seg_easing = str(k1.get("easing") or k0.get("easing") or "linear")
            seg_bezier = k1.get("bezier") or k0.get("bezier")
            # Support AE convention where easing is authored on either outgoing k0 or target k1
            if "easing" in k0 and k0.get("easing") != "linear" and k1.get("easing") in (None, "linear"):
                seg_easing = str(k0["easing"])
                seg_bezier = k0.get("bezier")
            eased_p = evaluate_easing(raw_p, easing=seg_easing, bezier=seg_bezier)
            v0 = float(k0["value"])
            v1 = float(k1["value"])
            return round(v0 + (v1 - v0) * eased_p, 6)

    return float(kfs[-1]["value"])


def evaluate_clip_state_at(clip: dict[str, Any], t_rel: float) -> dict[str, float]:
    """Evaluate all 8 transform & color properties of a clip at clip-relative time `t_rel`."""
    transform = clip.get("transform") if isinstance(clip.get("transform"), dict) else {}
    filters = clip.get("filter_params") if isinstance(clip.get("filter_params"), dict) else {}
    kfs = clip.get("keyframes") or clip.get("keyframes_map") or []

    state: dict[str, float] = {}
    for prop in ANIMATABLE_PROPERTIES:
        base_val = transform.get(
            prop,
            filters.get(prop, clip.get(prop, PROPERTY_DEFAULTS[prop])),
        )
        try:
            default_num = float(base_val)
        except (TypeError, ValueError):
            default_num = PROPERTY_DEFAULTS[prop]
        prop_kfs = normalize_keyframe_list(kfs, prop=prop)
        if prop_kfs:
            state[prop] = evaluate_property_at(prop_kfs, t_rel, prop=prop, default=default_num)
        else:
            state[prop] = default_num
    return state


def _fit_cubic_poly_coeffs(bezier: list[float] | tuple[float, ...]) -> tuple[float, float, float]:
    """Fit y(p) = a1*p + a2*p^2 + a3*p^3 with y(0)=0, y(1)=1 (a3 = 1 - a1 - a2) to cubic-bezier."""
    x1, y1, x2, y2 = float(bezier[0]), float(bezier[1]), float(bezier[2]), float(bezier[3])
    samples = [0.2, 0.4, 0.6, 0.8]
    # Minimize sum((a1*(p - p^3) + a2*(p^2 - p^3) - (y_true - p^3))^2)
    s11 = s12 = s22 = b1 = b2 = 0.0
    for p in samples:
        p2 = p * p
        p3 = p2 * p
        u1 = p - p3
        u2 = p2 - p3
        rhs = solve_cubic_bezier(p, x1, y1, x2, y2) - p3
        s11 += u1 * u1
        s12 += u1 * u2
        s22 += u2 * u2
        b1 += u1 * rhs
        b2 += u2 * rhs
    det = s11 * s22 - s12 * s12
    if abs(det) < 1e-9:
        return (0.0, 3.0, -2.0)  # smoothstep fallback
    a1 = (b1 * s22 - b2 * s12) / det
    a2 = (s11 * b2 - s12 * b1) / det
    a3 = 1.0 - a1 - a2
    return (round(a1, 4), round(a2, 4), round(a3, 4))


def _segment_ffmpeg_eased_expr(p_expr: str, easing: str, bezier: list[float] | None) -> str:
    mode = str(easing or "linear").strip().lower().replace("-", "_")
    if mode == "linear":
        return p_expr
    if mode == "ease_in":
        return f"pow({p_expr},3)"
    if mode == "ease_out":
        return f"(1-pow(1-{p_expr},3))"
    if mode == "ease_in_out":
        return f"(pow({p_expr},2)*(3-2*{p_expr}))"
    if mode in ("spring", "spring_overshoot", "bounce"):
        return f"(1-exp(-6.5*{p_expr})*cos(10.0531*{p_expr})*(1-{p_expr}))"
    pts = bezier if (bezier and len(bezier) >= 4) else list(DEFAULT_BEZIER_BY_EASING["cubic_bezier"])
    a1, a2, a3 = _fit_cubic_poly_coeffs(pts)
    return f"(({a1:.4f})*{p_expr}+({a2:.4f})*pow({p_expr},2)+({a3:.4f})*pow({p_expr},3))"


def compile_ffmpeg_expr(
    keyframes: Any,
    prop_default: float = 1.0,
    *,
    prop: str | None = None,
    time_var: str = "t",
    time_offset: float = 0.0,
    escape_commas: bool = False,
) -> str:
    """Compile a keyframe curve into a valid FFmpeg `if(between(t,...),...)` mathematical expression."""
    kfs = normalize_keyframe_list(keyframes, prop=prop)
    default_str = f"{float(prop_default):.5f}".rstrip("0").rstrip(".")
    if not default_str or default_str == "-0":
        default_str = "0"

    if not kfs:
        return default_str
    if len(kfs) == 1:
        val_s = f"{float(kfs[0]['value']):.5f}".rstrip("0").rstrip(".") or "0"
        return val_s

    tv = (
        f"({time_var}-{float(time_offset):.4f})"
        if abs(float(time_offset)) > 1e-6
        else str(time_var)
    )

    first_t = float(kfs[0]["t"])
    first_v = float(kfs[0]["value"])
    last_v = float(kfs[-1]["value"])

    # Build nested `if(between(tv, t0, t1), seg_expr, ...)` from right to left
    expr = f"{last_v:.4f}"
    for i in range(len(kfs) - 2, -1, -1):
        k0 = kfs[i]
        k1 = kfs[i + 1]
        t0 = float(k0["t"])
        t1 = float(k1["t"])
        v0 = float(k0["value"])
        v1 = float(k1["value"])
        dur = max(0.001, t1 - t0)
        if abs(v1 - v0) < 1e-6:
            seg_val = f"{v0:.4f}"
        else:
            p_expr = f"clip(({tv}-{t0:.4f})/{dur:.4f},0,1)"
            seg_easing = str(k1.get("easing") or k0.get("easing") or "linear")
            seg_bezier = k1.get("bezier") or k0.get("bezier")
            if "easing" in k0 and k0.get("easing") != "linear" and k1.get("easing") in (None, "linear"):
                seg_easing = str(k0["easing"])
                seg_bezier = k0.get("bezier")
            eased = _segment_ffmpeg_eased_expr(p_expr, seg_easing, seg_bezier)
            delta = v1 - v0
            seg_val = f"({v0:.4f}+({delta:.4f})*{eased})"
        expr = f"if(between({tv},{t0:.4f},{t1:.4f}),{seg_val},{expr})"

    expr = f"if(lt({tv},{first_t:.4f}),{first_v:.4f},{expr})"
    if escape_commas:
        return expr.replace(",", r"\,")
    return expr


def sample_keyframe_curve(
    keyframes: Any,
    duration_sec: float = 3.0,
    fps: int = 30,
    prop_default: float = 1.0,
    prop: str | None = None,
) -> dict[str, Any]:
    """Sample a keyframe curve at `fps` steps across `[0, duration_sec]` for UI SVG curve preview & inspection."""
    dur = max(0.1, float(duration_sec))
    rate = max(5, min(120, int(fps or 30)))
    total_steps = max(2, min(360, int(round(dur * rate)) + 1))
    samples: list[dict[str, float]] = []
    for idx in range(total_steps):
        t_val = round((dur * idx) / max(1, total_steps - 1), 4)
        y_val = evaluate_property_at(keyframes, t_val, prop=prop, default=prop_default)
        samples.append({"t": t_val, "value": round(y_val, 5)})

    return {
        "duration_sec": dur,
        "fps": rate,
        "sample_count": len(samples),
        "keyframes": normalize_keyframe_list(keyframes, prop=prop),
        "ffmpeg_expr": compile_ffmpeg_expr(keyframes, prop_default=prop_default, prop=prop),
        "samples": samples,
    }
