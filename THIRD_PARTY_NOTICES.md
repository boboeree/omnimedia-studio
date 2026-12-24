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

## 2. Referenced Architectures & Workflows (Independent Python Implementations)

### dreammis/social-auto-upload (`MIT License`)
- **Repository**: https://github.com/dreammis/social-auto-upload
- **Copyright**: Copyright (c) 2023 dreammis
- **Usage**: Architectural reference for Playwright Cookie `storage_state.json` session reuse and creator-studio upload workflows for Douyin, WeChat Channels, Xiaohongshu, and Bilibili in `packages/publisher_hub/uploaders/`.

### Evil0ctal/Douyin_TikTok_Download_API (`Apache License 2.0`)
- **Repository**: https://github.com/Evil0ctal/Douyin_TikTok_Download_API
- **Usage**: Reference for share-link regex parsing and watermark-free video stream extraction strategies in `packages/omni_crawlers/extractors/`.

### harry0703/MoneyPrinterTurbo (`MIT License`)
- **Repository**: https://github.com/harry0703/MoneyPrinterTurbo
- **Usage**: Architectural reference for multi-track automated video composition (voiceover, captions, BGM ducking, stock/B-Roll visuals, cover rendering) in `packages/video_engine/`.

### doocs/md (`MIT License`)
- **Repository**: https://github.com/doocs/md
- **Usage**: Design reference for 100% inline-CSS WeChat Official Account HTML compilation, Mac-style code frames, and automatic external-link-to-footnote extraction in `packages/editorial_studio/wechat_renderer.py`.

---

## 3. Additional Libraries & References

| Project | License | Role |
|---|---|---|
| `adbar/trafilatura` | Apache-2.0 | Main web article / news full-text Markdown extraction |
| `buriy/python-readability` (`readability-lxml`) | Apache-2.0 | Fallback HTML main-content extraction |
| `dorianbrown/rank_bm25` | Apache-2.0 | BM25 lexical similarity for 14-day event clustering |
| `SYSTRAN/faster-whisper` | MIT | Optional local-cache speech transcription (ASR) |
| `yt-dlp/yt-dlp` | Unlicense | Universal media stream metadata & fallback extraction |
| `rany2/edge-tts` | GPL-3.0 (library/CLI) | Neural Chinese TTS voice synthesis (8 voices; `espeak-ng` offline fallback) |
| `microsoft/playwright-python` | Apache-2.0 | Browser automation runtime for publisher uploaders |
| `biliup/biliup` | MIT | Reference for Bilibili partition TID, tags, and chapter metadata |
| `ourongxing/newsnow` | MIT | Reference for normalized multi-platform trend radar schemas |
| `imsyy/DailyHotApi` | MIT | Reference for public hot-list endpoint adapters |
| `Huanshere/VideoLingo` | Apache-2.0 | Reference for ≤16-char Chinese breath-based subtitle segmentation |

All third-party names and trademarks belong to their respective owners.
