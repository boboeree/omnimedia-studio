/**
 * View 08: 模型路由、经历库与架构全景
 * LLM / TTS / Image / Stock API Keys | Blogger Persona & Real-Experience Notes | 15+ OSS Matrix Table.
 */

import { api } from '../api.js';
import { asList } from '../store.js';
import { esc, safeUrl, toast, renderEmpty, renderLoading } from '../ui.js';

let root = null;

export async function mount(container) {
  root = container;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">08 · Routing, Persona & Open-Source Blueprint</div>
        <h1>模型路由、经历库与架构全景</h1>
        <p class="view-lead">统一管理 OpenAI/DeepSeek/Gemini/Qwen 兼容模型路由、TTS/文生图/素材库 API Key、博主真实人设与一手经历库（用于去 AI 味防同质化），并查看 15+ 开源架构融合选型矩阵。</p>
      </div>
    </div>

    <div class="grid-2 mb-md">
      <!-- LLM / TTS / Image / Stock Keys -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">模型路由与外部 API Key</h2>
          <span class="badge">密钥自动脱敏回显</span>
        </div>
        <form id="set-keys-form" class="stack-sm">
          <div class="field">
            <label class="field-label">LLM Base URL（兼容 OpenAI 格式）</label>
            <input id="set-llm-base" class="input input-sm" name="llm_base_url" placeholder="https://api.deepseek.com/v1" />
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="field-label">LLM 模型名</label>
              <input id="set-llm-model" class="input input-sm" name="llm_model" placeholder="deepseek-chat / gpt-4o-mini" />
            </div>
            <div class="field">
              <label class="field-label">LLM API Key</label>
              <input id="set-llm-key" class="input input-sm" type="password" name="llm_api_key" placeholder="sk-...（留空不修改）" />
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="field-label">TTS API Key（CosyVoice/OpenAI）</label>
              <input id="set-tts-key" class="input input-sm" type="password" name="tts_api_key" placeholder="可选，默认使用免费 edge-tts" />
            </div>
            <div class="field">
              <label class="field-label">文生图 API Key（SiliconFlow/OpenAI）</label>
              <input id="set-img-key" class="input input-sm" type="password" name="image_api_key" placeholder="可选，默认高清 Pillow 信息卡" />
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="field-label">Pexels Stock API Key</label>
              <input id="set-pexels-key" class="input input-sm" type="password" name="pexels_api_key" placeholder="可选，视频 B-Roll 检索" />
            </div>
            <div class="field">
              <label class="field-label">Pixabay Stock API Key</label>
              <input id="set-pixabay-key" class="input input-sm" type="password" name="pixabay_api_key" placeholder="可选" />
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="field-label">公众号 AppID</label>
              <input id="set-wx-appid" class="input input-sm" name="wechat_appid" placeholder="wx..." />
            </div>
            <div class="field">
              <label class="field-label">公众号 AppSecret</label>
              <input id="set-wx-secret" class="input input-sm" type="password" name="wechat_secret" placeholder="留空不修改" />
            </div>
          </div>
          <div class="row-end mt-sm">
            <button class="btn btn-primary btn-sm" type="submit">保存模型路由与密钥</button>
          </div>
        </form>
      </div>

      <!-- Blogger Persona & Real-Experience Notes -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">博主真实人设与一手经历库</h2>
          <span class="badge badge-ok">去 AI 味注入源</span>
        </div>
        <form id="set-persona-form" class="stack-sm">
          <div class="grid-2">
            <div class="field">
              <label class="field-label">博主昵称 / 专栏名</label>
              <input id="per-name" class="input input-sm" placeholder="例如：声浪观察室" />
            </div>
            <div class="field">
              <label class="field-label">语言调性 / 风格定位</label>
              <input id="per-tone" class="input input-sm" placeholder="犀利、克制、重算账与实证" />
            </div>
          </div>
          <div class="field">
            <label class="field-label">目标读者画像</label>
            <input id="per-audience" class="input input-sm" placeholder="关注 AI 落地的一线产品经理、独立开发者与创作者" />
          </div>
          <div class="field">
            <label class="field-label">签名观点 / 禁用套话</label>
            <input id="per-signature" class="input input-sm" placeholder="例如：先算成本账，再谈颠覆性；禁用“赋能/抓手/综上所述”" />
          </div>
          <div class="field">
            <label class="field-label">真实踩坑与一手经历备忘录（每条一行）</label>
            <textarea id="per-notes" class="textarea" style="min-height:132px;" placeholder="2026-10 实测把周报从 4 小时压缩到 18 分钟&#10;踩坑：盲目上大参数模型反而让批处理超时率升到 12%..."></textarea>
          </div>
          <div class="row-end mt-sm">
            <button class="btn btn-ok btn-sm" type="submit">保存人设与经历库</button>
          </div>
        </form>
      </div>
    </div>

    <!-- 15+ Open-Source Architecture Matrix -->
    <div class="panel stack-sm">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">15+ 开源架构选型与能力复用全景矩阵</h2>
          <p class="panel-sub">完整开源致谢见仓库根目录 <code>THIRD_PARTY_NOTICES.md</code> 与 <code>docs/OPEN_SOURCE_RESEARCH_AND_ARCHITECTURE.md</code>。</p>
        </div>
        <span id="oss-count-badge" class="badge badge-mono">0</span>
      </div>
      <div id="oss-matrix-box">${renderLoading('加载开源架构矩阵...')}</div>
    </div>
  `;

  root.querySelector('#set-keys-form').addEventListener('submit', handleSaveKeys);
  root.querySelector('#set-persona-form').addEventListener('submit', handleSavePersona);

  await Promise.all([loadSettings(), loadPersona(), loadOssMatrix()]);
}

export async function onActivate() {
  await Promise.all([loadSettings(), loadPersona()]);
}

async function loadSettings() {
  try {
    const res = await api.system.getSettings();
    const s = res.settings || res || {};
    const map = {
      '#set-llm-base': s.llm_base_url,
      '#set-llm-model': s.llm_model,
      '#set-wx-appid': s.wechat_appid,
    };
    Object.entries(map).forEach(([sel, val]) => {
      if (val !== undefined && val !== null) root.querySelector(sel).value = String(val);
    });
    // show placeholders if secrets already saved
    ['#set-llm-key', '#set-tts-key', '#set-img-key', '#set-pexels-key', '#set-pixabay-key', '#set-wx-secret'].forEach((sel) => {
      const el = root.querySelector(sel);
      const k = el.name;
      if (s[k] && String(s[k]).includes('*')) {
        el.placeholder = `已配置 (${s[k]})，留空保持不变`;
      }
    });
  } catch (err) {
    toast(`读取设置失败: ${err.message}`, 'error');
  }
}

async function handleSaveKeys(e) {
  e.preventDefault();
  const payload = {};
  e.target.querySelectorAll('input').forEach((inp) => {
    const v = inp.value.trim();
    if (inp.type === 'password') {
      if (v) payload[inp.name] = v;
    } else {
      payload[inp.name] = v;
    }
  });
  try {
    await api.system.saveSettings(payload);
    toast('模型路由与密钥已保存', 'ok');
    e.target.querySelectorAll('input[type="password"]').forEach((i) => { i.value = ''; });
    await loadSettings();
  } catch (err) {
    toast(`保存设置失败: ${err.message}`, 'error');
  }
}

async function loadPersona() {
  try {
    const res = await api.system.getPersona();
    const p = res.persona || res || {};
    root.querySelector('#per-name').value = p.name || '';
    root.querySelector('#per-tone').value = p.tone || '';
    root.querySelector('#per-audience').value = p.audience || '';
    root.querySelector('#per-signature').value = p.signature_view || p.signature || '';
    const notes = p.experience_notes || p.experiences || [];
    root.querySelector('#per-notes').value = Array.isArray(notes) ? notes.join('\n') : String(notes || '');
  } catch {
    // ignore if empty
  }
}

async function handleSavePersona(e) {
  e.preventDefault();
  const notes = root.querySelector('#per-notes').value.split('\n').map((s) => s.trim()).filter(Boolean);
  try {
    await api.system.savePersona({
      name: root.querySelector('#per-name').value.trim(),
      tone: root.querySelector('#per-tone').value.trim(),
      audience: root.querySelector('#per-audience').value.trim(),
      signature_view: root.querySelector('#per-signature').value.trim(),
      experience_notes: notes,
    });
    toast('博主真实人设与经历库已更新', 'ok');
  } catch (err) {
    toast(`保存人设失败: ${err.message}`, 'error');
  }
}

async function loadOssMatrix() {
  const box = root.querySelector('#oss-matrix-box');
  try {
    const res = await api.system.ossMatrix();
    const rows = asList(res, ['matrix', 'projects', 'items', 'data']);
    root.querySelector('#oss-count-badge').textContent = `${rows.length} 个项目`;
    if (!rows.length) {
      box.innerHTML = renderEmpty('暂无开源矩阵数据');
      return;
    }
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>项目名称</th>
              <th>分类 / 环节</th>
              <th>协议</th>
              <th>借鉴 / 集成方式</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r, i) => `
              <tr>
                <td class="mono muted">${i + 1}</td>
                <td>
                  ${r.url || r.repo ? `<a href="${safeUrl(r.url || `https://github.com/${r.repo}`)}" target="_blank" rel="noopener noreferrer"><strong>${esc(r.project || r.name || r.repo)}</strong></a>` : `<strong>${esc(r.project || r.name)}</strong>`}
                </td>
                <td><span class="badge">${esc(r.track || r.layer || r.category || r.module || '—')}</span></td>
                <td class="mono small">${esc(r.license || 'MIT')}</td>
                <td class="small muted">${esc(r.adoption || r.role || r.note || r.description || '')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  } catch (err) {
    box.innerHTML = renderEmpty('加载开源矩阵失败', err.message);
  }
}
