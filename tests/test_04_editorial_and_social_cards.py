"""Test 04: HKR evaluation, agent-cast 4-role article generation, 8 WeChat themes with auto 参考资料 footnotes, and >=4 1080x1440 PNG social cards."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from apps.api.main import app
from packages.core.config import STORAGE_DIR
from packages.core.database import init_db


def test_editorial_themes_footnotes_and_social_cards() -> None:
    init_db()
    client = TestClient(app)

    # 1. Verify 14 WeChat themes (8 doocs/md built-ins + 6 @wenyan-md/core OSS themes)
    themes_resp = client.get("/api/editorial/themes")
    assert themes_resp.status_code == 200
    themes = themes_resp.json()["themes"]
    assert len(themes) >= 14, f"Expected >=14 WeChat themes (incl. @wenyan-md/core), got {len(themes)}"

    # Pick latest dossier if present
    dossiers = client.get("/api/replicator/dossiers?limit=5").json()["dossiers"]
    dossier_id = dossiers[0]["id"] if dossiers else None

    # 2. Generate full article via agent-cast 4-role pipeline
    gen_resp = client.post(
        "/api/editorial/articles/generate",
        json={
            "topic": "开源大模型降价潮下，内容团队如何构建高信噪比 AI 工作流",
            "dossier_id": dossier_id,
            "theme": "vermilion_editorial",
            "link_footnotes_enabled": True,
            "use_llm": False,
        },
    )
    assert gen_resp.status_code == 200, gen_resp.text
    art = gen_resp.json()["article"]
    art_id = art["id"]
    cast_log = art["agent_cast_log"]
    print(f"[test_04] Generated article #{art_id} chars={len(art['markdown_content'])} cast_roles={len(cast_log)}")
    assert len(cast_log) >= 3, "Expected multi-role agent-cast critique log"

    # Inject explicit external links into markdown to guarantee footnote conversion verification
    md_with_links = (
        art["markdown_content"]
        + "\n\n## 参考与延伸阅读\n\n"
        + "更多评测基准详见 [OpenAI Pricing Docs](https://developers.openai.com/api/docs/pricing) "
        + "与 [DeepSeek Open Weights Paper](https://arxiv.org/abs/2501.12948)。\n"
    )
    upd = client.put(
        f"/api/editorial/articles/{art_id}",
        json={"markdown_content": md_with_links, "theme": "vermilion_editorial", "link_footnotes_enabled": True},
    )
    assert upd.status_code == 200

    # 3. Verify rendering across themes + auto-converted 参考资料 [1] footnotes + zero <script>
    render_resp = client.post(
        f"/api/editorial/articles/{art_id}/render",
        json={"theme": "vermilion_editorial", "link_footnotes_enabled": True},
    )
    assert render_resp.status_code == 200
    html = render_resp.json()["wechat_html"]
    assert "<script" not in html.lower()
    assert "style=" in html
    assert "参考资料" in html and "[1]" in html, "Expected external links converted to 参考资料 [1] footnotes"
    assert len(render_resp.json().get("footnotes", [])) >= 2

    # 4. Evaluate HKR score
    hkr_resp = client.post(f"/api/editorial/articles/{art_id}/hkr")
    assert hkr_resp.status_code == 200
    hkr = hkr_resp.json()["hkr_score"]
    print(f"[test_04] HKR score: {hkr}")
    assert hkr.get("total", hkr.get("score", 0)) > 0

    # 5. Generate 900x383 (2.35:1) WeChat cover
    cov_resp = client.post(f"/api/editorial/articles/{art_id}/cover")
    assert cov_resp.status_code == 200
    cover_url = cov_resp.json()["cover_url"]
    assert cover_url.startswith("/media/")
    cov_file = STORAGE_DIR / cover_url[len("/media/"):]
    with Image.open(cov_file) as im:
        assert im.size == (900, 383), f"Expected 900x383 WeChat cover, got {im.size}"

    # 6. Slice >=4 1080x1440 (3:4) PNG social cards
    cards_resp = client.post(f"/api/editorial/articles/{art_id}/slice-cards", json={"max_cards": 6})
    assert cards_resp.status_code == 200, cards_resp.text
    cards = cards_resp.json()["cards"]
    print(f"[test_04] Sliced social cards count={len(cards)}")
    assert len(cards) >= 4, f"Expected >=4 3:4 cards, got {len(cards)}"
    for c in cards:
        url = c["url"]
        assert url.startswith("/media/")
        card_file = STORAGE_DIR / url[len("/media/"):]
        assert card_file.is_file()
        with Image.open(card_file) as im:
            assert im.size == (1080, 1440), f"Expected 1080x1440 card, got {im.size}"

    # 7. Multi-platform rewrite check
    rw_resp = client.post(f"/api/editorial/articles/{art_id}/rewrite", json={"use_llm": False})
    assert rw_resp.status_code == 200
    rewrites = rw_resp.json()["rewrites"]
    assert len(rewrites) >= 3
    print("[test_04] PASS")
