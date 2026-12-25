# OmniMedia Studio · Frontend Design System (`shadcn/ui` + `Vercel Geist` + `Linear` + `OpenCut` + `Dify` + `doocs/md`)

> **Design North Star**: Eliminate 100% of "AI-generated template" clichés (muddy cream `#FAF8F5`, loud terracotta orange `#E34D1C`, peach boxes `#FDF5EE`, serif UI headings, colorful OS emojis, uppercase orange `.view-kicker` banners, multi-color pill rows, and 3-tier nested boxes). Replace every layer with authentic, battle-tested open-source product patterns and local offline-capable frontend libraries.

---

## 1. Open-Source Product Architecture References

| Surface / Module | Reference OSS Project | Core Design & Component Takeaways |
| --- | --- | --- |
| **Color Tokens & UI Primitives** | [`shadcn-ui/ui`](https://github.com/shadcn-ui/ui) (Official `Zinc` Base Theme) | Pure `#FFFFFF` canvas, `#FAFAFA` (`zinc-50`) sidebar & subtle secondary surfaces, `#F4F4F5` (`zinc-100`) muted/hover fills, `1px solid #E4E4E7` (`zinc-200`) borders, `#09090B` (`zinc-950`) primary ink, `#71717A` (`zinc-500`) muted ink, and solid `#18181B` (`zinc-900`) primary buttons with `#FAFAFA` text. Flat `0 1px 2px 0 rgba(0,0,0,0.04)` card elevation. |
| **App Shell, Sidebar & Command Bar** | `Linear` / `Vercel Geist` / `Cursor` | Slim `224px` `#FAFAFA` navigation rail, `24x24` monochrome `#18181B` geometric SVG brand mark, `32px`-high nav rows with `15px` `Lucide` (`stroke-width: 1.75`) monochrome icons + concise 4–6 char labels, `#EFEFF1` active state, zero nav badges/emojis, single-line status footer (`● 本地引擎就绪 · v3.6`), and `48px` `#FFFFFF` topbar with `⌘K` search button and `<TabsList>` mode switch. |
| **Dark Multi-Track Timeline NLE** | [`OpenCut-app/OpenCut`](https://github.com/OpenCut-app/OpenCut) & `CapCut Pro` | Pure neutral `#09090B` (`zinc-950`) outer frame, `#121215` panels, `#18181B` track headers, `1px solid #27272A` (`zinc-800`) hairlines, functional clip track colors (`V1` `#1D4ED8`/`#1E3A8A`, `V2` `#0F766E`, `FX` `#B45309`, `T1` `#3F3F46`, `A1/A2` `#047857`), `1.5px` `#EF4444` playhead needle, `#F59E0B` keyframe diamonds, and `#FAFAFA` bg / `#09090B` text dark-mode primary button reserved strictly for final video export. |
| **Studio Header & Agent / Connector Cards** | [`langgenius/dify`](https://github.com/langgenius/dify) | Single-row `.view-header` toolbar (`18px` `font-weight: 600` `-0.02em` `#09090B` title + 1-line `13px` `#71717A` lead + right action group), zero `.view-kicker` uppercase banners, flat `1px solid #E4E4E7` agent/tool/connector cards with subtle status dots and quiet `<Badge variant="secondary">` pills. |
| **WeChat Markdown Split Editor** | [`doocs/md`](https://github.com/doocs/md) | Clean `#FFFFFF` split editor pane with `#FAFAFA` compact toolbar paired with a dedicated `375px` mobile article preview (`#tri-wx-phone` / `.phone-screen`). Editorial serif typography (`--font-editorial-serif`) is strictly isolated inside `.phone-screen` / `#tri-wx-phone` and never leaks into application chrome. |

---

## 2. Bundled Offline Frontend Libraries (`apps/web/vendor/`)

All vendor bundles are pre-built UMD/IIFE production artifacts committed to `apps/web/vendor/` (verified not gitignored) and loaded via `/static/vendor/*.min.js` in `apps/web/index.html` so both **Web Browser** and **Electron Desktop** run 100% offline with zero CDN dependencies:

1. **`/static/vendor/lucide.min.js`** (`lucide` v1.96.0, 2,533 crisp vector icons, global `window.lucide`)
   - Default stroke width: `1.75`, `15px` in nav/buttons, `14px` in compact badges/meta, `16px` in section headers.
   - Auto-hydrated via `refreshIcons()` and a debounced `requestAnimationFrame` `MutationObserver` in `apps/web/js/app.js` watching `#view-host` and `document.body` (guarded by `:not(svg)[data-lucide]` for O(1) idempotency).
2. **`/static/vendor/sortable.min.js`** (`sortablejs` v1.15.7, global `window.Sortable`)
   - Available for smooth drag-and-drop reordering in Content Calendar Kanban columns, Storyboard shot grids, and Timeline bins.
3. **`/static/vendor/wavesurfer.min.js`** (`wavesurfer.js` v7, global `window.WaveSurfer`)
   - Available for RMS-accurate real audio waveform rendering in Podcast, Video Studio, and OmniCut audio inspection.

---

## 3. Design Tokens (`apps/web/styles/tokens.css`)

### 3.1 Official `shadcn/ui` Zinc Light Palette & Aliases
| Token | Hex | Tailwind / Zinc Equivalent | Role |
| --- | --- | --- | --- |
| `--background` / `--bg-surface` / `--bg-paper` | `#FFFFFF` | `white` | Main workspace canvas, cards, inputs, modals, topbar |
| `--bg-canvas` / `--bg-sidebar` / `--bg-surface-warm` | `#FAFAFA` | `zinc-50` | Sidebar rail, subtle secondary containers, table headers |
| `--bg-muted` / `--bg-hover` / `--bg-surface-muted` | `#F4F4F5` | `zinc-100` | `<TabsList>` track, hover backgrounds, secondary badges |
| `--bg-active-nav` | `#EFEFF1` | `zinc-200/75` | Active sidebar navigation pill |
| `--line-subtle` / `--border` | `#E4E4E7` | `zinc-200` | Crisp `1px` card, sidebar, topbar, and table borders |
| `--line-strong` | `#D4D4D8` | `zinc-300` | Hover input/button borders, dividers |
| `--ink-primary` / `--foreground` | `#09090B` | `zinc-950` | Headings, active controls, primary body text |
| `--ink-secondary` | `#3F3F46` | `zinc-700` | Secondary body copy, labels, badge text |
| `--ink-nav` | `#52525B` | `zinc-600` | Inactive sidebar nav items & ghost buttons |
| `--ink-muted` | `#71717A` | `zinc-500` | Subtitles, hints, timestamps, inactive tabs |
| `--ink-faint` / `--ink-subtle` | `#A1A1AA` | `zinc-400` | Input placeholders, disabled hints, subtle separators |
| `--primary` / `--accent` | `#18181B` | `zinc-900` | Solid primary CTA buttons, active focus rings, dark indicators |
| `--primary-fg` | `#FAFAFA` | `zinc-50` | Foreground text/icons inside `.btn-primary` |
| `--primary-hover` / `--accent-hover` | `#27272A` | `zinc-800` | Hover fill for `.btn-primary` |

### 3.2 Restrained Functional Semantic Accents
Used **only** for real runtime status, selection, warnings, or destructive actions — never as decorative chrome:
- `--emerald` / `--ok`: `#16A34A` (Soft bg `#ECFDF5`, border `#A7F3D0`, dark text `#065F46`)
- `--blue` / `--info`: `#2563EB` (Soft bg `#EFF6FF`, border `#BFDBFE`, dark text `#1E40AF`)
- `--amber` / `--warn`: `#D97706` (Soft bg `#FFFBEB`, border `#FDE68A`, dark text `#92400E`)
- `--danger`: `#DC2626` (Soft bg `#FEF2F2`, border `#FECACA`, dark text `#991B1B`)

### 3.3 Precision Typography & Geometry
- `--font-sans`: `"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif`
- `--font-serif`: aliased to `var(--font-sans)` globally across UI chrome; overridden to `var(--font-editorial-serif)` **only** inside `#tri-wx-phone` and `.phone-screen`.
- `--font-mono`: `"JetBrains Mono", "Geist Mono", "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", monospace` (`font-variant-numeric: tabular-nums`)
- Radii: `--radius-xs: 4px`, `--radius-sm: 6px`, `--radius-md: 8px`, `--radius-lg: 10px`
- Card shadow: `--shadow-xs: 0 1px 2px 0 rgba(0, 0, 0, 0.04)`

---

## 4. Mandatory Rules & Helper API for View Specialists (`apps/web/js/views/*.js`)

### 4.1 `ui.js` Icon & Sanitizer Exports
Import `icon`, `refreshIcons`, and `stripEmojis` directly from `../ui.js`:
```js
import { esc, icon, refreshIcons, stripEmojis, toast } from '../ui.js';

// Render crisp monochrome Lucide SVG placeholder:
// -> <i data-lucide="play" style="width:15px;height:15px;" class="lucide-ico"></i>
const playBtnHtml = `<button class="btn btn-primary" type="button">${icon('play', 14)}<span>开始生成</span></button>`;
```
- `app.js` automatically runs `refreshIcons()` via a `requestAnimationFrame`-debounced `MutationObserver` whenever `#view-host` or `document.body` updates, and you can also call `refreshIcons(container)` explicitly if needed.
- `withBusy(btn, fn, busyLabel)` in `ui.js` preserves `btn.innerHTML` (so Lucide `<svg>` icons inside buttons are preserved after async calls finish).

### 4.2 Strict Anti-AI-Slop Checklist for Every View
1. **ZERO OS Emojis**: Remove every `🎯 📝 📱 📺 🎞️ ⚡ 👑 📅 📡 🔥 📥 ✍️ 🚀 🔌 ⚙️ ✨ 🔧 🌐 🖥️ 🤖 🎛️ 📦 🎬 💾` from headings, buttons, tabs, empty states, and placeholders. Replace with `icon('<lucide-name>', 14|15)`.
2. **Compact 1-Row `.view-header`**:
   - Keep `<h1>` concise (4–8 chars, e.g. `一源三端创作`, `时间轴剪辑`, `Agent 编排`), `18px` semibold.
   - Keep `.view-lead` to **one** concise functional sentence (`<= 36` Chinese chars), zero self-bragging buzzwords.
   - `.view-kicker` is globally hidden (`display: none !important;`), and should be omitted in clean view templates.
3. **Max 2 Container Layers**: Never nest `.panel` -> `.inner-section` -> `.inner-tint` -> `.panel-warm`. Use flat `.panel` cards (`1px solid #E4E4E7`) with clean `1px` top dividers (`.inner-section`) or tables.
4. **Button & Badge Discipline**:
   - At most **one** `.btn-primary` (`#18181B` dark Zinc button) per toolbar/panel action cluster; all sibling actions use `.btn-secondary` or `.btn-ghost`.
   - Use quiet `.badge` (`#F4F4F5` neutral secondary pill) by default; reserve `.badge-ok` / `.badge-warn` / `.badge-danger` strictly for live pass/warn/error states.
5. **Verified `Lucide` Icon Names (`lucide` v1.96.0)**:
   - Navigation & Studios: `layers`, `film`, `zap`, `bot`, `calendar`, `rss`, `newspaper`, `file-video`, `flask-conical`, `wand-2`, `file-text`, `clapperboard`, `send`, `blocks`, `sliders-horizontal`
   - Common Actions: `play`, `pause`, `plus`, `check`, `x`, `search`, `refresh-cw`, `download`, `upload`, `copy`, `external-link`, `trash-2`, `scissors`, `eye`, `eye-off`, `arrow-right`, `chevron-right`, `chevron-down`, `sliders`, `sparkles`, `terminal`, `cpu`, `globe`, `smartphone`, `monitor`, `tv`, `mic`, `podcast`, `bar-chart-3`, `trending-up`, `shield-check`, `package`, `clock`, `folder-plus`, `git-branch`, `workflow`, `database`, `server`, `key-round`
