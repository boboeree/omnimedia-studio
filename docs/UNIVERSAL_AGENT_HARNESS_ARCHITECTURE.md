# OmniMedia Studio · Universal Agent Harness Architecture (`packages/agent_harness`)

> **Core Formula**: `Agent = Model + Harness` & `Everything is a Plugin`  
> **Write Once, Run on Any Harness**: 64+ Atomic Studio Capabilities & 6-Domain / 16-Entity Live Ontology Instances bridged across **Anthropic Claude Agent SDK**, **DeepSeek Harness (`dsh`)**, **Universal OpenAI-Compatible + MCP Runtime**, and **Local Deterministic Ontology Planner**.

---

## 1. Architectural Topology

```mermaid
flowchart TD
    UI["AiCopilotDrawer (Cmd+J) / AgentStudioPage / External MCP Clients"] --> API["FastAPI /api/harness/* & /api/agent/chat"]
    API --> Router["UniversalHarnessRouter (packages/agent_harness/router.py)"]

    Router --> Slash["Slash Protocol Parser (/plan /goal /compact /permission /driver)"]
    Router --> Ont["Lazy Domain Ontology Resolver (@EntityKey:ID & @EntityKey:latest)"]

    Router --> D1["ClaudeAgentSdkDriver (claude_agent_sdk v0.2.205)"]
    Router --> D2["DeepSeekHarnessDriver (dsh Cordis DI + V4/R1 Thinking Loop)"]
    Router --> D3["UniversalOpenAiMcpDriver (OpenAI / Qwen / GLM / Kimi / Gemini / Ollama)"]
    Router --> D4["LocalDeterministicHarnessDriver (Zero-Key DAG + 1+6 OmniSuperAgent)"]

    D1 --> Bridge["UnifiedToolBridge (PreToolUse Guardrail + JSON Argument Auto-Repair)"]
    D2 --> Bridge
    D3 --> Bridge
    D4 --> Bridge
    API -- "POST /api/harness/mcp (JSON-RPC 2.0)" --> Bridge

    Bridge --> Registry["packages.agent_runtime (64+ Atomic Studio Tools)"]
    Bridge --> Resources["packages.domain_ontology (6 Domains · 16 Entities · Live SQLite Rows)"]
```

---

## 2. Four Pluggable Harness Drivers Comparison Matrix

| Architectural Dimension | `claude_agent_sdk` (Anthropic) | `deepseek_harness` (DeepSeek `dsh`) | `universal_openai_mcp` (Multi-Cloud & Ollama) | `local_deterministic` (Built-in Offline) |
| :--- | :--- | :--- | :--- | :--- |
| **Paradigm** | Official Python SDK + In-Process MCP Server + `HookMatcher` | Cordis Everything-is-a-Plugin DI (`cordis.patch.yml`) + Native Thinking Tool Loop | Vendor-Neutral OpenAI Chat Completions + Streamable HTTP MCP | Zero-Key Deterministic Intent DAG + 1+6 `OmniSuperAgent` |
| **Tool Wire Protocol** | `@tool` + `create_sdk_mcp_server("omnimedia", "4.2.0")` -> `mcp__omnimedia__*` | `@deepseek-ai/dsh-mcp-client` + DeepSeek V4 `strict: true` JSON Schema | Standard Function-Calling `tools` JSON Schema + `/api/harness/mcp` | Direct Python `invoke_tool_direct` via `UnifiedToolBridge` |
| **Thinking Trace** | `ThinkingBlock` + `effort` (`low`..`max`) token budget | Multi-turn `reasoning_content` & `<think>` extraction + preservation | Optional `reasoning_content` / `<think>` + parallel turn trace | Step-by-step Ontology resolution, DAG plan & execution telemetry |
| **Argument Self-Healing** | SDK JSON Schema validation + `UnifiedToolBridge` coercion | Markdown fence stripping, int/bool/float coercion & `role: "tool"` self-correction | Markdown fence stripping, int/bool/float coercion & `role: "tool"` self-correction | Schema default hydration + `@Entity:ID` context auto-binding |
| **Permission Guardrails** | `ClaudeAgentOptions.hooks["PreToolUse"]` + `UnifiedToolBridge` | `@deepseek-ai/dsh-permission-guard` + `UnifiedToolBridge` | `UnifiedToolBridge` `PreToolUse` interceptor | `UnifiedToolBridge` `PreToolUse` interceptor |
| **Zero-Key Offline Mode** | Seamless auto-fallback to `local_deterministic` preserving `ClaudeAgentOptions` wire config | Seamless auto-fallback to `local_deterministic` preserving `cordis.patch.yml` | Native local **Ollama (`127.0.0.1:11434`)** zero-cloud-key execution | **100% Zero-Key Offline Execution** across all 15 studios |

---

## 3. `UnifiedToolBridge` — 4 Wire Exports from One Registry

`packages/agent_harness/tool_bridge.py` wraps `packages.agent_runtime.facade.list_registered_tools(include_schema=True)` without duplicating a single tool definition:

1. **Claude Agent SDK In-Process MCP Server (`export_claude_sdk_mcp_bundle`)**:
   - Dynamically wraps every registered tool with `claude_agent_sdk.tool` and mounts `create_sdk_mcp_server(name="omnimedia", version="4.2.0", tools=...)`.
   - Exposes `allowed_tools = ["mcp__omnimedia__<tool>", ...]` and serializable `ClaudeAgentOptions`.
2. **DeepSeek Harness (`dsh`) Cordis Plugin Patch (`export_deepseek_cordis_bundle`)**:
   - Emits `data/dsh_home/cordis.patch.yml` configuring `@deepseek-ai/dsh-model-deepseek`, `@deepseek-ai/dsh-mcp-client`, `@deepseek-ai/dsh-permission-guard`, and `@deepseek-ai/dsh-slash-commands`.
   - Emits DeepSeek V4 `strict: true` function schemas (`additionalProperties: false`).
3. **OpenAI / LiteLLM / Ollama Function-Calling Schema (`export_openai_function_tools`)**:
   - Compatible with OpenAI, DashScope (Qwen), Zhipu (GLM), Moonshot (Kimi), Gemini OpenAI-compat, SiliconFlow, and local Ollama.
4. **Standard MCP (`2024-11-05`) JSON-RPC 2.0 Dispatcher (`handle_mcp_jsonrpc`)**:
   - Implements `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, and `prompts/list`.
   - Dynamically exposes all **16 Domain Ontology Entity Models** as `omnimedia://ontology/entities/<EntityKey>` MCP resources.

---

## 4. `PreToolUse` Permission Modes & Cross-Driver Slash Commands

### Permission Modes (`HarnessPermissionMode`)
- `read_only`: Allows pure inspection/query/validation tools (`query_hot_trends`, `list_and_inspect_articles`, `inspect_omnicut_timeline`, `query_entity_instances`, etc.); blocks all mutating database/media/publishing tools **before execution** with structured `PERMISSION_MODE_BLOCKED` remediation metadata.
- `workspace_write`: Allows all local SQLite & media creation tools across the 15 studios; gates live external platform account pushes.
- `auto_approve`: Executes all 64+ registered platform tools and 1+6 Super Agent missions without friction.

### Built-In Slash Commands
- `/plan <goal>`: Enforces `read_only` mode and builds a multi-step atomic tool DAG + `@Entity:ID` impact preview without mutating SQLite or media files.
- `/goal <mission>`: Elevates reasoning effort and turn budget; executes end-to-end 1+6 `OmniSuperAgent` cross-studio mission on `local_deterministic`.
- `/compact [focus]`: Compresses active session conversation history and tool run logs into a structured checkpoint summary.
- `/permission <read_only|workspace_write|auto_approve> [prompt]`: Updates active `PreToolUse` guardrail mode (globally or inline for a single prompt).
- `/driver <auto|claude_agent_sdk|deepseek_harness|universal_openai_mcp|local_deterministic> [prompt]`: Hot-swaps the underlying Agent Harness runtime driver.

---

## 5. FastAPI Endpoints (`/api/harness/*`)

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/harness/architecture` | Full 4-driver architecture status, health probes, tool bridge counts, slash specs & comparison matrix |
| `GET /api/harness/drivers` | Live `probe_health()` status and capabilities for all 4 pluggable harness drivers |
| `POST /api/harness/config` | Persist default `driver_id`, `permission_mode`, `reasoning_effort`, `provider`, and `model` in SQLite `settings` |
| `POST /api/harness/run` | Execute a `HarnessRunRequest` across any driver with `@Entity:ID` resolution & automatic offline fallback |
| `POST /api/harness/mcp` | Standard MCP (`2024-11-05`) JSON-RPC 2.0 Streamable HTTP endpoint for Claude Code, `dsh`, Cursor & Dify |
| `GET /api/harness/export/cordis-patch` | Download DeepSeek Harness `cordis.patch.yml` & `dsh --profile sdk` launch snippet |
| `GET /api/harness/export/claude-sdk-config` | Download Claude Agent SDK `ClaudeAgentOptions` config & Python integration snippet |
