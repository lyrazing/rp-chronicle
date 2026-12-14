import { dbAPI } from './db.js';
import {
  uid,
  formatShortDate,
  computeLineDiff,
  checkConsistency,
  assembleContext,
  streamLLM,
  syncLightweightCount,
  buildStateDocMarkdown,
  runAtomicArchive,
  buildMigrationPackage,
  parseImportedChronicle,
  parseThreePartArchive,
  parseImportedWorldbook
} from './engine.js';

const APP = {
  settings: null,
  stories: [],
  currentStoryId: null,
  bundle: null,
  drawerTab: 'docs',
  docFilter: 'all',
  docQuery: '',
  settingsTab: 'model',
  isStreaming: false,
  abortController: null
};

function setStreamingUI(active) {
  APP.isStreaming = active;
  const btn = $('#btn-send');
  if (!btn) return;
  btn.disabled = false;
  if (active) {
    btn.textContent = '停止';
    btn.style.background = 'var(--danger)';
  } else {
    btn.textContent = '发送';
    btn.style.background = 'var(--accent)';
    APP.abortController = null;
  }
}

const $ = (sel) => document.querySelector(sel);

function esc(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInlineMd(escapedLine) {
  return escapedLine
    .replace(/`([^`\n]+)`/g, '<span class="rp-action">$1</span>')
    .replace(/\*\*\s*([^*\n]+?)\s*\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
}

function renderRichMarkdown(text = '') {
  const lines = esc(text).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let quoteBuf = [];

  const flushQuote = () => {
    if (!quoteBuf.length) return;
    const inner = quoteBuf
      .map((l) => (l === '' ? '<div class="rp-quote-gap"></div>' : `<div>${formatInlineMd(l)}</div>`))
      .join('');
    out.push(`<blockquote class="rp-quote">${inner}</blockquote>`);
    quoteBuf = [];
  };

  for (const rawLine of lines) {
    const qMatch = rawLine.match(/^&gt;\s?(.*)$/);
    if (qMatch) {
      quoteBuf.push(qMatch[1]);
    } else {
      flushQuote();
      if (rawLine.trim() === '') {
        out.push('<div class="rp-para-gap"></div>');
      } else {
        out.push(`<div class="rp-line">${formatInlineMd(rawLine)}</div>`);
      }
    }
  }
  flushQuote();
  return out.join('');
}

function showToast(msg, ms = 2400) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), ms);
}

function openSheet(id) {
  const el = $(`#${id}`);
  el.classList.remove('hidden');
  el.setAttribute('aria-hidden', 'false');
}

function closeSheet(id) {
  const el = $(`#${id}`);
  el.classList.add('hidden');
  el.setAttribute('aria-hidden', 'true');
}

function openDialog(title, html, onMount) {
  $('#dialog-title').textContent = title;
  $('#dialog-body').innerHTML = html;
  $('#dialog-modal').classList.remove('hidden');
  $('#dialog-modal').setAttribute('aria-hidden', 'false');
  if (onMount) onMount($('#dialog-body'));
}

function closeDialog() {
  $('#dialog-modal').classList.add('hidden');
  $('#dialog-modal').setAttribute('aria-hidden', 'true');
}

async function loadStoryBundle(storyId) {
  const story = await dbAPI.getById('stories', storyId);
  const state = (await dbAPI.getById('states', storyId)) || {
    storyId,
    currentTime: '未设定时间',
    currentLocation: '未设定地点',
    entryAnchor: '尚未设置切入锚点',
    activeCharacters: '',
    offscreenMovements: '',
    unfinishedEvents: '',
    updatedAt: new Date().toISOString()
  };
  const [chapters, documents, worldbooks, firewallItems, microObjects, foreshadowings, messages] = await Promise.all([
    dbAPI.getByStory('chapters', storyId),
    dbAPI.getGlobalAndStory('documents', storyId),
    dbAPI.getGlobalAndStory('worldbooks', storyId),
    dbAPI.getByStory('firewall', storyId),
    dbAPI.getByStory('micro_objects', storyId),
    dbAPI.getByStory('foreshadowings', storyId),
    dbAPI.getByStory('messages', storyId)
  ]);

  chapters.sort((a, b) => a.startTurn - b.startTurn);
  messages.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  documents.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  APP.currentStoryId = storyId;
  APP.bundle = { story, state, chapters, documents, worldbooks, firewallItems, microObjects, foreshadowings, messages };
  localStorage.setItem('rp_last_story_id', storyId);
  renderAll();
}

function renderAll() {
  renderHeaderAndRibbon();
  renderChat();
  renderBookshelf();
  if (!$('#drawer-modal').classList.contains('hidden')) renderDrawer();
}

function renderHeaderAndRibbon() {
  const { story, state, chapters } = APP.bundle;
  const unarchived = Math.max(0, story.totalValidTurns - story.lastArchivedTurn);
  const health = checkConsistency(story, state, chapters);

  $('#current-story-title').textContent = story.title;
  $('#current-story-subtitle').textContent = `有效第 ${story.totalValidTurns} 轮 · 未归档 ${unarchived}/30`;

  const badge = $('#consistency-badge');
  const dot = $('.ribbon-dot');
  if (!health.ok) {
    badge.className = 'badge badge-danger';
    badge.textContent = `异常 (${health.issues.length})`;
    dot.classList.add('desync');
  } else if (unarchived >= 25) {
    badge.className = 'badge badge-warn';
    badge.textContent = '即将归档';
    dot.classList.remove('desync');
  } else {
    badge.className = 'badge badge-ok';
    badge.textContent = '状态同步';
    dot.classList.remove('desync');
  }

  $('#ribbon-summary').textContent = `${state.currentTime} · ${state.currentLocation}`;
  $('#rd-time').textContent = state.currentTime || '-';
  $('#rd-location').textContent = state.currentLocation || '-';
  $('#rd-turns').textContent = `累计 ${story.totalValidTurns} 轮（窗口起于第 ${story.windowStartTurn || 1} 轮）`;
  $('#rd-archive').textContent = `已归档至第 ${story.lastArchivedTurn} 轮（未归档 ${unarchived}）`;
  $('#rd-anchor').textContent = state.entryAnchor || '-';

  const alertEl = $('#ribbon-desync-alert');
  if (!health.ok) {
    alertEl.classList.remove('hidden');
    $('#desync-message').textContent = health.issues[0];
  } else {
    alertEl.classList.add('hidden');
  }

  const pLabel = APP.settings.provider === 'mock'
    ? 'Mock 模拟器'
    : APP.settings.provider === 'gemini'
      ? `Gemini · ${APP.settings.geminiModel}`
      : `OpenAI · ${APP.settings.openaiModel}`;
  $('#provider-pill').textContent = pLabel;
}

function renderChat() {
  const feed = $('#chat-feed');
  const { messages } = APP.bundle;
  feed.innerHTML = '';

  for (const m of messages) {
    const row = document.createElement('div');
    row.className = `msg-row ${m.role}${m.isValidRp === false ? ' excluded' : ''}`;
    row.dataset.id = m.id;

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.innerHTML = renderRichMarkdown(m.content);
    row.appendChild(bubble);

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    const turnTag = m.isValidRp === false ? '已排除计数/记忆' : (m.turnNumber ? `第 ${m.turnNumber} 轮` : '系统');
    meta.innerHTML = `<span>${turnTag}</span>`;

    if (m.role !== 'system') {
      const btnEdit = document.createElement('button');
      btnEdit.className = 'msg-action';
      btnEdit.textContent = '编辑';
      btnEdit.onclick = () => openEditMessageDialog(m);
      meta.appendChild(btnEdit);

      const btnToggle = document.createElement('button');
      btnToggle.className = 'msg-action';
      btnToggle.textContent = m.isValidRp === false ? '恢复计入' : '排除计数';
      btnToggle.onclick = () => toggleMessageExcluded(m);
      meta.appendChild(btnToggle);
    }

    if (m.role === 'assistant') {
      if (m.swipes && m.swipes.length > 1) {
        const swipeBtn = document.createElement('button');
        swipeBtn.className = 'msg-action';
        swipeBtn.textContent = `◀ ${(m.swipeIndex || 0) + 1}/${m.swipes.length} ▶`;
        swipeBtn.onclick = async () => {
          m.swipeIndex = ((m.swipeIndex || 0) + 1) % m.swipes.length;
          m.content = m.swipes[m.swipeIndex];
          await dbAPI.put('messages', m);
          renderChat();
        };
        meta.appendChild(swipeBtn);
      }

      const btnRegen = document.createElement('button');
      btnRegen.className = 'msg-action';
      btnRegen.textContent = '重生成';
      btnRegen.onclick = () => regenerateMessage(m);
      meta.appendChild(btnRegen);

      if (m.ledger) {
        const btnLedger = document.createElement('button');
        btnLedger.className = 'msg-action';
        btnLedger.textContent = '请求账本';
        btnLedger.onclick = () => openLedgerDialog(m.ledger);
        meta.appendChild(btnLedger);
      }
    }

    row.appendChild(meta);
    feed.appendChild(row);
  }
  feed.scrollTop = feed.scrollHeight;
}

function openLedgerDialog(ledger) {
  openDialog('本轮请求账本（记忆与缓存透视）', `
    <div class="doc-card" style="cursor:default;margin-bottom:10px;">
      <div class="doc-card-tags">
        <span class="tag tag-accent">${esc(ledger.provider)}</span>
        <span class="tag">静态前缀 ${ledger.staticPrefixChars} 字（吃缓存）</span>
        <span class="tag">动态尾部 ${ledger.dynamicTailChars} 字</span>
      </div>
      <p><strong>历史窗口：</strong>${esc(ledger.windowRange)}</p>
      <p><strong>信息防火墙：</strong>已物理屏蔽 ${ledger.blockedSecretsCount || 0} 条玩家未公开秘密</p>
    </div>
    <div class="form-group">
      <label>本轮命中世界书</label>
      <div class="code-block">${ledger.hitWorldbooks?.length ? esc(ledger.hitWorldbooks.join('\n')) : '（本轮未命中条件世界书）'}</div>
    </div>
    <div class="form-group">
      <label>本轮激活的 v3 规范（常驻 + 场景触发）</label>
      <div class="code-block">${ledger.activeResources?.length ? esc(ledger.activeResources.join('\n')) : '（无）'}</div>
    </div>
  `);
}

function openEditMessageDialog(msg) {
  openDialog('编辑消息内容', `
    <div class="form-group">
      <label>消息正文</label>
      <textarea id="edit-msg-text" class="textarea" style="min-height:180px;">${esc(msg.content)}</textarea>
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn-secondary" id="btn-del-msg">删除此条</button>
      <button class="btn-primary" id="btn-save-msg">保存修改</button>
    </div>
  `, (body) => {
    body.querySelector('#btn-save-msg').onclick = async () => {
      msg.content = body.querySelector('#edit-msg-text').value;
      await dbAPI.put('messages', msg);
      closeDialog();
      await loadStoryBundle(APP.currentStoryId);
      showToast('已更新消息');
    };
    body.querySelector('#btn-del-msg').onclick = async () => {
      await dbAPI.remove('messages', msg.id);
      closeDialog();
      await loadStoryBundle(APP.currentStoryId);
      showToast('已删除消息');
    };
  });
}

async function toggleMessageExcluded(msg) {
  msg.isValidRp = msg.isValidRp === false ? true : false;
  await dbAPI.put('messages', msg);
  await loadStoryBundle(APP.currentStoryId);
  showToast(msg.isValidRp ? '已恢复计入记忆' : '已排除出记忆与轮次');
}

async function regenerateMessage(msg) {
  if (APP.isStreaming) return;
  const idx = APP.bundle.messages.findIndex((x) => x.id === msg.id);
  const prevUser = [...APP.bundle.messages.slice(0, idx)].reverse().find((x) => x.role === 'user');
  const promptText = prevUser ? prevUser.content : '继续当前场景';

  APP.abortController = new AbortController();
  setStreamingUI(true);
  try {
    const ensembleMode = $('#chk-ensemble')?.checked !== false;
    const assembled = assembleContext(APP.bundle.story, APP.settings, APP.bundle, promptText, { ensembleMode });
    const oldSwipes = msg.swipes && msg.swipes.length ? [...msg.swipes] : [msg.content];
    let latest = '';
    await streamLLM(APP.settings, assembled, promptText, (acc) => {
      latest = acc;
      const bubble = document.querySelector(`.msg-row[data-id="${msg.id}"] .msg-bubble`);
      if (bubble) bubble.innerHTML = renderRichMarkdown(acc);
    }, APP.abortController.signal);
    oldSwipes.push(latest);
    msg.swipes = oldSwipes;
    msg.swipeIndex = oldSwipes.length - 1;
    msg.content = latest;
    msg.ledger = assembled.ledger;
    await dbAPI.put('messages', msg);
    renderChat();
    showToast(`已生成第 ${oldSwipes.length} 个候选版本`);
  } catch (err) {
    if (err.name === 'AbortError') showToast('已停止生成');
    else showToast(`重生成失败：${err.message}`, 3600);
  } finally {
    setStreamingUI(false);
  }
}

async function handleExplicitCommand(cmdText) {
  const { story, state, chapters, documents, firewallItems, microObjects, foreshadowings, messages } = APP.bundle;

  if (cmdText === '存档') {
    const res = await runAtomicArchive(story, state, chapters, documents, messages);
    await appendSystemNote(`【手动存档】${res.message}`);
    await loadStoryBundle(story.id);
    showToast(res.archived ? '已完成原子归档' : '无需重复归档');
    return true;
  }

  if (cmdText === '读档') {
    const activeLoops = foreshadowings.filter((f) => f.status === 'active').map((f) => `· ${f.title}`).join('\n') || '（无）';
    const card = `【读档现场恢复 · 仅读状态不吐全量历史】
- 剧情：${story.title}（有效第 ${story.totalValidTurns} 轮｜已归档至第 ${story.lastArchivedTurn} 轮）
- 当前时间：${state.currentTime}
- 当前地点：${state.currentLocation}
- 切入锚点：${state.entryAnchor}
- 在场状态：${state.activeCharacters}
- 未完事件：${state.unfinishedEvents}
- 活跃伏笔：\n${activeLoops}`;
    await appendSystemNote(card);
    await loadStoryBundle(story.id);
    showToast('已恢复现场锚点');
    return true;
  }

  if (cmdText === '检查存档') {
    const health = checkConsistency(story, state, chapters);
    const unarchived = Math.max(0, story.totalValidTurns - story.lastArchivedTurn);
    const report = health.ok
      ? `【存档体检通过】\n- 编年史共 ${chapters.length} 章节，区间连续无重叠，已归档至第 ${health.maxArchivedTurn} 轮。\n- 当前累计有效 ${story.totalValidTurns} 轮，未归档 ${unarchived} 轮。\n- 编年史结尾锚点与【RP状态】完全一致。`
      : `【存档体检发现 ${health.issues.length} 项异常】\n${health.issues.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\n可点击顶部状态栏「一键对齐锚点」修复。`;
    await appendSystemNote(report);
    await loadStoryBundle(story.id);
    return true;
  }

  if (cmdText === '生成迁移存档') {
    const md = buildMigrationPackage(story, APP.settings, state, chapters, documents, firewallItems, microObjects, foreshadowings);
    openDialog('完整三段式迁移存档（Resource 10 标准）', `
      <p style="margin-top:0;color:var(--text-soft);font-size:12px;">共 ${md.length} 字 · 已按第一部分现行规则 / 第二部分全量累加编年史 / 第三部分最新切入锚点置尾组装，绝不删减早期历史。</p>
      <div class="code-block" id="migration-preview">${esc(md)}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px;">
        <button class="btn-secondary" id="btn-copy-mig">一键复制</button>
        <button class="btn-primary" id="btn-dl-mig">下载 .md 文件</button>
      </div>
    `, (body) => {
      body.querySelector('#btn-copy-mig').onclick = async () => {
        await navigator.clipboard.writeText(md);
        showToast('已复制到剪贴板');
      };
      body.querySelector('#btn-dl-mig').onclick = () => {
        downloadText(`${story.title}-迁移存档-第${story.totalValidTurns}轮.md`, md);
      };
    });
    return true;
  }

  return false;
}

async function appendSystemNote(text) {
  await dbAPI.put('messages', {
    id: uid('sys'),
    storyId: APP.currentStoryId,
    turnNumber: APP.bundle.story.totalValidTurns,
    role: 'system',
    content: text,
    isValidRp: false,
    createdAt: new Date().toISOString()
  });
}

async function handleSend() {
  if (APP.isStreaming) {
    APP.abortController?.abort();
    setStreamingUI(false);
    return;
  }
  const input = $('#chat-input');
  const text = input.value.trim();
  if (!text) return;

  input.value = '';
  input.style.height = 'auto';

  if (['存档', '读档', '检查存档', '生成迁移存档'].includes(text)) {
    await handleExplicitCommand(text);
    return;
  }

  const isValidRp = $('#chk-valid-rp').checked;
  const { story, state, chapters, documents } = APP.bundle;
  const nextTurn = isValidRp ? story.totalValidTurns + 1 : story.totalValidTurns;

  const userMsg = {
    id: uid('msg'),
    storyId: story.id,
    turnNumber: nextTurn,
    role: 'user',
    content: text,
    isValidRp,
    createdAt: new Date().toISOString()
  };
  await dbAPI.put('messages', userMsg);
  APP.bundle.messages.push(userMsg);

  const ensembleMode = $('#chk-ensemble')?.checked !== false;
  const assembled = assembleContext(story, APP.settings, APP.bundle, text, { ensembleMode });
  const aiMsg = {
    id: uid('msg'),
    storyId: story.id,
    turnNumber: nextTurn,
    role: 'assistant',
    content: '正在连接模型并生成中…（如等待过久可点右下角「停止」）',
    isValidRp,
    swipes: [],
    swipeIndex: 0,
    ledger: assembled.ledger,
    createdAt: new Date(Date.now() + 1).toISOString()
  };
  APP.bundle.messages.push(aiMsg);
  renderChat();

  APP.abortController = new AbortController();
  setStreamingUI(true);
  try {
    const finalReply = await streamLLM(APP.settings, assembled, text, (acc) => {
      aiMsg.content = acc;
      const bubble = document.querySelector(`.msg-row[data-id="${aiMsg.id}"] .msg-bubble`);
      if (bubble) {
        bubble.innerHTML = renderRichMarkdown(acc);
        const feed = $('#chat-feed');
        feed.scrollTop = feed.scrollHeight;
      }
    }, APP.abortController.signal);
    if (!finalReply) throw new Error('模型返回了空内容，请重试或换一个模型');
    aiMsg.content = finalReply;
    aiMsg.swipes = [finalReply];
    await dbAPI.put('messages', aiMsg);

    if (isValidRp) {
      story.totalValidTurns = nextTurn;
      story.updatedAt = new Date().toISOString();
      await dbAPI.put('stories', story);

      const unarchived = story.totalValidTurns - story.lastArchivedTurn;
      if (unarchived >= 30) {
        const res = await runAtomicArchive(story, state, chapters, documents, APP.bundle.messages);
        if (res.archived) {
          await appendSystemNote(`【满 30 轮自动归档】${res.message}`);
          showToast('已自动触发 30 轮编年史归档');
        }
      } else if (story.totalValidTurns % 5 === 0) {
        await syncLightweightCount(story, state, documents);
        showToast(`每 5 轮轻量计数同步完成（当前第 ${story.totalValidTurns} 轮）`);
      }
    }
    await loadStoryBundle(story.id);
    if (APP.settings.syncAuto && APP.settings.syncToken) {
      pushToCloudGist(true).catch(() => {});
    }
  } catch (err) {
    aiMsg.content = err.name === 'AbortError' ? '（已手动停止本次生成）' : `生成失败：${err.message}`;
    await dbAPI.put('messages', aiMsg);
    renderChat();
    showToast(err.name === 'AbortError' ? '已停止生成' : err.message, 4000);
  } finally {
    setStreamingUI(false);
  }
}

/* ==================== Bookshelf ==================== */
function renderBookshelf() {
  const list = $('#story-list');
  list.innerHTML = '';
  for (const s of APP.stories) {
    const unarchived = Math.max(0, (s.totalValidTurns || 0) - (s.lastArchivedTurn || 0));
    const card = document.createElement('div');
    card.className = 'doc-card';
    if (s.id === APP.currentStoryId) card.style.borderColor = 'var(--accent)';
    card.innerHTML = `
      <div class="doc-card-tags">
        <span class="tag tag-accent">第 ${s.totalValidTurns || 0} 轮</span>
        <span class="tag">未归档 ${unarchived}/30</span>
        <span class="tag">${formatShortDate(s.updatedAt)}</span>
      </div>
      <h4>${esc(s.title)}</h4>
      <p>${esc(s.description || '独立长剧情空间')}</p>
    `;
    card.onclick = async () => {
      closeSheet('bookshelf-modal');
      await loadStoryBundle(s.id);
    };
    list.appendChild(card);
  }
}

/* ==================== Right Drawer (5 Tabs) ==================== */
function renderDrawer() {
  const body = $('#drawer-body');
  const tab = APP.drawerTab;
  const headerH2 = document.querySelector('#drawer-modal .sheet-header h2');
  if (headerH2 && APP.bundle?.story) {
    headerH2.textContent = `资料库 · ${APP.bundle.story.title}`;
  }
  document.querySelectorAll('#drawer-tabs .tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });

  if (tab === 'docs') renderDocsTab(body);
  else if (tab === 'chronicle') renderChronicleTab(body);
  else if (tab === 'state') renderStateTab(body);
  else if (tab === 'worldbook') renderWorldbookTab(body);
  else if (tab === 'firewall') renderFirewallTab(body);
}

const DOC_TYPE_LABELS = {
  chronicle: '编年史',
  state: 'RP状态',
  profile: '人物档案',
  rule: 'RP规范',
  custom: '自定义资料'
};

const INJECT_LABELS = {
  static_prefix: '静态前缀·吃缓存',
  dynamic_tail: '动态尾部',
  on_demand: '按需参考',
  archive_only: '仅归档保存'
};

function renderDocsTab(body) {
  const { story, documents } = APP.bundle;
  const filters = [
    ['all', '全部'],
    ['story', '仅本剧本'],
    ['global', '🌐 全局共享'],
    ['core', '档案/状态'],
    ['rule', 'RP规范'],
    ['custom', '番外/其他']
  ];
  const q = (APP.docQuery || '').trim().toLowerCase();
  const filtered = documents.filter((d) => {
    const isGlobal = d.storyId === '__global__';
    if (APP.docFilter === 'story' && isGlobal) return false;
    if (APP.docFilter === 'global' && !isGlobal) return false;
    if (APP.docFilter === 'core' && !['chronicle', 'state', 'profile'].includes(d.docType)) return false;
    if (APP.docFilter === 'rule' && d.docType !== 'rule') return false;
    if (APP.docFilter === 'custom' && d.docType !== 'custom') return false;
    if (q && !(`${d.title} ${d.summary || ''} ${d.content || ''}`).toLowerCase().includes(q)) return false;
    return true;
  });

  body.innerHTML = `
    <div style="font-size:11.5px;color:var(--text-soft);padding:2px 2px 6px;">
      当前隔离空间：<strong>${esc(story.title)}</strong>（共 ${documents.length} 份资料，与其他剧本互不串戏）
    </div>
    <div style="display:flex;gap:8px;margin-bottom:6px;">
      <button class="btn-primary" id="btn-add-doc" style="flex:1;">+ 新建资料</button>
      <button class="btn-secondary" id="btn-import-doc-quick">导入 .md</button>
    </div>
    <input id="doc-search-input" class="input" placeholder="搜索本剧本资料标题或关键词..." value="${esc(APP.docQuery || '')}" style="margin-bottom:6px;" />
    <div style="display:flex;gap:5px;overflow-x:auto;padding-bottom:4px;margin-bottom:4px;">
      ${filters.map(([k, label]) => `<button class="chip-btn ${APP.docFilter === k ? 'chip-accent' : ''}" data-dfilter="${k}">${label}</button>`).join('')}
    </div>
  `;
  body.querySelector('#btn-add-doc').onclick = () => openDocumentEditor(null);
  body.querySelector('#btn-import-doc-quick').onclick = () => openImportWizard(false);
  body.querySelector('#doc-search-input').oninput = (e) => {
    APP.docQuery = e.target.value;
    renderDocsTab(body);
    const inp = body.querySelector('#doc-search-input');
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  };
  body.querySelectorAll('[data-dfilter]').forEach((b) => {
    b.onclick = () => { APP.docFilter = b.dataset.dfilter; renderDocsTab(body); };
  });

  if (!filtered.length) {
    const empty = document.createElement('p');
    empty.style.cssText = 'text-align:center;color:var(--text-soft);font-size:12.5px;margin:20px 0;';
    empty.textContent = '当前分类下暂无资料';
    body.appendChild(empty);
    return;
  }

  for (const d of filtered) {
    const isGlobal = d.storyId === '__global__';
    const card = document.createElement('div');
    card.className = 'doc-card';
    card.innerHTML = `
      <div class="doc-card-tags">
        <span class="tag ${isGlobal ? 'badge-warn' : 'tag-accent'}">${isGlobal ? '🌐 全局共享' : (DOC_TYPE_LABELS[d.docType] || '本剧本')}</span>
        ${isGlobal ? `<span class="tag">${DOC_TYPE_LABELS[d.docType] || '资料'}</span>` : ''}
        <span class="tag">${formatShortDate(d.updatedAt)}</span>
        <span class="tag">${(d.content || '').length.toLocaleString()} 字</span>
        <span class="tag">${INJECT_LABELS[d.injectionMode] || '静态前缀'}</span>
      </div>
      <h4>${esc(d.title)}</h4>
      <p>${esc(d.summary || (d.content || '').slice(0, 80))}</p>
    `;
    card.onclick = () => openDocumentEditor(d);
    body.appendChild(card);
  }
}

async function openDocumentEditor(doc) {
  const isNew = !doc;
  const target = doc ? { ...doc } : {
    id: uid('doc'),
    storyId: APP.currentStoryId,
    docType: 'custom',
    title: '【RP规范】新资料标题',
    summary: '',
    injectionMode: 'static_prefix',
    content: '',
    version: 1
  };
  const history = isNew ? [] : await dbAPI.getDocHistory(target.id);

  openDialog(isNew ? '新建长期资料' : `编辑资料 · v${target.version || 1}`, `
    <div class="form-group">
      <label>标题</label>
      <input id="ed-title" class="input" value="${esc(target.title)}" />
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <div class="form-group">
        <label>文档类型</label>
        <select id="ed-type" class="select">
          ${Object.entries(DOC_TYPE_LABELS).map(([k, v]) => `<option value="${k}" ${target.docType === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label>缓存注入位置</label>
        <select id="ed-inject" class="select">
          ${Object.entries(INJECT_LABELS).map(([k, v]) => `<option value="${k}" ${target.injectionMode === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="form-group">
      <label>作用范围（多剧本隔离）</label>
      <select id="ed-scope" class="select">
        <option value="${esc(APP.currentStoryId)}" ${target.storyId !== '__global__' ? 'selected' : ''}>📘 仅当前剧本「${esc(APP.bundle.story.title)}」专属</option>
        <option value="__global__" ${target.storyId === '__global__' ? 'selected' : ''}>🌐 全局共享（所有剧本共用，适合通用 RP 规范）</option>
      </select>
    </div>
    <div class="form-group">
      <label>卡片摘要预览</label>
      <input id="ed-summary" class="input" value="${esc(target.summary)}" placeholder="例如：截至第 170 轮，完整设定说明..." />
    </div>
    <div class="form-group">
      <label>正文内容（Markdown · ${(target.content || '').length} 字）</label>
      <textarea id="ed-content" class="textarea" style="min-height:220px;">${esc(target.content)}</textarea>
    </div>
    <div style="display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap;">
      <div>
        ${!isNew ? `<button class="btn-ghost" id="btn-doc-diff">版本历史 (${history.length})</button>` : ''}
        ${!isNew ? `<button class="btn-ghost" id="btn-doc-del" style="color:var(--danger);">删除</button>` : ''}
      </div>
      <button class="btn-primary" id="btn-doc-save">保存并留存历史版本</button>
    </div>
  `, (body) => {
    body.querySelector('#btn-doc-save').onclick = async () => {
      target.storyId = body.querySelector('#ed-scope').value;
      target.title = body.querySelector('#ed-title').value.trim() || '未命名资料';
      target.docType = body.querySelector('#ed-type').value;
      target.injectionMode = body.querySelector('#ed-inject').value;
      target.summary = body.querySelector('#ed-summary').value.trim();
      target.content = body.querySelector('#ed-content').value;
      await dbAPI.saveDocumentWithHistory(target, '手动编辑');
      closeDialog();
      await loadStoryBundle(APP.currentStoryId);
      showToast('资料已保存');
    };
    const delBtn = body.querySelector('#btn-doc-del');
    if (delBtn) {
      delBtn.onclick = async () => {
        await dbAPI.remove('documents', target.id);
        closeDialog();
        await loadStoryBundle(APP.currentStoryId);
        showToast('已删除资料');
      };
    }
    const diffBtn = body.querySelector('#btn-doc-diff');
    if (diffBtn) {
      diffBtn.onclick = () => openDocHistoryDialog(target, history);
    }
  });
}

function openDocHistoryDialog(doc, history) {
  if (!history.length) {
    showToast('当前文档还没有历史变更记录');
    return;
  }
  const latestPrev = history[0];
  const diffs = computeLineDiff(latestPrev.content, doc.content);
  openDialog(`版本差异与回滚 · ${doc.title}`, `
    <p style="margin-top:0;font-size:12px;color:var(--text-soft);">对比上一版（v${latestPrev.version} · ${esc(latestPrev.reason)}）与当前版本（v${doc.version}）：</p>
    <div class="code-block" style="margin-bottom:12px;">
      ${diffs.map((d) => d.type === 'add' ? `<span class="diff-add">${esc(d.text)}</span>` : d.type === 'del' ? `<span class="diff-del">${esc(d.text)}</span>` : `<div>${esc(d.text)}</div>`).join('')}
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${history.map((h, i) => `
        <div class="doc-card" style="cursor:default;display:flex;justify-content:space-between;align-items:center;">
          <div>
            <strong>v${h.version}</strong> · ${esc(h.reason)}<br/>
            <small style="color:var(--text-soft);">${new Date(h.savedAt).toLocaleString('zh-CN')} · ${h.content.length} 字</small>
          </div>
          <button class="btn-small btn-secondary" data-rollback="${i}">恢复此版</button>
        </div>
      `).join('')}
    </div>
  `, (body) => {
    body.querySelectorAll('[data-rollback]').forEach((btn) => {
      btn.onclick = async () => {
        const h = history[Number(btn.dataset.rollback)];
        doc.content = h.content;
        doc.summary = h.summary || doc.summary;
        await dbAPI.saveDocumentWithHistory(doc, `回滚至 v${h.version}`);
        closeDialog();
        await loadStoryBundle(APP.currentStoryId);
        showToast(`已回滚至 v${h.version}`);
      };
    });
  });
}

function renderChronicleTab(body) {
  const { story, chapters } = APP.bundle;
  body.innerHTML = `
    <div class="doc-card" style="cursor:default;">
      <div class="doc-card-tags">
        <span class="tag tag-accent">Append-Only 物理只追加</span>
        <span class="tag">共 ${chapters.length} 章</span>
        <span class="tag">已归档至第 ${story.lastArchivedTurn} 轮</span>
      </div>
      <p>编年史严格按轮次区间追加，不覆盖早期历史，且与【RP状态】保持原子校验。</p>
      <div style="margin-top:8px;display:flex;gap:8px;">
        <button class="btn-small btn-primary" id="btn-run-archive-now">立即归档至第 ${story.totalValidTurns} 轮</button>
      </div>
    </div>
  `;
  body.querySelector('#btn-run-archive-now').onclick = () => handleExplicitCommand('存档');

  for (const c of [...chapters].reverse()) {
    const card = document.createElement('div');
    card.className = 'doc-card';
    card.innerHTML = `
      <div class="doc-card-tags">
        <span class="tag tag-accent">第 ${c.startTurn}–${c.endTurn} 轮</span>
        <span class="tag">${esc(c.endLocation || '编年史')}</span>
      </div>
      <h4>${esc(c.heading)}</h4>
      <p style="white-space:pre-wrap;">${esc(c.content)}</p>
    `;
    body.appendChild(card);
  }
}

function renderStateTab(body) {
  const { state, foreshadowings } = APP.bundle;
  body.innerHTML = `
    <div class="form-group"><label>当前时间</label><input id="st-time" class="input" value="${esc(state.currentTime)}" /></div>
    <div class="form-group"><label>当前地点</label><input id="st-loc" class="input" value="${esc(state.currentLocation)}" /></div>
    <div class="form-group"><label>最新切入锚点</label><textarea id="st-anchor" class="textarea" style="min-height:76px;">${esc(state.entryAnchor)}</textarea></div>
    <div class="form-group"><label>在场人物状态</label><textarea id="st-active" class="textarea" style="min-height:60px;">${esc(state.activeCharacters)}</textarea></div>
    <div class="form-group"><label>不在场核心动线</label><textarea id="st-off" class="textarea" style="min-height:60px;">${esc(state.offscreenMovements)}</textarea></div>
    <div class="form-group"><label>未完事件与既定行程</label><textarea id="st-unfin" class="textarea" style="min-height:60px;">${esc(state.unfinishedEvents)}</textarea></div>
    <button class="btn-primary" id="btn-save-state" style="width:100%;margin-bottom:14px;">保存【RP状态】并同步资料库</button>

    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <strong style="font-size:13px;">未回收伏笔池（${foreshadowings.length}）</strong>
      <button class="btn-small btn-secondary" id="btn-add-loop">+ 新增伏笔</button>
    </div>
    <div id="loop-list" style="display:flex;flex-direction:column;gap:8px;"></div>
  `;

  body.querySelector('#btn-save-state').onclick = async () => {
    state.currentTime = body.querySelector('#st-time').value.trim();
    state.currentLocation = body.querySelector('#st-loc').value.trim();
    state.entryAnchor = body.querySelector('#st-anchor').value.trim();
    state.activeCharacters = body.querySelector('#st-active').value.trim();
    state.offscreenMovements = body.querySelector('#st-off').value.trim();
    state.unfinishedEvents = body.querySelector('#st-unfin').value.trim();
    state.updatedAt = new Date().toISOString();
    await dbAPI.put('states', state);
    await syncLightweightCount(APP.bundle.story, state, APP.bundle.documents);
    await loadStoryBundle(APP.currentStoryId);
    showToast('已更新【RP状态】');
  };

  body.querySelector('#btn-add-loop').onclick = () => {
    openDialog('新增未回收伏笔', `
      <div class="form-group"><label>伏笔名称</label><input id="lp-title" class="input" placeholder="如：新加坡信托补充函" /></div>
      <div class="form-group"><label>已知触发条件</label><input id="lp-cond" class="input" placeholder="如：周一上午联系律师团时" /></div>
      <div class="form-group"><label>具体细节</label><textarea id="lp-detail" class="textarea"></textarea></div>
      <button class="btn-primary" id="lp-save">保存伏笔</button>
    `, (d) => {
      d.querySelector('#lp-save').onclick = async () => {
        await dbAPI.put('foreshadowings', {
          id: uid('fs'),
          storyId: APP.currentStoryId,
          title: d.querySelector('#lp-title').value.trim() || '未命名伏笔',
          triggerCondition: d.querySelector('#lp-cond').value.trim(),
          detail: d.querySelector('#lp-detail').value.trim(),
          status: 'active',
          sourceTurn: APP.bundle.story.totalValidTurns
        });
        closeDialog();
        await loadStoryBundle(APP.currentStoryId);
      };
    });
  };

  const listEl = body.querySelector('#loop-list');
  for (const f of foreshadowings) {
    const card = document.createElement('div');
    card.className = 'doc-card';
    card.innerHTML = `
      <div class="doc-card-tags">
        <span class="tag ${f.status === 'active' ? 'tag-accent' : ''}">${f.status === 'active' ? '未回收' : '已完结'}</span>
        <span class="tag">源于第 ${f.sourceTurn || 0} 轮</span>
      </div>
      <h4>${esc(f.title)}</h4>
      <p>触发：${esc(f.triggerCondition || '-')}｜${esc(f.detail)}</p>
    `;
    card.onclick = async () => {
      f.status = f.status === 'active' ? 'resolved' : 'active';
      await dbAPI.put('foreshadowings', f);
      await loadStoryBundle(APP.currentStoryId);
    };
    listEl.appendChild(card);
  }
}

function renderWorldbookTab(body) {
  const { worldbooks } = APP.bundle;
  body.innerHTML = `
    <div style="display:flex;gap:8px;margin-bottom:4px;">
      <button class="btn-primary" id="btn-add-wb" style="flex:1;">+ 新增世界书词条</button>
    </div>
  `;
  body.querySelector('#btn-add-wb').onclick = () => openWorldbookEditor(null);

  for (const w of worldbooks) {
    const card = document.createElement('div');
    card.className = 'doc-card';
    card.innerHTML = `
      <div class="doc-card-tags">
        <span class="tag tag-accent">${w.alwaysActive ? '常驻前缀·吃缓存' : '关键词触发·动态尾部'}</span>
        <span class="tag">${esc(w.bookName || '世界书')}</span>
      </div>
      <h4>${esc(w.title)}</h4>
      <p>${w.alwaysActive ? '始终注入' : `关键词：${esc(w.keywords || '无')}`} · ${esc(w.content.slice(0, 68))}</p>
    `;
    card.onclick = () => openWorldbookEditor(w);
    body.appendChild(card);
  }
}

function openWorldbookEditor(wb) {
  const target = wb ? { ...wb } : {
    id: uid('wb'),
    storyId: APP.currentStoryId,
    scope: 'story',
    bookName: '本剧情世界书',
    title: '',
    keywords: '',
    alwaysActive: false,
    priority: 10,
    content: ''
  };
  openDialog(wb ? '编辑世界书词条' : '新建世界书词条', `
    <div class="form-group"><label>所属书名</label><input id="wb-book" class="input" value="${esc(target.bookName)}" /></div>
    <div class="form-group"><label>词条标题</label><input id="wb-title" class="input" value="${esc(target.title)}" /></div>
    <div class="form-group"><label>触发关键词（逗号分隔）</label><input id="wb-kw" class="input" value="${esc(target.keywords)}" placeholder="半山,书房,信托" /></div>
    <label class="toggle-inline" style="margin-bottom:10px;"><input type="checkbox" id="wb-always" ${target.alwaysActive ? 'checked' : ''} /><span>常驻生效（放静态前缀吃缓存）</span></label>
    <div class="form-group"><label>设定正文</label><textarea id="wb-content" class="textarea" style="min-height:150px;">${esc(target.content)}</textarea></div>
    <div style="display:flex;justify-content:space-between;">
      ${wb ? '<button class="btn-ghost" id="wb-del" style="color:var(--danger);">删除</button>' : '<span></span>'}
      <button class="btn-primary" id="wb-save">保存词条</button>
    </div>
  `, (d) => {
    d.querySelector('#wb-save').onclick = async () => {
      target.bookName = d.querySelector('#wb-book').value.trim() || '世界书';
      target.title = d.querySelector('#wb-title').value.trim() || '未命名词条';
      target.keywords = d.querySelector('#wb-kw').value.trim();
      target.alwaysActive = d.querySelector('#wb-always').checked;
      target.content = d.querySelector('#wb-content').value;
      await dbAPI.put('worldbooks', target);
      closeDialog();
      await loadStoryBundle(APP.currentStoryId);
    };
    const del = d.querySelector('#wb-del');
    if (del) {
      del.onclick = async () => {
        await dbAPI.remove('worldbooks', target.id);
        closeDialog();
        await loadStoryBundle(APP.currentStoryId);
      };
    }
  });
}

const FW_LABELS = {
  objective_fact: '客观事实',
  character_inference: '角色主观推测',
  rumor: '外界流言',
  player_secret: '玩家未公开秘密（物理屏蔽）'
};

function renderFirewallTab(body) {
  const { firewallItems, microObjects } = APP.bundle;
  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <strong style="font-size:13px;">四级信息差防火墙（${firewallItems.length}）</strong>
      <button class="btn-small btn-primary" id="btn-add-fw">+ 新增信息差</button>
    </div>
    <div id="fw-list" style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;"></div>

    <div style="display:flex;justify-content:space-between;align-items:center;">
      <strong style="font-size:13px;">微物理物品账本（${microObjects.length}）</strong>
      <button class="btn-small btn-secondary" id="btn-add-mo">+ 新增物品</button>
    </div>
    <div id="mo-list" style="display:flex;flex-direction:column;gap:8px;"></div>
  `;

  body.querySelector('#btn-add-fw').onclick = () => {
    openDialog('新增信息差条目', `
      <div class="form-group"><label>信息分级</label>
        <select id="fw-cat" class="select">
          ${Object.entries(FW_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
        </select>
      </div>
      <div class="form-group"><label>知情方 / 持有者</label><input id="fw-holder" class="input" placeholder="如：仅玩家知晓 / 仅律师团" /></div>
      <div class="form-group"><label>内容</label><textarea id="fw-content" class="textarea"></textarea></div>
      <button class="btn-primary" id="fw-save">保存</button>
    `, (d) => {
      d.querySelector('#fw-save').onclick = async () => {
        await dbAPI.put('firewall', {
          id: uid('fw'),
          storyId: APP.currentStoryId,
          category: d.querySelector('#fw-cat').value,
          holder: d.querySelector('#fw-holder').value.trim() || '未标注',
          content: d.querySelector('#fw-content').value.trim(),
          sourceTurn: APP.bundle.story.totalValidTurns,
          active: true
        });
        closeDialog();
        await loadStoryBundle(APP.currentStoryId);
      };
    });
  };

  body.querySelector('#btn-add-mo').onclick = () => {
    openDialog('新增微物理物品', `
      <div class="form-group"><label>物品名称</label><input id="mo-name" class="input" placeholder="如：信托印信 / 刻字铜钥匙" /></div>
      <div class="form-group"><label>当前归属</label><input id="mo-owner" class="input" /></div>
      <div class="form-group"><label>物理位置</label><input id="mo-loc" class="input" /></div>
      <div class="form-group"><label>来源与细节</label><textarea id="mo-detail" class="textarea"></textarea></div>
      <button class="btn-primary" id="mo-save">保存</button>
    `, (d) => {
      d.querySelector('#mo-save').onclick = async () => {
        await dbAPI.put('micro_objects', {
          id: uid('mo'),
          storyId: APP.currentStoryId,
          itemName: d.querySelector('#mo-name').value.trim() || '物品',
          owner: d.querySelector('#mo-owner').value.trim(),
          location: d.querySelector('#mo-loc').value.trim(),
          detail: d.querySelector('#mo-detail').value.trim(),
          lastUpdatedTurn: APP.bundle.story.totalValidTurns
        });
        closeDialog();
        await loadStoryBundle(APP.currentStoryId);
      };
    });
  };

  const fwList = body.querySelector('#fw-list');
  for (const f of firewallItems) {
    const card = document.createElement('div');
    card.className = 'doc-card';
    card.innerHTML = `
      <div class="doc-card-tags">
        <span class="tag ${f.category === 'player_secret' ? 'badge-danger' : 'tag-accent'}">${FW_LABELS[f.category] || f.category}</span>
        <span class="tag">${esc(f.holder)}</span>
      </div>
      <p>${esc(f.content)}</p>
    `;
    card.onclick = async () => {
      if (confirm('删除这条信息差记录？')) {
        await dbAPI.remove('firewall', f.id);
        await loadStoryBundle(APP.currentStoryId);
      }
    };
    fwList.appendChild(card);
  }

  const moList = body.querySelector('#mo-list');
  for (const m of microObjects) {
    const card = document.createElement('div');
    card.className = 'doc-card';
    card.innerHTML = `
      <div class="doc-card-tags">
        <span class="tag tag-accent">${esc(m.owner || '未指定')}</span>
        <span class="tag">${esc(m.location || '位置未知')}</span>
      </div>
      <h4>${esc(m.itemName)}</h4>
      <p>${esc(m.detail)}</p>
    `;
    card.onclick = async () => {
      if (confirm('删除这条微物理物品记录？')) {
        await dbAPI.remove('micro_objects', m.id);
        await loadStoryBundle(APP.currentStoryId);
      }
    };
    moList.appendChild(card);
  }
}

/* ==================== Settings & v3 Rules ==================== */
function renderSettings() {
  const body = $('#settings-body');
  const tab = APP.settingsTab;
  document.querySelectorAll('#settings-tabs .tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.stab === tab);
  });

  if (tab === 'model') {
    const s = APP.settings;
    body.innerHTML = `
      <div class="form-group">
        <label>当前对话引擎</label>
        <select id="set-provider" class="select">
          <option value="mock" ${s.provider === 'mock' ? 'selected' : ''}>Mock 模拟器（零 API Key 调试记忆与流程）</option>
          <option value="gemini" ${s.provider === 'gemini' ? 'selected' : ''}>Gemini API（原生直连，大上下文推荐）</option>
          <option value="openai" ${s.provider === 'openai' ? 'selected' : ''}>OpenAI 兼容接口（中转站 / 各类模型）</option>
        </select>
      </div>
      <div class="form-group"><label>Gemini API Key（仅存本机浏览器）</label><input id="set-gkey" type="password" class="input" value="${esc(s.geminiApiKey)}" placeholder="AIza..." /></div>
      <div class="form-group">
        <label>Gemini 模型名</label>
        <div style="display:flex;gap:6px;">
          <input id="set-gmodel" class="input" value="${esc(s.geminiModel)}" list="gemini-models-datalist" placeholder="如 gemini-2.5-flash" />
          <button type="button" class="btn-secondary" id="btn-fetch-gemini" style="white-space:nowrap;">拉取模型</button>
        </div>
        <datalist id="gemini-models-datalist"></datalist>
        <select id="sel-gemini-models" class="select hidden" style="margin-top:6px;"></select>
      </div>
      <hr style="border:none;border-top:1px dashed var(--card-border);margin:12px 0;" />
      <div class="form-group"><label>OpenAI 兼容 Base URL</label><input id="set-oburl" class="input" value="${esc(s.openaiBaseUrl)}" placeholder="https://你的中转站/v1" /></div>
      <div class="form-group"><label>OpenAI 兼容 API Key</label><input id="set-okey" type="password" class="input" value="${esc(s.openaiApiKey)}" placeholder="sk-..." /></div>
      <div class="form-group">
        <label>OpenAI 兼容模型名</label>
        <div style="display:flex;gap:6px;">
          <input id="set-omodel" class="input" value="${esc(s.openaiModel)}" list="openai-models-datalist" placeholder="点击右侧拉取模型，或手动填写" />
          <button type="button" class="btn-secondary" id="btn-fetch-openai" style="white-space:nowrap;">拉取模型</button>
        </div>
        <datalist id="openai-models-datalist"></datalist>
        <select id="sel-openai-models" class="select hidden" style="margin-top:6px;"></select>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <div class="form-group">
          <label>回复篇幅偏好</label>
          <select id="set-len" class="select">
            <option value="standard" ${(s.lengthStyle || 'standard') === 'standard' ? 'selected' : ''}>标准小说（800–1300 字）</option>
            <option value="long" ${s.lengthStyle === 'long' ? 'selected' : ''}>深度长文（1500–2500 字）</option>
            <option value="short" ${s.lengthStyle === 'short' ? 'selected' : ''}>轻量短回复（300–500 字）</option>
            <option value="auto" ${s.lengthStyle === 'auto' ? 'selected' : ''}>不限制（由模型自由发挥）</option>
          </select>
        </div>
        <div class="form-group">
          <label>最大输出 Token（max_tokens）</label>
          <input id="set-maxtok" type="number" step="512" min="512" max="16384" class="input" value="${s.maxTokens || 4096}" />
        </div>
      </div>
      <div class="form-group"><label>温度（Temperature）</label><input id="set-temp" type="number" step="0.1" min="0" max="2" class="input" value="${s.temperature}" /></div>
      <button class="btn-primary" id="btn-save-model" style="width:100%;">保存模型配置</button>
    `;

    const normalizeOpenAIBase = (raw) => {
      let u = (raw || '').trim().replace(/\/+$/, '');
      u = u.replace(/\/chat\/completions$/i, '').replace(/\/models$/i, '');
      if (u && !/\/v\d+$/i.test(u)) u += '/v1';
      return u;
    };

    const fetchWithFallback = async (targetUrl, headers = {}) => {
      try {
        const res = await fetch(targetUrl, { headers });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (directErr) {
        // Fallback through local start.ps1 proxy to bypass relay CORS limits
        const proxyRes = await fetch('/api/fetch-models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl, headers })
        });
        if (!proxyRes.ok) {
          throw new Error(`直连失败(${directErr.message})，本地代理也失败(${proxyRes.status})`);
        }
        return await proxyRes.json();
      }
    };

    const populateModelSelect = (models, inputEl, selectEl, datalistEl) => {
      datalistEl.innerHTML = models.map((m) => `<option value="${esc(m)}"></option>`).join('');
      selectEl.innerHTML = `<option value="">-- 选择已拉取的模型（共 ${models.length} 个）--</option>` +
        models.map((m) => `<option value="${esc(m)}" ${inputEl.value === m ? 'selected' : ''}>${esc(m)}</option>`).join('');
      selectEl.classList.remove('hidden');
      selectEl.onchange = () => { if (selectEl.value) inputEl.value = selectEl.value; };
    };

    body.querySelector('#btn-fetch-gemini').onclick = async () => {
      const key = body.querySelector('#set-gkey').value.trim();
      if (!key) { showToast('请先填写 Gemini API Key'); return; }
      const btn = body.querySelector('#btn-fetch-gemini');
      btn.disabled = true; btn.textContent = '拉取中...';
      try {
        const data = await fetchWithFallback(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
        const models = (data.models || [])
          .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
          .map((m) => (m.name || '').replace(/^models\//, ''))
          .filter(Boolean);
        if (!models.length) throw new Error('未返回可用模型');
        populateModelSelect(models, body.querySelector('#set-gmodel'), body.querySelector('#sel-gemini-models'), body.querySelector('#gemini-models-datalist'));
        showToast(`成功拉取 ${models.length} 个 Gemini 模型`);
      } catch (err) {
        showToast(`拉取失败：${err.message}`, 4000);
      } finally {
        btn.disabled = false; btn.textContent = '拉取模型';
      }
    };

    body.querySelector('#btn-fetch-openai').onclick = async () => {
      const rawUrl = body.querySelector('#set-oburl').value.trim();
      const key = body.querySelector('#set-okey').value.trim();
      if (!rawUrl || !key) { showToast('请先填写 Base URL 和 API Key'); return; }
      const base = normalizeOpenAIBase(rawUrl);
      body.querySelector('#set-oburl').value = base;
      const btn = body.querySelector('#btn-fetch-openai');
      btn.disabled = true; btn.textContent = '拉取中...';
      try {
        const data = await fetchWithFallback(`${base}/models`, { Authorization: `Bearer ${key}` });
        const models = (data.data || data.models || []).map((m) => m.id || m.name).filter(Boolean).sort();
        if (!models.length) throw new Error('接口未返回模型列表');
        populateModelSelect(models, body.querySelector('#set-omodel'), body.querySelector('#sel-openai-models'), body.querySelector('#openai-models-datalist'));
        showToast(`成功拉取 ${models.length} 个模型`);
      } catch (err) {
        showToast(`拉取失败：${err.message}`, 4000);
      } finally {
        btn.disabled = false; btn.textContent = '拉取模型';
      }
    };

    body.querySelector('#btn-save-model').onclick = async () => {
      s.provider = body.querySelector('#set-provider').value;
      s.geminiApiKey = body.querySelector('#set-gkey').value.trim();
      s.geminiModel = body.querySelector('#set-gmodel').value.trim() || 'gemini-2.5-flash';
      s.openaiBaseUrl = normalizeOpenAIBase(body.querySelector('#set-oburl').value.trim() || 'https://api.openai.com/v1');
      s.openaiApiKey = body.querySelector('#set-okey').value.trim();
      s.openaiModel = body.querySelector('#set-omodel').value.trim();
      s.lengthStyle = body.querySelector('#set-len').value;
      s.maxTokens = Number(body.querySelector('#set-maxtok').value || 4096);
      s.temperature = Number(body.querySelector('#set-temp').value || 0.85);
      await dbAPI.saveSettings(s);
      renderHeaderAndRibbon();
      showToast('模型配置已保存');
    };
  } else if (tab === 'sync') {
    const s = APP.settings;
    body.innerHTML = `
      <div class="doc-card" style="cursor:default;margin-bottom:10px;">
        <div class="doc-card-tags">
          <span class="tag tag-accent">GitHub 私有 Gist</span>
          <span class="tag badge-ok">v15 · 防吞密钥保护</span>
          <span class="tag">${s.lastSyncedAt ? '上次同步：' + new Date(s.lastSyncedAt).toLocaleString('zh-CN') : '尚未同步'}</span>
        </div>
        <p>数据加密保存在你个人 GitHub 的<strong>私有 Gist</strong> 中，只有你自己能看。在电脑和手机填入同一个 Token，即可随时同步全部剧本、资料库、编年史与模型配置。</p>
      </div>
      <div class="form-group">
        <label>GitHub Token（只需勾选 gist 权限）</label>
        <input id="sync-token" type="password" class="input" value="${esc(s.syncToken || '')}" placeholder="ghp_... 或 github_pat_..." />
      </div>
      <div class="form-group">
        <label>私有 Gist ID（留空即可，首次上传或拉取会自动创建/识别）</label>
        <input id="sync-gist-id" class="input" value="${esc(s.syncGistId || '')}" placeholder="自动生成，无需手动填写" />
      </div>
      <label class="toggle-inline" style="margin-bottom:12px;">
        <input type="checkbox" id="sync-auto" ${s.syncAuto ? 'checked' : ''} />
        <span>每轮对话结束后自动静默同步到云端</span>
      </label>
      <div style="display:flex;gap:8px;margin-bottom:10px;">
        <button class="btn-primary" id="btn-sync-push" style="flex:1;">☁️ 上传到云端</button>
        <button class="btn-secondary" id="btn-sync-pull" style="flex:1;">☁️ 从云端拉取</button>
      </div>
      <button class="btn-ghost" id="btn-sync-save" style="width:100%;">仅保存同步设置</button>
      <div id="sync-status" style="margin-top:8px;font-size:12px;color:var(--text-soft);"></div>
    `;
    const saveSyncFields = async () => {
      s.syncToken = body.querySelector('#sync-token').value.trim();
      s.syncGistId = body.querySelector('#sync-gist-id').value.trim();
      s.syncAuto = body.querySelector('#sync-auto').checked;
      await dbAPI.saveSettings(s);
    };
    body.querySelector('#btn-sync-save').onclick = async () => {
      await saveSyncFields();
      showToast('云同步设置已保存');
    };
    body.querySelector('#btn-sync-push').onclick = async () => {
      await saveSyncFields();
      const st = body.querySelector('#sync-status');
      st.textContent = '正在上传全部剧本与档案到你的私有 Gist...';
      try {
        const res = await pushToCloudGist(false);
        body.querySelector('#sync-gist-id').value = res.gistId;
        st.textContent = `✅ 上传成功！Gist ID: ${res.gistId}`;
        showToast('已同步到云端');
      } catch (err) {
        st.textContent = `❌ 上传失败：${err.message}`;
      }
    };
    body.querySelector('#btn-sync-pull').onclick = async () => {
      await saveSyncFields();
      const st = body.querySelector('#sync-status');
      st.textContent = '正在从你的私有 Gist 拉取最新进度...';
      try {
        const res = await pullFromCloudGist();
        body.querySelector('#sync-gist-id').value = res.gistId;
        st.textContent = `✅ 拉取完成！已恢复 ${res.storyCount} 条剧本。`;
        showToast('已从云端恢复最新进度');
      } catch (err) {
        st.textContent = `❌ 拉取失败：${err.message}`;
      }
    };
  } else if (tab === 'prompt') {
    const story = APP.bundle.story;
    body.innerHTML = `
      <div class="form-group">
        <label>全局核心底座（所有剧情共享最高铁律）</label>
        <textarea id="set-core-sys" class="textarea" style="min-height:150px;">${esc(APP.settings.coreSystemPrompt)}</textarea>
      </div>
      <div class="form-group">
        <label>当前剧情专属系统提示词（仅对「${esc(story.title)}」生效）</label>
        <textarea id="set-story-sys" class="textarea" style="min-height:140px;">${esc(story.customSystemPrompt || '')}</textarea>
      </div>
      <button class="btn-primary" id="btn-save-prompts" style="width:100%;">保存系统提示词</button>
    `;
    body.querySelector('#btn-save-prompts').onclick = async () => {
      APP.settings.coreSystemPrompt = body.querySelector('#set-core-sys').value;
      await dbAPI.saveSettings(APP.settings);
      story.customSystemPrompt = body.querySelector('#set-story-sys').value;
      await dbAPI.put('stories', story);
      showToast('系统提示词已保存');
    };
  } else if (tab === 'resources') {
    body.innerHTML = `<p style="margin:0 0 8px;font-size:12px;color:var(--text-soft);">点击任意规范可编辑正文，或切换「常驻 / 按需触发 / 关闭」。</p>`;
    for (const r of APP.settings.resources) {
      const card = document.createElement('div');
      card.className = 'doc-card';
      const modeLabel = r.mode === 'always' ? '常驻前缀' : r.mode === 'on_demand' ? '按需触发' : '已关闭';
      card.innerHTML = `
        <div class="doc-card-tags">
          <span class="tag tag-accent">资源 ${r.code}</span>
          <span class="tag">${modeLabel}</span>
        </div>
        <h4>${esc(r.title)}</h4>
        <p>${esc(r.content.slice(0, 88))}…</p>
      `;
      card.onclick = () => {
        openDialog(`编辑规范 ${r.code} · ${r.title}`, `
          <div class="form-group"><label>挂载模式</label>
            <select id="res-mode" class="select">
              <option value="always" ${r.mode === 'always' ? 'selected' : ''}>常驻前缀（吃缓存）</option>
              <option value="on_demand" ${r.mode === 'on_demand' ? 'selected' : ''}>按关键词场景按需触发</option>
              <option value="off" ${r.mode === 'off' ? 'selected' : ''}>关闭</option>
            </select>
          </div>
          <div class="form-group"><label>按需触发关键词（逗号分隔）</label><input id="res-trig" class="input" value="${esc((r.triggers || []).join(','))}" /></div>
          <div class="form-group"><label>规范正文</label><textarea id="res-body" class="textarea" style="min-height:200px;">${esc(r.content)}</textarea></div>
          <button class="btn-primary" id="res-save">保存规范</button>
        `, (d) => {
          d.querySelector('#res-save').onclick = async () => {
            r.mode = d.querySelector('#res-mode').value;
            r.triggers = d.querySelector('#res-trig').value.split(/[,，\s]+/).filter(Boolean);
            r.content = d.querySelector('#res-body').value;
            await dbAPI.saveSettings(APP.settings);
            closeDialog();
            renderSettings();
            showToast(`已保存资源 ${r.code}`);
          };
        });
      };
      body.appendChild(card);
    }
  }
}

/* ==================== One-Click .md Import Wizard ==================== */
function openImportWizard(createNewStory = false) {
  openDialog(createNewStory ? '从 .md 导入并新建一条长剧情' : '导入 .md 到当前剧情资料库', `
    ${createNewStory ? `<div class="form-group"><label>新剧情名称</label><input id="imp-story-title" class="input" placeholder="例如：《何家三子》" /></div>` : ''}
    <div class="form-group">
      <label>导入类型</label>
      <select id="imp-kind" class="select">
        <option value="threepart">整份三段式 RP 存档（自动拆解规则/人物/编年史/锚点 + 修复追加错位）</option>
        <option value="chronicle">【RP存档】纯累加编年史（自动解析第 X 阶段 / 第 N–M 轮）</option>
        <option value="state">【RP状态】当前世界状态与未完事件</option>
        <option value="worldbook">世界书（按 ## / ### 标题自动拆分为可触发词条）</option>
        <option value="rule">【RP规范】补充规范文档</option>
        <option value="profile">【RP存档】人物与设定档案</option>
        <option value="sysprompt">单剧情专属系统提示词</option>
      </select>
    </div>
    <div class="form-group">
      <label>文档/书名标题（可选）</label>
      <input id="imp-title" class="input" placeholder="留空则自动使用文件名或默认标题" />
    </div>
    <div class="form-group">
      <label>选择本地 .md / .txt 文件（或直接粘贴到下方）</label>
      <input id="imp-file" type="file" accept=".md,.txt,.markdown" class="input" />
    </div>
    <div class="form-group">
      <label>正文内容</label>
      <textarea id="imp-text" class="textarea" style="min-height:170px;" placeholder="把 Aru 里的长期资料、编年史或世界书正文粘贴到这里..."></textarea>
    </div>
    <button class="btn-primary" id="btn-do-import" style="width:100%;">确认导入</button>
  `, (d) => {
    const fileInput = d.querySelector('#imp-file');
    fileInput.onchange = async () => {
      const f = fileInput.files[0];
      if (!f) return;
      d.querySelector('#imp-text').value = await f.text();
      if (!d.querySelector('#imp-title').value) {
        d.querySelector('#imp-title').value = f.name.replace(/\.(md|txt|markdown)$/i, '');
      }
    };

    d.querySelector('#btn-do-import').onclick = async () => {
      const text = d.querySelector('#imp-text').value.trim();
      if (!text) { showToast('请先选择文件或粘贴内容'); return; }
      const kind = d.querySelector('#imp-kind').value;
      const customTitle = d.querySelector('#imp-title').value.trim();

      let targetStoryId = APP.currentStoryId;
      if (createNewStory) {
        const sTitle = d.querySelector('#imp-story-title').value.trim() || customTitle || '新导入长剧情';
        targetStoryId = await createBlankStory(sTitle, '从现有 .md 存档导入');
      }

      const story = await dbAPI.getById('stories', targetStoryId);
      if (kind === 'threepart') {
        const parsed = parseThreePartArchive(text);
        if (createNewStory && !d.querySelector('#imp-story-title').value.trim()) {
          story.title = parsed.title;
        }
        if (parsed.rulesPrompt) {
          story.customSystemPrompt = parsed.rulesPrompt;
        }
        story.lastArchivedTurn = Math.max(story.lastArchivedTurn || 0, parsed.maxTurn);
        story.totalValidTurns = Math.max(story.totalValidTurns || 0, parsed.maxTurn);
        story.windowStartTurn = Math.max(1, parsed.maxTurn - 14);
        story.updatedAt = new Date().toISOString();
        await dbAPI.put('stories', story);

        for (const c of parsed.chapters) {
          await dbAPI.put('chapters', {
            id: uid('chap'),
            storyId: targetStoryId,
            ...c,
            createdAt: new Date().toISOString()
          });
        }

        // Save Part 1 character map as profile doc
        if (parsed.characterProfile) {
          await dbAPI.saveDocumentWithHistory({
            id: uid('doc'),
            storyId: targetStoryId,
            docType: 'profile',
            title: '【RP存档】人物与设定档案',
            summary: `${parsed.title} 人物图谱与原设生活恶癖（共 ${parsed.characterProfile.length} 字）`,
            injectionMode: 'static_prefix',
            content: parsed.characterProfile,
            version: 1
          }, '三段式存档导入');
        }

        // Save Part 2 (with any misplaced stages cleanly restored!) as chronicle doc
        await dbAPI.saveDocumentWithHistory({
          id: uid('doc'),
          storyId: targetStoryId,
          docType: 'chronicle',
          title: '【RP存档】当前剧情状态',
          summary: `全量累加编年史：共 ${parsed.chapters.length} 阶段（识别至第 ${parsed.maxTurn} 轮，${parsed.chronicleFullText.length} 字）`,
          injectionMode: 'static_prefix',
          content: parsed.chronicleFullText,
          version: 1
        }, '三段式存档导入');

        // Save Live State (prefer latest chapter anchor if Part 3 was buried before misplaced stages)
        const liveTime = parsed.hasMisplacedDesync && parsed.latestChapter?.endTime
          ? parsed.latestChapter.endTime
          : parsed.part3Anchor.time;
        const liveAnchor = parsed.hasMisplacedDesync && parsed.latestChapter?.endAnchor
          ? parsed.latestChapter.endAnchor
          : parsed.part3Anchor.anchor;
        const liveLoc = parsed.hasMisplacedDesync
          ? '（已从错位末尾章节自动同步，建议在 RP状态 核对具体地点）'
          : parsed.part3Anchor.location;

        const newState = {
          storyId: targetStoryId,
          currentTime: liveTime,
          currentLocation: liveLoc,
          entryAnchor: liveAnchor,
          activeCharacters: '',
          offscreenMovements: '',
          unfinishedEvents: '',
          updatedAt: new Date().toISOString()
        };
        await dbAPI.put('states', newState);
        await dbAPI.saveDocumentWithHistory({
          id: uid('doc'),
          storyId: targetStoryId,
          docType: 'state',
          title: '【RP状态】当前世界状态与未完事件',
          summary: `状态追踪：已归档至第 ${parsed.maxTurn} 轮，当前停在 ${liveTime}`,
          injectionMode: 'dynamic_tail',
          content: buildStateDocMarkdown(story, newState),
          version: 1
        }, '三段式存档导入');

        if (parsed.hasMisplacedDesync) {
          await dbAPI.put('messages', {
            id: uid('sys'),
            storyId: targetStoryId,
            turnNumber: parsed.maxTurn,
            role: 'system',
            content: `【导入自动修复报告】\n1. 已将「第一部分」拆分为专属系统提示词与人物图谱档案。\n2. 检测到原文件中存在追加在「第三部分」之后的阶段章节（如第十阶段），已自动将其归位至编年史末尾，共完整保留 ${parsed.chapters.length} 个阶段、一字未删。\n3. 原第三部分锚点停留在「${parsed.part3Anchor.time}」，已自动以最新阶段结尾「${liveTime}」更新【RP状态】，可在右上角「资料库 → RP状态」微调最新地点。`,
            isValidRp: false,
            createdAt: new Date().toISOString()
          });
        }
        showToast(`三段式存档导入完成（${parsed.chapters.length} 个阶段${parsed.hasMisplacedDesync ? '，已自动修复错位锚点' : ''}）`, 3600);
      } else if (kind === 'sysprompt') {
        story.customSystemPrompt = story.customSystemPrompt ? `${story.customSystemPrompt}\n\n${text}` : text;
        await dbAPI.put('stories', story);
        showToast('已导入专属系统提示词');
      } else if (kind === 'worldbook') {
        const entries = parseImportedWorldbook(text, customTitle || '导入世界书');
        for (const e of entries) {
          await dbAPI.put('worldbooks', { id: uid('wb'), storyId: targetStoryId, scope: 'story', ...e });
        }
        showToast(`已导入世界书，共拆分 ${entries.length} 条词条`);
      } else if (kind === 'chronicle') {
        const parsed = parseImportedChronicle(text);
        for (const c of parsed.chapters) {
          await dbAPI.put('chapters', {
            id: uid('chap'),
            storyId: targetStoryId,
            ...c,
            createdAt: new Date().toISOString()
          });
        }
        if (parsed.maxTurn > (story.lastArchivedTurn || 0)) {
          story.lastArchivedTurn = parsed.maxTurn;
          story.totalValidTurns = Math.max(story.totalValidTurns || 0, parsed.maxTurn);
          story.windowStartTurn = Math.max(1, parsed.maxTurn - 14);
          await dbAPI.put('stories', story);
        }
        await dbAPI.saveDocumentWithHistory({
          id: uid('doc'),
          storyId: targetStoryId,
          docType: 'chronicle',
          title: customTitle || '【RP存档】当前剧情状态',
          summary: `导入累加编年史：解析至第 ${parsed.maxTurn} 轮（共 ${parsed.chapters.length} 章，${text.length} 字）`,
          injectionMode: 'static_prefix',
          content: text,
          version: 1
        }, '导入外部编年史');
        showToast(`已导入编年史（识别至第 ${parsed.maxTurn} 轮，${parsed.chapters.length} 章）`);
      } else {
        const injectMap = { state: 'dynamic_tail', rule: 'static_prefix', profile: 'static_prefix' };
        await dbAPI.saveDocumentWithHistory({
          id: uid('doc'),
          storyId: targetStoryId,
          docType: kind,
          title: customTitle || (kind === 'state' ? '【RP状态】当前世界状态与未完事件' : kind === 'profile' ? '【RP存档】人物与设定档案' : '【RP规范】导入规范'),
          summary: text.replace(/\s+/g, ' ').slice(0, 72),
          injectionMode: injectMap[kind] || 'static_prefix',
          content: text,
          version: 1
        }, '导入外部 .md');
        showToast('已导入到长期资料库');
      }

      closeDialog();
      closeSheet('bookshelf-modal');
      APP.stories = await dbAPI.getAll('stories');
      await loadStoryBundle(targetStoryId);
    };
  });
}

async function createBlankStory(title, description = '') {
  const id = uid('story');
  const now = new Date().toISOString();
  await dbAPI.put('stories', {
    id,
    title,
    description,
    customSystemPrompt: '',
    totalValidTurns: 0,
    lastArchivedTurn: 0,
    windowStartTurn: 1,
    resourceOverrides: {},
    createdAt: now,
    updatedAt: now
  });
  await dbAPI.put('states', {
    storyId: id,
    currentTime: '第 1 天',
    currentLocation: '初始场景',
    entryAnchor: '剧情由此开始。',
    activeCharacters: '',
    offscreenMovements: '',
    unfinishedEvents: '',
    updatedAt: now
  });
  await dbAPI.put('messages', {
    id: uid('sys'),
    storyId: id,
    turnNumber: 0,
    role: 'system',
    content: `已创建独立长剧情「${title}」。你可以点击下方「导入 .md」导入现有编年史、世界书与规范，或直接输入第一轮剧情。`,
    isValidRp: false,
    createdAt: now
  });
  return id;
}

function openExtraStoryDialog() {
  const { story } = APP.bundle;
  openDialog(`✨ 万字番外生成器 · ${story.title}`, `
    <div class="form-group">
      <label>番外标题（可选）</label>
      <input id="ex-title" class="input" placeholder="如：半山雨夜·何瑞延视角番外" />
    </div>
    <div class="form-group">
      <label>番外主题 / 视角 / 剧情要求</label>
      <textarea id="ex-prompt" class="textarea" style="min-height:90px;" placeholder="例如：写一篇从10月高烧那几天切入的何家三兄弟各自暗涌视角的番外，保留原版小说质感与粤普双语对白..."></textarea>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <div class="form-group">
        <label>目标篇幅（自动分节接力）</label>
        <select id="ex-target" class="select">
          <option value="10000" selected>10,000 字长篇番外（4 节接力）</option>
          <option value="6000">6,000 字中篇番外（3 节接力）</option>
          <option value="3000">3,000 字短篇番外（2 节接力）</option>
        </select>
      </div>
      <div class="form-group">
        <label>主线隔离</label>
        <input class="input" value="不计入主线轮次与锚点" disabled />
      </div>
    </div>
    <div style="display:flex;gap:8px;margin-bottom:10px;">
      <button class="btn-primary" id="btn-start-extra" style="flex:1;">开始自动接力生成</button>
      <button class="btn-secondary hidden" id="btn-save-extra-doc">存入资料库</button>
      <button class="btn-secondary hidden" id="btn-dl-extra-md">下载 .md</button>
    </div>
    <div id="ex-status" style="font-size:12px;color:var(--accent);margin-bottom:6px;"></div>
    <div id="ex-preview" class="code-block" style="min-height:200px;max-height:46vh;font-family:inherit;font-size:14px;line-height:1.75;">生成内容将实时显示在这里...</div>
  `, (d) => {
    let fullText = '';
    const statusEl = d.querySelector('#ex-status');
    const previewEl = d.querySelector('#ex-preview');
    const startBtn = d.querySelector('#btn-start-extra');
    const saveBtn = d.querySelector('#btn-save-extra-doc');
    const dlBtn = d.querySelector('#btn-dl-extra-md');

    startBtn.onclick = async () => {
      const topic = d.querySelector('#ex-prompt').value.trim();
      if (!topic) { showToast('请先填写番外主题或视角'); return; }
      const targetChars = Number(d.querySelector('#ex-target').value || 10000);
      const totalParts = targetChars >= 9000 ? 4 : targetChars >= 5500 ? 3 : 2;
      const perPart = Math.round(targetChars / totalParts);

      startBtn.disabled = true;
      saveBtn.classList.add('hidden');
      dlBtn.classList.add('hidden');
      fullText = '';
      previewEl.innerHTML = '';

      const extraSettings = {
        ...APP.settings,
        maxTokens: Math.max(Number(APP.settings.maxTokens || 4096), 8192),
        lengthStyle: 'auto'
      };

      try {
        for (let part = 1; part <= totalParts; part++) {
          const isLast = part === totalParts;
          statusEl.textContent = `正在接力生成第 ${part}/${totalParts} 节（当前累计 ${fullText.length} / 约 ${targetChars} 字）...`;
          const partInstruction = part === 1
            ? `【万字番外创作模式 · 第 1/${totalParts} 节】\n请严格基于本剧情的人物设定、性格果核、生活恶癖、历史编年史与排版规范（含粤普双语分行）创作一篇完整长篇番外。\n主题要求：${topic}\n\n【本节篇幅与节奏要求】\n1. 本节目标字数约 ${perPart}–${perPart + 500} 字，请极致细腻地铺陈场景、细节、潜台词与人物心理博弈。\n2. 这是第 1 节（共 ${totalParts} 节），绝对不要提前收尾或草草完结，请在一个自然悬念或场景过渡处停笔等待下一节接力。`
            : `【万字番外接力续写 · 第 ${part}/${totalParts} 节】\n主题要求：${topic}\n\n【前文末尾衔接片段（请紧接着最后一句话无缝继续，绝不重复前文，不写“接上文”等元话语）】\n${fullText.slice(-1800)}\n\n【本节篇幅与节奏要求】\n1. 本节目标字数约 ${perPart}–${perPart + 500} 字。\n2. ${isLast ? '这是最后一节，请将番外情绪与事件推至高潮后，严格停在具体的物理动作、台词或物品细节上自然收束，严禁全景升华烂尾。' : `这是第 ${part} 节（共 ${totalParts} 节），请继续深化剧情推进，切勿提前完结。`}`;

          const assembled = assembleContext(APP.bundle.story, extraSettings, APP.bundle, partInstruction);
          const prefixBeforePart = fullText;
          let partAcc = '';
          await streamLLM(extraSettings, assembled, partInstruction, (acc) => {
            partAcc = acc;
            const combined = prefixBeforePart ? `${prefixBeforePart}\n\n${partAcc}` : partAcc;
            previewEl.innerHTML = renderRichMarkdown(combined);
            previewEl.scrollTop = previewEl.scrollHeight;
            statusEl.textContent = `正在接力生成第 ${part}/${totalParts} 节（当前累计 ${combined.length} / 约 ${targetChars} 字）...`;
          });
          fullText = prefixBeforePart ? `${prefixBeforePart}\n\n${partAcc.trim()}` : partAcc.trim();
        }
        statusEl.textContent = `✨ 番外生成完成！共 ${fullText.length.toLocaleString()} 字（未计入主线轮次）。`;
        saveBtn.classList.remove('hidden');
        dlBtn.classList.remove('hidden');
      } catch (err) {
        statusEl.textContent = `生成中断（已保留 ${fullText.length} 字）：${err.message}`;
        if (fullText.length > 0) {
          saveBtn.classList.remove('hidden');
          dlBtn.classList.remove('hidden');
        }
      } finally {
        startBtn.disabled = false;
      }
    };

    saveBtn.onclick = async () => {
      const title = d.querySelector('#ex-title').value.trim() || `【番外】${d.querySelector('#ex-prompt').value.trim().slice(0, 18)}`;
      await dbAPI.saveDocumentWithHistory({
        id: uid('doc'),
        storyId: APP.currentStoryId,
        docType: 'custom',
        title: title.startsWith('【') ? title : `【番外】${title}`,
        summary: `独立长篇番外（${fullText.length.toLocaleString()} 字，仅归档保存，不污染主线记忆）`,
        injectionMode: 'archive_only',
        content: fullText,
        version: 1
      }, '生成长篇番外');
      await loadStoryBundle(APP.currentStoryId);
      showToast('已存入资料库（仅归档保存，不影响主线）');
    };

    dlBtn.onclick = () => {
      const title = d.querySelector('#ex-title').value.trim() || `${story.title}-番外`;
      downloadText(`${title}-${fullText.length}字.md`, fullText);
    };
  });
}

const SYNC_FILENAME = 'rp-chronicle-sync.json';

async function findSyncGistId(token) {
  const res = await fetch('https://api.github.com/gists?per_page=50', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }
  });
  if (!res.ok) throw new Error(`GitHub 认证失败 (HTTP ${res.status})，请检查 Token 是否勾选了 gist 权限`);
  const list = await res.json();
  const found = list.find((g) => g.files && g.files[SYNC_FILENAME]);
  return found ? found.id : '';
}

async function pushToCloudGist(silent = false) {
  const s = APP.settings;
  if (!s.syncToken) throw new Error('请先填写 GitHub Token');
  const dump = await dbAPI.exportFullBackup();
  // Never upload syncToken into GitHub Gist (GitHub Secret Scanning auto-revokes tokens found in Gists!)
  if (dump?.stores?.settings) {
    dump.stores.settings = dump.stores.settings.map((entry) => {
      if (entry.key === 'global' && entry.value) {
        return { ...entry, value: { ...entry.value, syncToken: '' } };
      }
      return entry;
    });
  }
  const safeJson = JSON.stringify(dump).replace(/(ghp|github_pat)_[A-Za-z0-9_]{16,}/g, '[REDACTED_TOKEN]');
  const payload = {
    description: '编年史 RP (v3) 私有云同步存档',
    public: false,
    files: { [SYNC_FILENAME]: { content: safeJson } }
  };

  let gistId = s.syncGistId;
  if (!gistId) {
    gistId = await findSyncGistId(s.syncToken);
  }
  const url = gistId ? `https://api.github.com/gists/${gistId}` : 'https://api.github.com/gists';
  const method = gistId ? 'PATCH' : 'POST';
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${s.syncToken}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(`上传失败 (HTTP ${res.status})`);
  const data = await res.json();
  s.syncGistId = data.id;
  s.lastSyncedAt = new Date().toISOString();
  await dbAPI.saveSettings(s);
  return { gistId: data.id };
}

async function pullFromCloudGist() {
  const s = APP.settings;
  if (!s.syncToken) throw new Error('请先填写 GitHub Token');
  let gistId = s.syncGistId || (await findSyncGistId(s.syncToken));
  if (!gistId) throw new Error('未在你的 GitHub 找到云端同步存档，请先在电脑端点击一次「上传到云端」');

  const res = await fetch(`https://api.github.com/gists/${gistId}`, {
    headers: { Authorization: `Bearer ${s.syncToken}`, Accept: 'application/vnd.github+json' }
  });
  if (!res.ok) throw new Error(`拉取失败 (HTTP ${res.status})`);
  const data = await res.json();
  const fileObj = data.files?.[SYNC_FILENAME];
  if (!fileObj) throw new Error('云端存档文件不存在');

  let rawText = fileObj.content;
  if (fileObj.truncated && fileObj.raw_url) {
    const rawRes = await fetch(fileObj.raw_url);
    rawText = await rawRes.text();
  }
  const dump = JSON.parse(rawText);
  const keepToken = s.syncToken;
  const keepAuto = s.syncAuto;
  await dbAPI.importFullBackup(dump);

  APP.settings = await dbAPI.getSettings();
  APP.settings.syncToken = keepToken;
  APP.settings.syncGistId = gistId;
  APP.settings.syncAuto = keepAuto;
  APP.settings.lastSyncedAt = new Date().toISOString();
  await dbAPI.saveSettings(APP.settings);

  APP.stories = await dbAPI.getAll('stories');
  const targetId = APP.stories.some((x) => x.id === APP.currentStoryId) ? APP.currentStoryId : APP.stories[0]?.id;
  if (targetId) await loadStoryBundle(targetId);
  return { gistId, storyCount: APP.stories.length };
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ==================== Bootstrap ==================== */
async function init() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  APP.stories = await dbAPI.ensureSeeded();
  APP.settings = await dbAPI.getSettings();
  document.documentElement.setAttribute('data-theme', APP.settings.theme || 'mist');

  const lastId = localStorage.getItem('rp_last_story_id');
  const startId = APP.stories.some((s) => s.id === lastId) ? lastId : APP.stories[0].id;
  await loadStoryBundle(startId);

  // Bind UI
  $('#btn-bookshelf').onclick = () => { renderBookshelf(); openSheet('bookshelf-modal'); };
  $('#btn-open-drawer').onclick = () => { openSheet('drawer-modal'); renderDrawer(); };
  $('#consistency-badge').style.cursor = 'pointer';
  $('#consistency-badge').onclick = () => { APP.drawerTab = 'state'; openSheet('drawer-modal'); renderDrawer(); };
  $('#btn-open-settings').onclick = () => { openSheet('settings-modal'); renderSettings(); };
  $('#btn-close-dialog').onclick = closeDialog;
  $('#btn-open-extra').onclick = () => openExtraStoryDialog();
  $('#btn-open-import').onclick = () => openImportWizard(false);
  $('#btn-import-story').onclick = () => openImportWizard(true);

  $('#btn-new-story').onclick = async () => {
    const name = prompt('输入新剧情名称：', '新长剧情');
    if (!name) return;
    const id = await createBlankStory(name.trim());
    APP.stories = await dbAPI.getAll('stories');
    closeSheet('bookshelf-modal');
    await loadStoryBundle(id);
  };

  $('#btn-toggle-ribbon').onclick = () => $('#ribbon-detail').classList.toggle('hidden');
  $('#btn-fix-desync').onclick = async () => {
    const { story, state, chapters, documents } = APP.bundle;
    const health = checkConsistency(story, state, chapters);
    if (health.latestChapter) {
      if (health.latestChapter.endTime) state.currentTime = health.latestChapter.endTime;
      if (health.latestChapter.endLocation) state.currentLocation = health.latestChapter.endLocation;
      if (health.latestChapter.endAnchor) state.entryAnchor = health.latestChapter.endAnchor;
      await dbAPI.put('states', state);
    }
    story.lastArchivedTurn = health.maxArchivedTurn;
    await dbAPI.put('stories', story);
    await syncLightweightCount(story, state, documents);
    await loadStoryBundle(story.id);
    showToast('已一键对齐编年史与【RP状态】锚点');
  };

  document.querySelectorAll('.close-sheet').forEach((btn) => {
    btn.onclick = () => closeSheet(btn.dataset.close);
  });
  document.querySelectorAll('.sheet-overlay').forEach((ov) => {
    ov.onclick = (e) => { if (e.target === ov) closeSheet(ov.id); };
  });

  document.querySelectorAll('#drawer-tabs .tab-btn').forEach((btn) => {
    btn.onclick = () => { APP.drawerTab = btn.dataset.tab; renderDrawer(); };
  });
  document.querySelectorAll('#settings-tabs .tab-btn').forEach((btn) => {
    btn.onclick = () => { APP.settingsTab = btn.dataset.stab; renderSettings(); };
  });
  document.querySelectorAll('.chip-btn[data-cmd]').forEach((btn) => {
    btn.onclick = () => handleExplicitCommand(btn.dataset.cmd);
  });

  $('#btn-send').onclick = handleSend;
  $('#chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      handleSend();
    }
  });
  $('#chat-input').addEventListener('input', (e) => {
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(130, e.target.scrollHeight)}px`;
  });

  $('#btn-theme-toggle').onclick = async () => {
    APP.settings.theme = APP.settings.theme === 'night' ? 'mist' : 'night';
    document.documentElement.setAttribute('data-theme', APP.settings.theme);
    await dbAPI.saveSettings(APP.settings);
  };

  $('#btn-export-all').onclick = async () => {
    const dump = await dbAPI.exportFullBackup();
    downloadText(`rp-chronicle-backup-${formatShortDate(dump.exportedAt)}.json`, JSON.stringify(dump, null, 2));
    showToast('已导出整库 JSON 备份');
  };

  $('#input-import-all').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const dump = JSON.parse(await f.text());
      await dbAPI.importFullBackup(dump);
      APP.stories = await dbAPI.getAll('stories');
      APP.settings = await dbAPI.getSettings();
      await loadStoryBundle(APP.stories[0].id);
      showToast('整库备份恢复成功');
    } catch (err) {
      showToast(`导入失败：${err.message}`, 3500);
    }
  };
}

init();
