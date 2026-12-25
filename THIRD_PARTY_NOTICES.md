# Third-Party Notices & Open-Source Attribution

**OmniMedia Studio（声浪工坊）** is an independent product. We explicitly note that while we incorporate MIT- and Apache-2.0-licensed workflows, prompt templates, and methodology references from open-source projects below, **we do NOT use the "AIHOT" brand name, trademark, or logo**. Our product brand is exclusively **OmniMedia Studio（声浪工坊）**.

---

## 1. Vendored Prompt Templates, Seeds & Methodology Assets

### KKKKhazix/AIHOT (`MIT License`)
- **Repository**: https://github.com/KKKKhazix/AIHOT
- **Copyright**: Copyright (c) 2026 数字生命卡兹克
- **Usage in this repo**:
  - `industry/prompts/*.md` (27 prompt templates for prefiltering, dual-pass selection scoring, content understanding, anti-hallucination, grouping, digests, and translation)
  - `industry/sources.json` (initial T1/T2 AI source feed catalog)
  - `industry/gold.example.jsonl` (SelectBench threshold evaluation format & example cases)
  - `industry/seeds/lb-*.json` (model capability & official API pricing leaderboard seeds)
  - `industry/taxonomy.json` & `industry/selection.json` (Python-readable JSON conversions of `taxonomy.ts` and `selection.ts`)
- **Brand separation**: Neither the AIHOT name nor logo is used as this application's brand identity.

### KKKKhazix/khazix-skills (`MIT License`)
- **Repository**: https://github.com/KKKKhazix/khazix-skills
- **Copyright**: Copyright (c) 2026 数字生命卡兹克
- **Usage in this repo**:
  - `industry/skills/khazix-writer/` (four-layer anti-AI-flavor quality check, cliché list, content methodology, style references)
  - `industry/skills/hv-analysis/` (horizontal-vertical research & analysis framework and schema)
  - `industry/skills/agent-cast/` (multi-role review pipeline definitions and scene guides)

---

## 2. Permissive Architectural & Schema References (Independent Python Implementations)

### GuanYixuan/pyJianYingDraft & sun-guannan/VectCutAPI (`Apache License 2.0`)
- **Repositories**:
  - https://github.com/GuanYixuan/pyJianYingDraft (`Apache-2.0`)
  - https://github.com/sun-guannan/VectCutAPI (`Apache-2.0`, CapCutAPI / Open Cut API community)
- **Usage**: Schema and microsecond timeline references (`draft_content.json`, `draft_meta_info.json`, `Timerange(start, duration)`, and portable draft placeholder paths) independently implemented in `packages/jianying_exporter/`. OmniMedia Studio is not affiliated with CapCut, JianYing (剪映), or ByteDance Ltd.

### cooderl/wewe-rss (`MIT License`)
- **Repository**: https://github.com/cooderl/wewe-rss
- **Usage**: Feed template compatibility (`.atom`, `.rss`, `.json` WeChat Official Account subscription feeds) and watchlist patterns in `packages/subscription_hub/`.

### unclecode/crawl4ai & jina-ai/reader (`Apache License 2.0`)
- **Repositories**:
  - https://github.com/unclecode/crawl4ai (`Apache-2.0`)
  - https://github.com/jina-ai/reader (`Apache-2.0`)
- **Usage**: Architectural inspiration for heuristic DOM noise pruning, high-signal webpage-to-Markdown extraction, structured heading/lead/reading-time metadata, and optional `r.jina.ai` fallback in `packages/subscription_hub/reader_extractor.py`.

### souzatharsis/podcastfy & FunAudioLLM/CosyVoice (`Apache License 2.0`)
- **Repositories**:
  - https://github.com/souzatharsis/podcastfy (`Apache-2.0`)
  - https://github.com/FunAudioLLM/CosyVoice (`Apache-2.0`)
- **Usage**: Architectural inspiration for NotebookLM-style two-host alternating dialogue scripts, turn-level TTS synthesis, breath-pause stitching, and OpenAI-compatible external neural TTS gateway adapters in `packages/podcast_engine/`.

### TMElyralab/MuseTalk (`MIT License`) & OpenTalker/SadTalker (`Apache License 2.0`)
- **Repositories**:
  - https://github.com/TMElyralab/MuseTalk (`MIT`)
  - https://github.com/OpenTalker/SadTalker (`Apache-2.0`)
- **Usage**: External HTTP lip-sync / talking-head provider adapter specifications alongside our zero-GPU FFmpeg audio-reactive PiP presenter compositor in `packages/digital_human/`.

### stanford-oval/storm (`MIT License`) & assafelovic/gpt-researcher (`Apache License 2.0`)
- **Repositories**:
  - https://github.com/stanford-oval/storm (`MIT`)
  - https://github.com/assafelovic/gpt-researcher (`Apache-2.0`)
- **Usage**: Multi-perspective pre-writing cross-examination (`STORM` persona questioning) and cited evidence synthesis patterns independently implemented in `packages/autopilot_engine/storm_researcher.py`.

### doocs/md & aipickgold/md2card (`MIT License`)
- **Repositories**:
  - https://github.com/doocs/md (`MIT`)
  - https://github.com/aipickgold/md2card (`MIT` core engine)
- **Usage**: Design references for 100% inline-CSS WeChat Official Account HTML compilation, automatic link-to-footnote conversion, `3:4` Xiaohongshu knowledge cards, and server-side Pillow + Noto CJK data charts/posters in `packages/editorial_studio/` and `packages/visual_charts/`.

### dreammis/social-auto-upload, rehatRobot/omnipost & inovector/mixpost (`MIT License`)
- **Repositories**:
  - https://github.com/dreammis/social-auto-upload (`MIT`)
  - https://github.com/rehatRobot/omnipost (`MIT`)
  - https://github.com/inovector/mixpost (`MIT`, Mixpost Lite)
- **Usage**: Architectural references for Playwright Cookie `storage_state.json` session reuse, pre-flight account checks, 5-platform creator upload workflows (`packages/publisher_hub/`), and self-hosted Kanban content calendar / cron scheduling (`packages/scheduler_hub/`).

### Evil0ctal/Douyin_TikTok_Download_API (`Apache License 2.0`) & harry0703/MoneyPrinterTurbo (`MIT License`)
- **Repositories**:
  - https://github.com/Evil0ctal/Douyin_TikTok_Download_API (`Apache-2.0`)
  - https://github.com/harry0703/MoneyPrinterTurbo (`MIT`)
- **Usage**: Share-link regex parsing and watermark-free stream extraction strategies (`packages/omni_crawlers/extractors/`), and multi-track automated video composition (`packages/video_engine/`).

---

## 3. Runtime Libraries & Permissive Ecosystem References

| Project | License | Role |
|---|---|---|
| `tiangolo/fastapi` & `encode/uvicorn` | MIT / BSD-3-Clause | Modular async REST + SSE API gateway and ASGI server |
| `encode/httpx` | BSD-3-Clause | Concurrent async/sync HTTP client for crawlers, feeds, and LLM routers |
| `python-pillow/Pillow` | MIT-CMU | Server-side CJK typography rendering for cards, charts, covers, waveforms, and subtitles |
| `adbar/trafilatura` | Apache-2.0 | Primary web article / news full-text Markdown extraction |
| `buriy/python-readability` (`readability-lxml`) | Apache-2.0 | Fallback DOM text-density main-content extraction |
| `BeautifulSoup4` | MIT | HTML/XML parsing and WeChat `#js_content` cleaning |
| `dorianbrown/rank_bm25` | Apache-2.0 | BM25 lexical similarity for 14-day event clustering & relevance filtering |
| `SYSTRAN/faster-whisper` | MIT | Optional local-cache speech transcription (ASR) |
| `yt-dlp/yt-dlp` | Unlicense | Universal media stream metadata, CC subtitles & fallback extraction |
| `rany2/edge-tts` | GPL-3.0 (library/CLI) | Neural Chinese TTS voice synthesis (8 voices; `espeak-ng` offline fallback) |
| `microsoft/playwright-python` | Apache-2.0 | Browser automation runtime for publisher uploaders |
| `biliup/biliup` | MIT | Reference for Bilibili partition TID, tags, and `00:00` chapter metadata |
| `ourongxing/newsnow` & `imsyy/DailyHotApi` | MIT | References for normalized multi-platform trend radar schemas |
| `Huanshere/VideoLingo` | Apache-2.0 | Reference for ≤16-char Chinese breath-based subtitle segmentation |

---

## 4. Clean-Room Protocol, Route & UX References (Zero Code or Weights Bundled)

For the following upstream projects carrying copyleft (`AGPL-3.0` / `GPL-3.0`) or non-commercial model weight (`CC-BY-NC-4.0`) terms, **OmniMedia Studio bundles zero source code, zero derivative files, and zero restricted model weights**. They are documented purely for ecosystem interoperability and clean-room architectural comparison:

| Project | Upstream License | Clean-Room Boundary in OmniMedia Studio |
|---|---|---|
| `DIYgod/RSSHub` | AGPL-3.0 | URL route convention interoperability only (`/bilibili/user/video/:uid`, etc.) for users pointing `subscription_hub` at standard RSS/Atom feeds; built-in templates connect directly to official public Atom/JSON/RSS endpoints. |
| `gitroomhq/postiz-app` | AGPL-3.0 | High-level UX workflow reference only (calendar stage transitions & scheduling concepts); `packages/scheduler_hub/` is a 100% original pure-Python + SQLite implementation. |
| `2noise/ChatTTS` | AGPL-3.0 (code) / CC-BY-NC-4.0 (weights) | Research benchmark reference only in `docs/OSS_DEEP_RESEARCH_V3.md`; neither ChatTTS code nor non-commercial weights are included or called by default. |
| `sansan0/TrendRadar` | GPL-3.0 | Conceptual reference for topic archiving workflows only; `viral_replicator` and `omni_crawlers` are written from scratch. |
| `wechatsync/Wechatsync` (`QianFan-Sync` ecosystem) | GPL-3.0 | High-level multi-column metadata mapping reference only (`EXTENDED_PLATFORM_SPECS`); zero extension or CLI code used. |

All third-party names and trademarks belong to their respective owners.
