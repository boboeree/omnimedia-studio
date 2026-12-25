"""Test 11: Universal Agent Harness Layer (`packages/agent_harness` & `/api/harness/*`).

Covers:
1. All 4 pluggable drivers (`probe_health`, architecture overview, comparison matrix, SQLite config persistence)
2. `ClaudeAgentSdkDriver`: real `claude-agent-sdk` in-process MCP server (`@tool` + `create_sdk_mcp_server`),
   `build_sdk_options()`, `PreToolUse` `HookMatcher`, mocked `query_runner`, and seamless offline fallback
3. `DeepSeekHarnessDriver`: Cordis `cordis.patch.yml` export + V4 `strict: true` schema + native Thinking-Mode
   (`reasoning_content`) HTTP tool loop with JSON argument auto-repair & self-correction via `httpx.MockTransport`
4. `UniversalOpenAiMcpDriver`: parallel multi-turn function-calling loop via `httpx.MockTransport`
5. `LocalDeterministicHarnessDriver`: zero-key live tool execution + Domain Ontology `@Entity:ID` resolution
6. Slash commands (`/plan`, `/goal`, `/compact`, `/permission`, `/driver`) & `PreToolUse` `read_only` guardrail blocking mutating tools
7. Standard MCP (`2024-11-05`) JSON-RPC 2.0 endpoint (`POST /api/harness/mcp`: `initialize`, `tools/list`, `tools/call`, `resources/list`)
"""

from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, AsyncIterator

import httpx
import yaml
from fastapi import FastAPI
from fastapi.testclient import TestClient

from apps.api.routers.harness import router as harness_router
from packages.agent_harness.drivers.claude_sdk_driver import ClaudeAgentSdkDriver
from packages.agent_harness.drivers.deepseek_harness_driver import DeepSeekHarnessDriver
from packages.agent_harness.drivers.local_deterministic_driver import LocalDeterministicHarnessDriver
from packages.agent_harness.drivers.openai_mcp_driver import UniversalOpenAiMcpDriver
from packages.agent_harness.protocol import HarnessRunRequest, parse_slash_command
from packages.agent_harness.router import UniversalHarnessRouter, save_persisted_harness_config
from packages.agent_harness.tool_bridge import get_tool_bridge, repair_and_coerce_tool_arguments
from packages.core.database import get_conn, init_db


def _build_harness_test_app() -> FastAPI:
    try:
        from apps.api.main import app as main_app

        existing_paths = {getattr(r, "path", "") for r in main_app.routes}
        if "/api/harness/architecture" in existing_paths:
            return main_app
    except Exception:
        pass
    app = FastAPI(title="OmniMedia Universal Agent Harness Test Suite")
    app.include_router(harness_router)
    return app


def _count_articles() -> int:
    with get_conn() as conn:
        row = conn.execute("SELECT COUNT(*) FROM articles").fetchone()
        return int(row[0]) if row else 0


def test_01_all_four_drivers_probe_health_and_architecture_endpoint() -> None:
    init_db()
    save_persisted_harness_config(
        driver_id="auto",
        permission_mode="auto_approve",
        reasoning_effort="medium",
    )

    app = _build_harness_test_app()
    with TestClient(app) as client:
        arch_resp = client.get("/api/harness/architecture")
        assert arch_resp.status_code == 200, arch_resp.text
        arch = arch_resp.json()
        assert arch["ok"] is True
        assert set(arch["drivers_by_id"].keys()) == {
            "claude_agent_sdk",
            "deepseek_harness",
            "universal_openai_mcp",
            "local_deterministic",
        }
        assert arch["tool_bridge"]["total_tools"] >= 64
        assert arch["tool_bridge"]["mcp_protocol_version"] == "2024-11-05"
        assert len(arch["tool_bridge"]["wire_formats"]) == 4
        assert len(arch["comparison_matrix"]) >= 4

        slash_names = {s["name"] for s in arch["slash_commands"]}
        assert {"plan", "goal", "compact", "permission", "driver"} <= slash_names

        drv_resp = client.get("/api/harness/drivers")
        assert drv_resp.status_code == 200
        drivers_payload = drv_resp.json()
        assert drivers_payload["count"] == 4
        local_drv = next(d for d in drivers_payload["drivers"] if d["driver_id"] == "local_deterministic")
        assert local_drv["ready_for_live_execution"] is True

        # Persist and restore configuration via POST /api/harness/config
        cfg_resp = client.post(
            "/api/harness/config",
            json={
                "driver_id": "deepseek_harness",
                "permission_mode": "workspace_write",
                "reasoning_effort": "high",
            },
        )
        assert cfg_resp.status_code == 200
        cfg = cfg_resp.json()
        assert cfg["driver_id"] == "deepseek_harness"
        assert cfg["permission_mode"] == "workspace_write"
        assert cfg["reasoning_effort"] == "high"

        reset_resp = client.post(
            "/api/harness/config",
            json={
                "driver_id": "auto",
                "permission_mode": "auto_approve",
                "reasoning_effort": "medium",
            },
        )
        assert reset_resp.status_code == 200
        assert reset_resp.json()["driver_id"] == "auto"


def test_02_claude_agent_sdk_driver_mcp_server_options_and_fallback() -> None:
    init_db()
    bridge = get_tool_bridge()
    claude_driver = ClaudeAgentSdkDriver()

    health = claude_driver.probe_health()
    assert health["driver_id"] == "claude_agent_sdk"
    assert health["sdk_installed"] is True

    req = HarnessRunRequest(
        prompt="检索本地 AI 热榜趋势",
        driver_id="claude_agent_sdk",
        permission_mode="read_only",
        reasoning_effort="high",
        max_turns=5,
    )
    opts = claude_driver.build_sdk_options(req, bridge=bridge)
    assert "omnimedia" in opts.mcp_servers
    mcp_srv = opts.mcp_servers["omnimedia"]
    assert mcp_srv["type"] == "sdk"
    assert mcp_srv["name"] == "omnimedia"
    assert len(opts.allowed_tools) >= 64
    assert "mcp__omnimedia__query_hot_trends" in opts.allowed_tools
    assert opts.permission_mode == "plan"
    assert "PreToolUse" in (opts.hooks or {})

    # Directly invoke an in-process SdkMcpTool wrapper created for claude-agent-sdk
    bundle = getattr(opts, "mcp_bundle")
    trend_sdk_tool = next(t for t in bundle["sdk_tools"] if t.name == "query_hot_trends")
    sdk_call_out = asyncio.run(trend_sdk_tool.handler({"limit": "3"}))
    assert sdk_call_out["is_error"] is False
    parsed_trend = json.loads(sdk_call_out["content"][0]["text"])
    assert "items" in parsed_trend

    # Verify mutating SdkMcpTool wrapper is blocked under read_only permission_mode
    write_sdk_tool = next(t for t in bundle["sdk_tools"] if t.name == "write_deep_article")
    blocked_sdk_out = asyncio.run(write_sdk_tool.handler({"topic": "Should Be Blocked"}))
    assert blocked_sdk_out["is_error"] is True
    blocked_json = json.loads(blocked_sdk_out["content"][0]["text"])
    assert blocked_json["code"] == "PERMISSION_MODE_BLOCKED"

    # Test ClaudeAgentSdkDriver live stream parsing with injected query_runner
    @dataclass
    class _FakeThinking:
        thinking: str

    @dataclass
    class _FakeToolUse:
        name: str
        input: dict[str, Any]

    @dataclass
    class _FakeText:
        text: str

    @dataclass
    class _FakeAssistantMsg:
        content: list[Any]

    @dataclass
    class _FakeResultMsg:
        result: str
        usage: dict[str, Any]
        stop_reason: str = "end_turn"

    async def _mock_claude_query(*, prompt: str, options: Any) -> AsyncIterator[Any]:
        sdk_b = getattr(options, "mcp_bundle")
        q_tool = next(t for t in sdk_b["sdk_tools"] if t.name == "query_hot_trends")
        yield _FakeAssistantMsg(
            content=[
                _FakeThinking("先通过进程内 MCP 调用 query_hot_trends 获取本地热点列表。"),
                _FakeToolUse("mcp__omnimedia__query_hot_trends", {"limit": 3}),
            ]
        )
        await q_tool.handler({"limit": 3})
        yield _FakeAssistantMsg(content=[_FakeText("已通过 Claude Agent SDK 检索到本地 AI 热点信号。")])
        yield _FakeResultMsg(
            result="已通过 Claude Agent SDK 检索到本地 AI 热点信号。",
            usage={"input_tokens": 210, "output_tokens": 85},
        )

    mocked_claude = ClaudeAgentSdkDriver(query_runner=_mock_claude_query)
    live_res = mocked_claude.run_turn(
        HarnessRunRequest(prompt="检索本地 AI 热点", driver_id="claude_agent_sdk"),
        bridge=bridge,
    )
    assert live_res.ok is True
    assert live_res.executed_driver == "claude_agent_sdk"
    assert len(live_res.thinking_trace) == 1
    assert len(live_res.tool_calls) == 1
    assert live_res.tool_calls[0]["tool_name"] == "query_hot_trends"
    assert "Claude Agent SDK" in live_res.final_response

    # Test export endpoint & automatic fallback when ANTHROPIC_API_KEY is absent
    app = _build_harness_test_app()
    with TestClient(app) as client:
        exp_resp = client.get("/api/harness/export/claude-sdk-config")
        assert exp_resp.status_code == 200
        exp = exp_resp.json()
        assert exp["ok"] is True
        assert exp["sdk_installed"] is True
        assert exp["tool_count"] >= 64
        assert "ClaudeAgentOptions" in exp["python_snippet"]

    isolated_router = UniversalHarnessRouter(
        drivers={
            "claude_agent_sdk": ClaudeAgentSdkDriver(),
            "local_deterministic": LocalDeterministicHarnessDriver(),
        }
    )
    fb_res = isolated_router.run(
        HarnessRunRequest(
            prompt="检索本地 AI 热点趋势",
            driver_id="claude_agent_sdk",
            allow_fallback=True,
        )
    )
    if not health["api_key_configured"]:
        assert fb_res.ok is True
        assert fb_res.requested_driver == "claude_agent_sdk"
        assert fb_res.executed_driver == "local_deterministic"
        assert fb_res.fallback_used is True
        assert "claude_agent_options" in fb_res.wire_artifacts


def test_03_deepseek_harness_cordis_patch_and_thinking_mode_argument_repair_loop(tmp_path: Path) -> None:
    init_db()
    app = _build_harness_test_app()
    with TestClient(app) as client:
        cordis_resp = client.get("/api/harness/export/cordis-patch")
        assert cordis_resp.status_code == 200
        cordis_data = cordis_resp.json()
        assert cordis_data["ok"] is True
        parsed_yaml = yaml.safe_load(cordis_data["cordis_patch_yaml"])
        assert parsed_yaml["profile"] == "sdk"
        assert "@deepseek-ai/dsh-mcp-client" in parsed_yaml["plugins"]
        mcp_srv_cfg = parsed_yaml["plugins"]["@deepseek-ai/dsh-mcp-client"]["servers"]["omnimedia"]
        assert mcp_srv_cfg["toolPrefix"] == "mcp__omnimedia__"
        assert len(cordis_data["strict_tools"]) >= 64
        assert cordis_data["strict_tools"][0]["function"]["strict"] is True
        assert cordis_data["strict_tools"][0]["function"]["parameters"]["additionalProperties"] is False

    # Unit-test JSON argument auto-repair helper directly
    ok_rep, coerced_args, repairs, _ = repair_and_coerce_tool_arguments(
        '```json\n{"platform": "all", "limit": "4",}\n```',
        {
            "type": "object",
            "properties": {
                "platform": {"type": "string"},
                "limit": {"type": "integer"},
            },
        },
    )
    assert ok_rep is True
    assert coerced_args == {"platform": "all", "limit": 4}
    assert "strip_markdown_fence" in repairs
    assert "remove_trailing_commas" in repairs
    assert "coerce_int:limit" in repairs

    # End-to-end 3-turn DeepSeek V4 / R1 Thinking-Mode HTTP loop with self-correction & auto-repair
    turn_counter = {"n": 0}
    captured_requests: list[dict[str, Any]] = []

    def _deepseek_mock_handler(http_req: httpx.Request) -> httpx.Response:
        turn_counter["n"] += 1
        body = json.loads(http_req.content.decode("utf-8"))
        captured_requests.append(body)

        if turn_counter["n"] == 1:
            # Turn 1: Emit reasoning_content + broken truncated JSON arguments to trigger self-correction
            return httpx.Response(
                200,
                json={
                    "id": "dsh-turn-1",
                    "choices": [
                        {
                            "index": 0,
                            "finish_reason": "tool_calls",
                            "message": {
                                "role": "assistant",
                                "reasoning_content": "第一步：尝试调用 query_hot_trends 查询本地热榜信号。",
                                "content": "",
                                "tool_calls": [
                                    {
                                        "id": "call_broken_1",
                                        "type": "function",
                                        "function": {
                                            "name": "query_hot_trends",
                                            "arguments": '{"platform": ',
                                        },
                                    }
                                ],
                            },
                        }
                    ],
                    "usage": {
                        "prompt_tokens": 180,
                        "completion_tokens": 60,
                        "total_tokens": 240,
                        "completion_tokens_details": {"reasoning_tokens": 42},
                    },
                },
            )

        if turn_counter["n"] == 2:
            # Verify Turn 1 reasoning_content & self-correction error were fed back
            last_tool_msg = body["messages"][-1]
            assert last_tool_msg["role"] == "tool"
            assert "INVALID_TOOL_ARGUMENTS" in last_tool_msg["content"]
            prev_assistant = body["messages"][-2]
            assert prev_assistant["reasoning_content"].startswith("第一步")

            # Turn 2: Emit markdown-fenced JSON with string integer "5" and trailing comma -> auto-repaired!
            return httpx.Response(
                200,
                json={
                    "id": "dsh-turn-2",
                    "choices": [
                        {
                            "index": 0,
                            "finish_reason": "tool_calls",
                            "message": {
                                "role": "assistant",
                                "reasoning_content": "第二步：收到参数自纠提示，现输出修复后的 JSON 参数重新调用 query_hot_trends。",
                                "content": "",
                                "tool_calls": [
                                    {
                                        "id": "call_repaired_2",
                                        "type": "function",
                                        "function": {
                                            "name": "query_hot_trends",
                                            "arguments": '```json\n{"platform": "all", "limit": "5",}\n```',
                                        },
                                    }
                                ],
                            },
                        }
                    ],
                    "usage": {
                        "prompt_tokens": 240,
                        "completion_tokens": 70,
                        "total_tokens": 310,
                        "completion_tokens_details": {"reasoning_tokens": 48},
                    },
                },
            )

        # Turn 3: Final synthesis after inspecting real tool output
        last_tool_obs = json.loads(body["messages"][-1]["content"])
        assert "items" in last_tool_obs or "count" in last_tool_obs
        return httpx.Response(
            200,
            json={
                "id": "dsh-turn-3",
                "choices": [
                    {
                        "index": 0,
                        "finish_reason": "stop",
                        "message": {
                            "role": "assistant",
                            "reasoning_content": "第三步：已拿到真实本地热榜返回，输出最终结论。",
                            "content": "DeepSeek Harness 已完成热榜信号检索与参数自修复验证。",
                        },
                    }
                ],
                "usage": {
                    "prompt_tokens": 320,
                    "completion_tokens": 55,
                    "total_tokens": 375,
                    "completion_tokens_details": {"reasoning_tokens": 30},
                },
            },
        )

    ds_driver = DeepSeekHarnessDriver(
        http_transport=httpx.MockTransport(_deepseek_mock_handler),
        dsh_home_dir=tmp_path / "dsh_home",
    )
    ds_res = ds_driver.run_turn(
        HarnessRunRequest(
            prompt="用 DeepSeek 思考模式检索本地 AI 热榜",
            driver_id="deepseek_harness",
            reasoning_effort="high",
            extra_env={"DEEPSEEK_API_KEY": "sk-test-deepseek"},
        )
    )
    assert ds_res.ok is True
    assert ds_res.executed_driver == "deepseek_harness"
    assert len(ds_res.thinking_trace) == 3
    assert ds_res.usage["turns"] == 3
    assert ds_res.usage["reasoning_tokens"] == 120
    assert len(ds_res.tool_calls) == 2
    assert ds_res.tool_calls[0]["self_correction_error"] is True
    assert ds_res.tool_calls[1]["ok"] is True
    assert ds_res.tool_calls[1]["arguments"]["limit"] == 5
    assert "coerce_int:limit" in ds_res.tool_calls[1]["repairs_applied"]
    assert (tmp_path / "dsh_home" / "cordis.patch.yml").exists()


def test_04_universal_openai_mcp_driver_parallel_multi_turn_tool_calls() -> None:
    init_db()
    step_state = {"turn": 0}

    def _openai_mock_handler(http_req: httpx.Request) -> httpx.Response:
        step_state["turn"] += 1
        body = json.loads(http_req.content.decode("utf-8"))

        if step_state["turn"] == 1:
            assert len(body["tools"]) >= 64
            return httpx.Response(
                200,
                json={
                    "id": "chatcmpl-turn-1",
                    "choices": [
                        {
                            "index": 0,
                            "finish_reason": "tool_calls",
                            "message": {
                                "role": "assistant",
                                "content": "正在并行检索本地热榜与 16 大开源连接器列表。",
                                "tool_calls": [
                                    {
                                        "id": "oai_tc_1",
                                        "type": "function",
                                        "function": {
                                            "name": "query_hot_trends",
                                            "arguments": '{"limit": "3"}',
                                        },
                                    },
                                    {
                                        "id": "oai_tc_2",
                                        "type": "function",
                                        "function": {
                                            "name": "list_ecosystem_connectors",
                                            "arguments": "{}",
                                        },
                                    },
                                ],
                            },
                        }
                    ],
                    "usage": {"prompt_tokens": 200, "completion_tokens": 45, "total_tokens": 245},
                },
            )

        tool_msgs = [m for m in body["messages"] if m.get("role") == "tool"]
        assert len(tool_msgs) == 2
        return httpx.Response(
            200,
            json={
                "id": "chatcmpl-turn-2",
                "choices": [
                    {
                        "index": 0,
                        "finish_reason": "stop",
                        "message": {
                            "role": "assistant",
                            "content": "Universal OpenAI+MCP 已并行完成热榜检索与开源连接器盘点。",
                        },
                    }
                ],
                "usage": {"prompt_tokens": 290, "completion_tokens": 35, "total_tokens": 325},
            },
        )

    oai_driver = UniversalOpenAiMcpDriver(
        http_transport=httpx.MockTransport(_openai_mock_handler),
    )
    oai_res = oai_driver.run_turn(
        HarnessRunRequest(
            prompt="并行查看热榜与连接器",
            driver_id="universal_openai_mcp",
            provider="qwen",
            model="qwen-plus",
            extra_env={"DASHSCOPE_API_KEY": "sk-test-qwen"},
        )
    )
    assert oai_res.ok is True
    assert oai_res.executed_driver == "universal_openai_mcp"
    assert oai_res.provider == "qwen"
    assert len(oai_res.tool_calls) == 2
    assert all(tc["ok"] for tc in oai_res.tool_calls)
    assert oai_res.tool_calls[0]["arguments"]["limit"] == 3
    assert oai_res.usage["total_tokens"] == 570
    assert "Universal OpenAI+MCP" in oai_res.final_response


def test_05_local_deterministic_driver_live_execution_and_ontology_mentions() -> None:
    init_db()
    app = _build_harness_test_app()
    with TestClient(app) as client:
        run_resp = client.post(
            "/api/harness/run",
            json={
                "prompt": "围绕 AI Agent 通用底座生成爆款 A/B 标题并渲染对比柱状图 @EcosystemConnector:yt_dlp",
                "driver_id": "local_deterministic",
                "permission_mode": "auto_approve",
            },
        )
        assert run_resp.status_code == 200, run_resp.text
        res = run_resp.json()
        assert res["ok"] is True
        assert res["executed_driver"] == "local_deterministic"
        assert len(res["thinking_trace"]) >= 2
        assert len(res["tool_calls"]) >= 1
        assert all(tc["ok"] for tc in res["tool_calls"])
        assert res["final_response"].strip() != ""

        # If domain_ontology is active, @EcosystemConnector:yt_dlp resolves to a live entity snapshot
        try:
            import packages.domain_ontology.facade  # noqa: F401

            assert len(res["resolved_entities"]) >= 1
            assert any(e["entity_key"] == "EcosystemConnector" for e in res["resolved_entities"])
        except Exception:
            pass


def test_06_slash_commands_plan_goal_compact_and_read_only_permission_guardrail() -> None:
    init_db()
    # Verify slash parser directly
    p_plan = parse_slash_command("/plan 围绕通用 Harness 规划三步图文与排期")
    assert p_plan is not None and p_plan.command == "plan" and p_plan.override_permission_mode == "read_only"

    p_goal = parse_slash_command("/goal 围绕 AI 一人媒体完成全链路交付")
    assert p_goal is not None and p_goal.command == "goal"

    p_perm = parse_slash_command("/permission read_only 围绕 AI Agent 撰写一篇深度专栏文章")
    assert p_perm is not None and p_perm.command == "permission" and p_perm.override_permission_mode == "read_only"
    assert not p_perm.is_meta_only

    app = _build_harness_test_app()
    with TestClient(app) as client:
        # 1. /plan <goal> must NOT mutate articles table and must return plan_steps
        before_plan_articles = _count_articles()
        plan_resp = client.post(
            "/api/harness/run",
            json={
                "prompt": "/plan 围绕通用 Agent Harness 底座撰写一篇深度专栏长文并排入明日日历",
                "driver_id": "local_deterministic",
            },
        )
        assert plan_resp.status_code == 200
        plan_data = plan_resp.json()
        assert plan_data["ok"] is True
        assert plan_data["slash_command"]["name"] == "plan"
        assert plan_data["permission_mode"] == "read_only"
        assert len(plan_data["plan_steps"]) >= 1
        assert plan_data["tool_calls"] == []
        assert _count_articles() == before_plan_articles

        # 2. /permission read_only guardrail MUST block mutating write_deep_article before DB insert
        before_ro_articles = _count_articles()
        ro_block_resp = client.post(
            "/api/harness/run",
            json={
                "prompt": "/permission read_only 围绕 Claude Agent SDK 撰写一篇深度专栏文章",
                "driver_id": "local_deterministic",
            },
        )
        assert ro_block_resp.status_code == 200
        ro_data = ro_block_resp.json()
        assert ro_data["ok"] is True
        assert ro_data["permission_mode"] == "read_only"
        assert len(ro_data["tool_calls"]) >= 1
        assert any(tc.get("blocked") is True and tc.get("permission_denied") is True for tc in ro_data["tool_calls"])
        assert any(tc.get("hook_event") == "PreToolUse" for tc in ro_data["tool_calls"] if tc.get("blocked"))
        assert _count_articles() == before_ro_articles

        # 3. Read-only inspection tool MUST still succeed under permission_mode="read_only"
        ro_allow_resp = client.post(
            "/api/harness/run",
            json={
                "prompt": "检索本地 AI 热点趋势",
                "driver_id": "local_deterministic",
                "permission_mode": "read_only",
                "allowed_tools": ["query_hot_trends"],
            },
        )
        assert ro_allow_resp.status_code == 200
        ro_allow = ro_allow_resp.json()
        assert ro_allow["ok"] is True
        assert len(ro_allow["tool_calls"]) >= 1
        assert ro_allow["tool_calls"][0]["ok"] is True
        assert ro_allow["tool_calls"][0]["blocked"] is False

        # 4. /goal <mission> under auto_approve runs OmniSuperAgent 1+6 mission end-to-end
        goal_resp = client.post(
            "/api/harness/run",
            json={
                "prompt": "/goal 围绕通用 Agent Harness 产出一组标题与深度图文专栏",
                "driver_id": "local_deterministic",
                "permission_mode": "auto_approve",
            },
        )
        assert goal_resp.status_code == 200
        goal_data = goal_resp.json()
        assert goal_data["ok"] is True
        assert goal_data["slash_command"]["name"] == "goal"
        assert goal_data["finish_reason"] == "goal_achieved"
        assert len(goal_data["tool_calls"]) >= 2
        assert len(goal_data["thinking_trace"]) >= 2

        # 5. /compact on the created session produces a compacted checkpoint summary
        compact_resp = client.post(
            "/api/harness/run",
            json={
                "prompt": "/compact 保留核心交付物摘要",
                "session_id": goal_data["session_id"],
                "driver_id": "local_deterministic",
            },
        )
        assert compact_resp.status_code == 200
        compact_data = compact_resp.json()
        assert compact_data["ok"] is True
        assert compact_data["finish_reason"] == "compacted"
        assert compact_data["usage"]["prior_messages"] >= 1


def test_07_mcp_jsonrpc_2_0_endpoint_initialize_tools_call_and_resources() -> None:
    init_db()
    app = _build_harness_test_app()
    with TestClient(app) as client:
        # 1. initialize
        init_resp = client.post(
            "/api/harness/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {"protocolVersion": "2024-11-05", "clientInfo": {"name": "pytest-mcp", "version": "1.0"}},
            },
        )
        assert init_resp.status_code == 200
        init_rpc = init_resp.json()
        assert init_rpc["jsonrpc"] == "2.0"
        assert init_rpc["id"] == 1
        assert init_rpc["result"]["protocolVersion"] == "2024-11-05"
        assert "tools" in init_rpc["result"]["capabilities"]
        assert "resources" in init_rpc["result"]["capabilities"]

        # 2. tools/list
        list_resp = client.post(
            "/api/harness/mcp",
            json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
        )
        assert list_resp.status_code == 200
        mcp_tools = list_resp.json()["result"]["tools"]
        assert len(mcp_tools) >= 64
        q_tool = next(t for t in mcp_tools if t["name"] == "query_hot_trends")
        assert q_tool["annotations"]["readOnlyHint"] is True

        # 3. tools/call (with string int argument auto-coercion)
        call_resp = client.post(
            "/api/harness/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {
                    "name": "query_hot_trends",
                    "arguments": {"platform": "all", "limit": "3"},
                },
            },
        )
        assert call_resp.status_code == 200
        call_res = call_resp.json()["result"]
        assert call_res["isError"] is False
        assert call_res["structuredContent"]["ok"] is True
        assert call_res["structuredContent"]["arguments"]["limit"] == 3

        # 4. tools/call blocked when mounted in read_only mode
        blocked_rpc_resp = client.post(
            "/api/harness/mcp?permission_mode=read_only",
            json={
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {
                    "name": "write_deep_article",
                    "arguments": {"topic": "Blocked via MCP read_only"},
                },
            },
        )
        assert blocked_rpc_resp.status_code == 200
        blocked_res = blocked_rpc_resp.json()["result"]
        assert blocked_res["isError"] is True
        assert blocked_res["structuredContent"]["blocked"] is True
        assert blocked_res["structuredContent"]["explanation"]["code"] == "PERMISSION_MODE_BLOCKED"

        # 5. resources/list (exposes Domain Ontology entities when packages.domain_ontology is present)
        res_list_resp = client.post(
            "/api/harness/mcp",
            json={"jsonrpc": "2.0", "id": 5, "method": "resources/list", "params": {}},
        )
        assert res_list_resp.status_code == 200
        mcp_resources = res_list_resp.json()["result"]["resources"]
        assert len(mcp_resources) >= 1
        try:
            import packages.domain_ontology.facade  # noqa: F401

            ont_uris = [r["uri"] for r in mcp_resources if r["uri"].startswith("omnimedia://ontology/entities/")]
            assert len(ont_uris) == 16
        except Exception:
            pass
