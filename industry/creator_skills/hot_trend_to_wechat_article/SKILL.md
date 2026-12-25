---
name: hot_trend_to_wechat_article
display_name: 全网热点 → 深度调研 → 公众号爆文与内联排版
category: editorial_visuals
description: 从全网热榜信号与 STORM 三视角深度调研出发，自动构建一手证据池、撰写活人感深度专栏长文、渲染双序列量化对比柱状图、编译微信公众号 100% 内联 CSS 富文本 HTML 并优选四原型爆款 A/B 标题。
tags:
  - 公众号长文
  - 热点追踪
  - STORM调研
  - 内联HTML
tools:
  - query_hot_trends
  - run_storm_topic_research
  - write_deep_article
  - render_comparison_bar_chart
  - render_wechat_inline_html
  - generate_ab_ctr_titles
pipeline:
  - step: 1
    tool: run_storm_topic_research
    label: STORM 三视角交叉质询深度调研
    args:
      topic: "$input.topic"
      mode: "topic"
      angle: "contrarian"
  - step: 2
    tool: write_deep_article
    label: 四角色协同撰写公众号深度专栏
    args:
      topic: "$input.topic"
      theme_id: "vermilion_editorial"
  - step: 3
    tool: render_comparison_bar_chart
    label: 渲染主题量化对比柱状图 (16:9 PNG)
    args:
      topic: "$input.topic"
      aspect: "16:9"
  - step: 4
    tool: render_wechat_inline_html
    label: 编译微信公众号内联 CSS 排版 HTML
    args:
      theme_id: "vermilion_editorial"
      link_footnotes_enabled: true
  - step: 5
    tool: generate_ab_ctr_titles
    label: 四原型爆款 A/B 标题 CTR 评分优选
    args:
      topic: "$input.topic"
      platform: "wechat_mp"
---

# 全网热点 → 深度调研 → 公众号爆文与内联排版

## 适用场景
当创作者拿到一个最新科技热点、行业趋势或争议话题，希望在 **不编造经历、不堆砌 AI 套话** 的前提下，一次性交付可粘贴进微信公众号后台的完整长文、配图与高点击率候选标题时调用本技能。

## 标准执行 SOP（传统确定性流水线 & Agent 双模共用）
1. **多视角取证 (`run_storm_topic_research`)**：以「技术架构师 × 商业算账主理人 × 挑剔读者代表」三视角拉取本地情报库与趋势信号，提炼反常识切入点与核心量化账本。
2. **深度主稿创作 (`write_deep_article`)**：融合 `khazix-writer` 短段落口语节奏与 `hv-analysis` 纵横交汇框架，输出带 Markdown 对比表与 4 步实操清单的专栏长文，并持久化至 `articles` 表。
3. **数据配图渲染 (`render_comparison_bar_chart`)**：将传统做法与新范式的耗时/成本/效率指标渲染为 `1200×675` 出版级双序列对比柱状图。
4. **微信内联排版 (`render_wechat_inline_html`)**：将 Markdown 编译为 100% inline-CSS 富文本 HTML，自动把外部链接转换为文末参考角标以规避微信外链限制。
5. **A/B 标题定稿 (`generate_ab_ctr_titles`)**：围绕公众号 16~28 字黄金完读区间产出 4 组不同原型的合规高 CTR 候选标题。
