import { dbAPI } from './db.js';

export function uid(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function formatShortDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function computeLineDiff(oldText = '', newText = '') {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  const out = [];
  const max = Math.max(oldLines.length, newLines.length);
  for (let i = 0; i < max; i++) {
    const a = oldLines[i];
    const b = newLines[i];
    if (a === b) {
      if (a !== undefined) out.push({ type: 'same', text: a });
    } else {
      if (a !== undefined) out.push({ type: 'del', text: `- ${a}` });
      if (b !== undefined) out.push({ type: 'add', text: `+ ${b}` });
    }
  }
  return out;
}

export function checkConsistency(story, state, chapters) {
  const issues = [];
  const sorted = [...chapters].sort((a, b) => a.startTurn - b.startTurn);
  let maxEnd = 0;

  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    if (i > 0) {
      const prev = sorted[i - 1];
      if (c.startTurn <= prev.endTurn) {
        issues.push(`编年史章节重叠：第 ${prev.startTurn}–${prev.endTurn} 轮 与 第 ${c.startTurn}–${c.endTurn} 轮`);
      } else if (c.startTurn > prev.endTurn + 1) {
        issues.push(`编年史存在缺失区间：第 ${prev.endTurn + 1}–${c.startTurn - 1} 轮未归档`);
      }
    }
    if (c.endTurn > maxEnd) maxEnd = c.endTurn;
  }

  if (maxEnd !== story.lastArchivedTurn) {
    issues.push(`归档轮次计数不一致：编年史实际至第 ${maxEnd} 轮，状态记录为第 ${story.lastArchivedTurn} 轮`);
  }

  const latest = sorted[sorted.length - 1];
  let anchorMismatch = false;
  if (latest && state && story.totalValidTurns === maxEnd) {
    if (latest.endLocation && state.currentLocation && latest.endLocation !== state.currentLocation) {
      anchorMismatch = true;
      issues.push(`跨文档地点撕裂：编年史第 ${maxEnd} 轮停在「${latest.endLocation}」，但【RP状态】仍停在「${state.currentLocation}」`);
    }
    if (latest.endTime && state.currentTime && latest.endTime !== state.currentTime) {
      anchorMismatch = true;
      issues.push(`跨文档时间撕裂：编年史第 ${maxEnd} 轮为「${latest.endTime}」，但【RP状态】为「${state.currentTime}」`);
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    maxArchivedTurn: maxEnd,
    anchorMismatch,
    latestChapter: latest || null
  };
}

export function assembleContext(story, settings, bundle, userText, options = {}) {
  const { ensembleMode = true } = options;
  const { state, chapters, documents, worldbooks, firewallItems, microObjects, foreshadowings, messages } = bundle;
  const recentMessages = messages
    .filter((m) => m.isValidRp !== false && (m.turnNumber || 0) >= (story.windowStartTurn || 1))
    .slice(-40);
  const scanText = recentMessages.slice(-3).map((m) => m.content).join('\n') + '\n' + (userText || '');

  // 1. Resources 01-10 (always + triggered on_demand; ensembleMode forces 02/03/04 active)
  const overrides = story.resourceOverrides || {};
  const activeResources = [];
  for (const res of settings.resources || []) {
    const mode = overrides[res.id] || res.mode;
    if (mode === 'off') continue;
    if (mode === 'always' || (ensembleMode && ['02', '03', '04'].includes(res.code))) {
      activeResources.push(res);
    } else if (mode === 'on_demand') {
      const hit = (res.triggers || []).some((kw) => kw && scanText.includes(kw));
      if (hit) activeResources.push(res);
    }
  }

  // 2. Documents split by cache slot
  const staticDocs = documents.filter((d) => d.injectionMode === 'static_prefix');
  const dynamicDocs = documents.filter((d) => d.injectionMode === 'dynamic_tail');

  // 3. Worldbooks (always + keyword triggered)
  const hitWorldbooks = [];
  for (const wb of worldbooks) {
    if (wb.alwaysActive) {
      hitWorldbooks.push(wb);
    } else {
      const kws = (wb.keywords || '').split(/[,，、\s]+/).filter(Boolean);
      if (kws.some((kw) => scanText.includes(kw))) {
        hitWorldbooks.push(wb);
      }
    }
  }
  hitWorldbooks.sort((a, b) => (b.priority || 0) - (a.priority || 0));

  // 4. Four-tier Info Firewall (filter player_secret from NPC view)
  const visibleFirewall = firewallItems.filter((f) => f.active && f.category !== 'player_secret');
  const blockedSecrets = firewallItems.filter((f) => f.active && f.category === 'player_secret');

  // 5. Build Cache-Friendly Static Prefix
  const staticParts = [
    settings.coreSystemPrompt || '',
    story.customSystemPrompt ? `\n【单剧情专属系统提示词】\n${story.customSystemPrompt}` : '',
    activeResources.filter((r) => (overrides[r.id] || r.mode) === 'always').map((r) => `【规范 ${r.code}：${r.title}】\n${r.content}`).join('\n\n'),
    staticDocs.map((d) => `【静态资料：${d.title}】\n${d.content}`).join('\n\n'),
    hitWorldbooks.filter((w) => w.alwaysActive).map((w) => `【常驻世界书：${w.title}】\n${w.content}`).join('\n\n')
  ].filter(Boolean);
  const systemStatic = staticParts.join('\n\n---\n\n');

  // 6. Build Dynamic Tail (never invalidates static prefix cache)
  const activeLoops = foreshadowings.filter((f) => f.status === 'active');
  const lengthMap = {
    short: '【篇幅要求】本轮正文控制在 300–500 字，节奏明快。',
    standard: '【篇幅要求】本轮正文请充分展开至 800–1300 字左右的沉浸式小说质感，通过细腻铺陈环境光线、在场 NPC 的神态动作、NPC 之间的对话与生活细节来撑满篇幅。',
    long: '【篇幅要求】本轮正文请充分展开至 1500–2500 字的深度长剧情小说质感，充分刻画在场 NPC 的博弈、环境肌理、微表情动作与自然对话交锋。',
    auto: ''
  };
  const lengthHint = lengthMap[settings.lengthStyle || 'standard'] || '';
  const ensembleHint = ensembleMode
    ? `【群像叙事模式已开启】
- 严禁退化成单人 1v1 干聊！请自然展开活世界群像生态：在场多位角色之间应有真实的横向交流、眼神机锋、沉默旁听或各自事务；公共场景自然带出微型 NPC（司机、管家、工作人员、路人等）的市井肌理；必要时可通过电话、来讯、旁人议论或短切镜头自然折射不在场核心人物的后台动线，但绝不强行抢戏或违背信息差防火墙。`
    : '';
  const sovereigntyAnchor = `【最高红线 · 玩家主权铁律（输出前逐句自检）】
1. 绝对禁止代写玩家角色（如沈清泠）的任何台词、动作、眼神、表情、心理活动、生理反应或决定！玩家这一轮没写出来的动作和话，你一个字都不准替她补！
2. 所有篇幅必须全部用来描写 NPC 的言行反应、人物微表情、环境氛围与世界自然运转，绝不可为了凑字数抢玩家的戏。
3. 本轮结尾必须干净停在 NPC 的具体物理动作、即时台词或具体物品状态上，严禁全景升华或总结。`;

  const dynamicParts = [
    activeResources.filter((r) => (overrides[r.id] || r.mode) === 'on_demand').map((r) => `【本轮触发规范 ${r.code}：${r.title}】\n${r.content}`).join('\n\n'),
    hitWorldbooks.filter((w) => !w.alwaysActive).map((w) => `【触发世界书：${w.title}】\n${w.content}`).join('\n\n'),
    dynamicDocs.map((d) => `【动态资料：${d.title}】\n${d.content}`).join('\n\n'),
    state ? `【当前世界状态 · 唯一时空锚点】
- 当前时间：${state.currentTime}
- 当前地点：${state.currentLocation}
- 最新切入锚点：${state.entryAnchor}
- 在场状态：${state.activeCharacters}
- 不在场动线：${state.offscreenMovements}
- 未完事件：${state.unfinishedEvents}` : '',
    microObjects.length ? `【微物理细节账本】\n${microObjects.map((m) => `- ${m.itemName}｜归属：${m.owner}｜位置：${m.location}｜备注：${m.detail}`).join('\n')}` : '',
    visibleFirewall.length ? `【场内可见信息与流言】\n${visibleFirewall.map((f) => `- [${f.category}] (${f.holder}) ${f.content}`).join('\n')}` : '',
    blockedSecrets.length ? `【信息防火墙警告】当前存在 ${blockedSecrets.length} 条玩家未公开秘密已被系统物理屏蔽，严禁任何在场角色通过上帝视角获知。` : '',
    activeLoops.length ? `【未回收伏笔池（参考非打卡）】\n${activeLoops.map((f) => `- ${f.title}（触发条件：${f.triggerCondition}）：${f.detail}`).join('\n')}` : '',
    lengthHint,
    ensembleHint,
    sovereigntyAnchor
  ].filter(Boolean);
  const systemDynamic = dynamicParts.join('\n\n');

  const ledger = {
    provider: settings.provider === 'mock' ? 'Mock 模拟器' : settings.provider === 'gemini' ? `Gemini (${settings.geminiModel})` : `OpenAI 兼容 (${settings.openaiModel})`,
    staticPrefixChars: systemStatic.length,
    dynamicTailChars: systemDynamic.length,
    hitWorldbooks: hitWorldbooks.map((w) => w.title),
    activeResources: activeResources.map((r) => `${r.code} ${r.title}`),
    blockedSecretsCount: blockedSecrets.length,
    windowRange: `第 ${story.windowStartTurn || 1}–${story.totalValidTurns} 轮（共带入 ${recentMessages.length} 条）`,
    staticDocsCount: staticDocs.length,
    dynamicDocsCount: dynamicDocs.length,
    chronicleChaptersCount: chapters.length
  };

  return { systemStatic, systemDynamic, historyMessages: recentMessages, ledger };
}

export async function streamLLM(settings, assembled, userText, onDelta, signal) {
  if (settings.provider === 'gemini') {
    if (!settings.geminiApiKey) {
      throw new Error('你已切换到 Gemini API，但还没有填写 Gemini API Key（请点右上角 ⚙ → 模型引擎 填写并保存）。');
    }
    return streamGemini(settings, assembled, userText, onDelta, signal);
  }
  if (settings.provider === 'openai') {
    if (!settings.openaiApiKey) {
      throw new Error('你已切换到 OpenAI 兼容接口，但还没有填写 OpenAI 兼容 API Key（请点右上角 ⚙ → 模型引擎 填写并保存）。');
    }
    return streamOpenAI(settings, assembled, userText, onDelta, signal);
  }
  return streamMock(assembled, userText, onDelta);
}

async function streamMock(assembled, userText, onDelta) {
  const { ledger, systemDynamic } = assembled;
  const locMatch = systemDynamic.match(/当前地点：([^\n]+)/);
  const timeMatch = systemDynamic.match(/当前时间：([^\n]+)/);
  const loc = locMatch ? locMatch[1] : '当前场景';
  const time = timeMatch ? timeMatch[1] : '此刻';

  const loreLine = ledger.hitWorldbooks.length
    ? `\n\n（空气里似乎掠过与「${ledger.hitWorldbooks.join('、')}」相关的旧事余韵，但谁也没有刻意点破。）`
    : '';

  const reply = `${time}，${loc}的光线静静落在桌沿。

听见你的动静，屋里的节奏没有被打乱，只是略微缓了半拍。对方顺着你刚才提到的「${userText.slice(0, 24)}${userText.length > 24 ? '…' : ''}」停顿片刻，视线从手边事务移开，语气平淡却留着分寸：

「这件事急不得。眼下先把该核对的细节理清，免得后面各执一词。」${loreLine}

窗外风声轻过，谈话自然停在这里，等你决定下一步怎么走。`;

  const chunks = reply.match(/.{1,6}/gs) || [reply];
  let acc = '';
  for (const ch of chunks) {
    acc += ch;
    onDelta(acc);
    await new Promise((r) => setTimeout(r, 22));
  }
  return acc;
}

async function streamGemini(settings, assembled, userText, onDelta, signal) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.geminiModel)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(settings.geminiApiKey)}`;
  const contents = assembled.historyMessages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }]
  }));
  contents.push({ role: 'user', parts: [{ text: `${assembled.systemDynamic}\n\n---\n【玩家本轮输入】\n${userText}` }] });

  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: assembled.systemStatic }] },
      contents,
      generationConfig: {
        temperature: Number(settings.temperature ?? 0.85),
        maxOutputTokens: Number(settings.maxTokens || 4096)
      }
    })
  });
  if (!res.ok) throw new Error(`Gemini API 请求失败 (${res.status}): ${await res.text()}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let acc = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') continue;
      try {
        const obj = JSON.parse(jsonStr);
        const text = obj?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
        if (text) {
          acc += text;
          onDelta(acc);
        }
      } catch { /* ignore partial chunk */ }
    }
  }
  return acc;
}

async function streamOpenAI(settings, assembled, userText, onDelta, signal) {
  const base = (settings.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const messages = [
    { role: 'system', content: assembled.systemStatic },
    ...assembled.historyMessages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    { role: 'system', content: assembled.systemDynamic },
    { role: 'user', content: userText }
  ];

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.openaiApiKey}`
    },
    body: JSON.stringify({
      model: settings.openaiModel,
      temperature: Number(settings.temperature ?? 0.85),
      max_tokens: Number(settings.maxTokens || 4096),
      stream: true,
      messages
    })
  });
  if (!res.ok) throw new Error(`OpenAI 兼容接口请求失败 (${res.status}): ${await res.text()}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let acc = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') continue;
      try {
        const obj = JSON.parse(jsonStr);
        const delta = obj?.choices?.[0]?.delta?.content || '';
        if (delta) {
          acc += delta;
          onDelta(acc);
        }
      } catch { /* ignore */ }
    }
  }
  return acc;
}

export async function syncLightweightCount(story, state, documents) {
  const unarchived = Math.max(0, story.totalValidTurns - story.lastArchivedTurn);
  const stateDoc = documents.find((d) => d.docType === 'state');
  if (stateDoc) {
    stateDoc.summary = `状态追踪：当前第 ${story.totalValidTurns} 轮（已归档至第 ${story.lastArchivedTurn} 轮，未归档 ${unarchived} 轮），剧情停在 ${state.currentTime} ${state.currentLocation}。`;
    stateDoc.content = buildStateDocMarkdown(story, state);
    await dbAPI.saveDocumentWithHistory(stateDoc, '每5轮轻量计数同步');
  }
  story.updatedAt = new Date().toISOString();
  await dbAPI.put('stories', story);
  return unarchived;
}

export function buildStateDocMarkdown(story, state) {
  const unarchived = Math.max(0, story.totalValidTurns - story.lastArchivedTurn);
  return `## 当前时空与切入锚点
- 当前时间：${state.currentTime}
- 当前地点：${state.currentLocation}
- 最新切入锚点：${state.entryAnchor}

## 人物在场与动线
- 在场状态：${state.activeCharacters}
- 不在场核心动线：${state.offscreenMovements}

## 未完事件与行程
${state.unfinishedEvents}

## 归档计数状态
- 当前累计有效剧情轮次：${story.totalValidTurns}
- 上次成功归档轮次：${story.lastArchivedTurn}
- 当前尚未归档轮次：${unarchived}`;
}

export async function runAtomicArchive(story, state, chapters, documents, messages) {
  const consistency = checkConsistency(story, state, chapters);
  const startTurn = consistency.maxArchivedTurn + 1;
  const endTurn = story.totalValidTurns;
  if (endTurn < startTurn) {
    return { archived: false, message: `当前第 ${endTurn} 轮已全部归档，无需重复追加。` };
  }

  const segMsgs = messages.filter((m) => m.isValidRp !== false && (m.turnNumber || 0) >= startTurn && (m.turnNumber || 0) <= endTurn);
  const bullets = segMsgs.slice(-10).map((m) => {
    const who = m.role === 'user' ? '玩家' : '剧情推进';
    const brief = m.content.replace(/\s+/g, ' ').slice(0, 72);
    return `- [第 ${m.turnNumber} 轮 · ${who}] ${brief}${m.content.length > 72 ? '…' : ''}`;
  });

  const heading = `### 【第 ${startTurn}–${endTurn} 轮】${state.currentLocation || '剧情推进'}`;
  const content = `${heading}\n- 时空节点：${state.currentTime} · ${state.currentLocation}\n${bullets.length ? bullets.join('\n') : '- 本段剧情已按有效轮次完整记录。'}\n- 本段结尾锚点：${state.entryAnchor}`;

  const newChap = {
    id: uid('chap'),
    storyId: story.id,
    startTurn,
    endTurn,
    heading,
    endTime: state.currentTime,
    endLocation: state.currentLocation,
    endAnchor: state.entryAnchor,
    content,
    createdAt: new Date().toISOString()
  };
  await dbAPI.put('chapters', newChap);

  // Atomic sync to 【RP存档】当前剧情状态 (append-only)
  let chronDoc = documents.find((d) => d.docType === 'chronicle');
  if (!chronDoc) {
    chronDoc = {
      id: uid('doc'),
      storyId: story.id,
      docType: 'chronicle',
      title: '【RP存档】当前剧情状态',
      summary: '',
      injectionMode: 'static_prefix',
      content: '',
      version: 1
    };
  }
  chronDoc.content = chronDoc.content ? `${chronDoc.content.trim()}\n\n${content}` : content;
  chronDoc.summary = `全量深度存档：截至第 ${endTurn} 轮（${state.currentTime} ${state.currentLocation}），严格累加历史不截断。`;
  await dbAPI.saveDocumentWithHistory(chronDoc, `归档第 ${startTurn}–${endTurn} 轮`);

  // Update story turn counters & step cache window cleanly
  story.lastArchivedTurn = endTurn;
  story.windowStartTurn = Math.max(1, endTurn - 14);
  story.updatedAt = new Date().toISOString();
  await dbAPI.put('stories', story);

  // Atomic sync to 【RP状态】 so anchor NEVER desyncs
  let stateDoc = documents.find((d) => d.docType === 'state');
  if (stateDoc) {
    stateDoc.summary = `状态追踪：当前第 ${endTurn} 轮已归档，剧情停在 ${state.currentTime} ${state.currentLocation}。`;
    stateDoc.content = buildStateDocMarkdown(story, state);
    await dbAPI.saveDocumentWithHistory(stateDoc, `与第 ${startTurn}–${endTurn} 轮归档原子同步`);
  }

  return {
    archived: true,
    chapter: newChap,
    message: `已完成第 ${startTurn}–${endTurn} 轮原子归档，已同步更新【RP状态】锚点，并将阶梯窗口前移至第 ${story.windowStartTurn} 轮以保护缓存。`
  };
}

export function buildMigrationPackage(story, settings, state, chapters, documents, firewallItems, microObjects, foreshadowings) {
  const sortedChaps = [...chapters].sort((a, b) => a.startTurn - b.startTurn);
  const activeRules = (settings.resources || [])
    .filter((r) => (story.resourceOverrides?.[r.id] || r.mode) !== 'off')
    .map((r) => `### 资源 ${r.code}：${r.title}\n${r.content}`)
    .join('\n\n');

  const profileDocs = documents
    .filter((d) => d.docType === 'profile' || d.docType === 'rule' || d.docType === 'custom')
    .map((d) => `### ${d.title}\n${d.content}`)
    .join('\n\n');

  const chronicleText = sortedChaps.length
    ? sortedChaps.map((c) => c.content).join('\n\n')
    : (documents.find((d) => d.docType === 'chronicle')?.content || '（暂无已归档编年史）');

  return `# 完整迁移存档：${story.title}
> 生成时间：${new Date().toLocaleString('zh-CN')}｜累计有效轮次：${story.totalValidTurns}｜已归档轮次：${story.lastArchivedTurn}

---

## 第一部分：现行生效规则、人物图谱与信息差

### 核心底座
${settings.coreSystemPrompt}

${story.customSystemPrompt ? `### 本剧情专属系统提示词\n${story.customSystemPrompt}\n` : ''}
### 现行生效规范（Resources 01–10）
${activeRules}

### 人物与补充资料
${profileDocs || '（无）'}

### 四级信息差防火墙
${firewallItems.filter((f) => f.active).map((f) => `- [${f.category}]（${f.holder} / 第${f.sourceTurn}轮）：${f.content}`).join('\n') || '（无）'}

### 微物理细节账本
${microObjects.map((m) => `- ${m.itemName}｜归属：${m.owner}｜位置：${m.location}｜说明：${m.detail}`).join('\n') || '（无）'}

---

## 第二部分：完整累加编年史（自第 1 轮起全量保留，绝不删减）

${chronicleText}

---

## 第三部分：最新动态世界状态与切入锚点（置尾锁定）

${buildStateDocMarkdown(story, state)}

### 未回收伏笔池
${foreshadowings.filter((f) => f.status === 'active').map((f) => `- ${f.title}（触发条件：${f.triggerCondition}）：${f.detail}`).join('\n') || '（无）'}
`;
}

export function parseImportedChronicle(markdownText) {
  const regex = /(^|\n)(#{2,4}\s*【[^】\n]+】[^\n]*)/g;
  const matches = [...markdownText.matchAll(regex)];
  if (!matches.length) {
    const turnHint = markdownText.match(/第\s*(\d+)\s*轮/);
    const maxTurn = turnHint ? parseInt(turnHint[1], 10) : 0;
    return { chapters: [], maxTurn };
  }
  const chapters = [];
  let maxTurn = 0;
  let runningTurn = 0;
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const startIdx = m.index + (m[1] ? m[1].length : 0);
    const endIdx = i + 1 < matches.length ? matches[i + 1].index : markdownText.length;
    const heading = m[2].trim();
    const content = markdownText.slice(startIdx, endIdx).trim();

    const turnRange = heading.match(/第\s*(\d+)\s*轮?\s*[-–—~至]\s*第?\s*(\d+)\s*轮/);
    let startTurn, endTurn;
    if (turnRange) {
      startTurn = parseInt(turnRange[1], 10);
      endTurn = parseInt(turnRange[2], 10);
      runningTurn = Math.max(runningTurn, endTurn);
    } else {
      const bulletCount = (content.match(/^\s*-\s+/gm) || []).length || 1;
      startTurn = runningTurn + 1;
      endTurn = runningTurn + bulletCount * 5;
      runningTurn = endTurn;
    }
    if (endTurn > maxTurn) maxTurn = endTurn;

    // Try to extract latest date/time hint from last bullet or heading
    const lastBullet = (content.match(/^\s*-\s+[^\n]+/gm) || []).slice(-1)[0] || '';
    const timeMatch = lastBullet.match(/(\d+月\d+日[^）)：\n]*)/);
    chapters.push({
      startTurn,
      endTurn,
      heading,
      endTime: timeMatch ? timeMatch[1].trim() : '',
      endLocation: '',
      endAnchor: lastBullet.replace(/^\s*-\s+/, '').slice(0, 120),
      content
    });
  }
  return { chapters, maxTurn };
}

export function parseThreePartArchive(markdownText) {
  const titleMatch = markdownText.match(/^#\s+([^\n]+)/m);
  const rawTitle = titleMatch ? titleMatch[1].replace(/【RP存档】当前剧情状态[｜|]?/, '').trim() : '导入长剧情';

  const p1Idx = markdownText.search(/^##\s*第一部分/m);
  const p2Idx = markdownText.search(/^##\s*第二部分/m);
  const p3Idx = markdownText.search(/^##\s*第三部分/m);

  let part1 = '';
  let part2 = '';
  let part3Raw = '';

  if (p1Idx >= 0 && p2Idx > p1Idx) {
    part1 = markdownText.slice(p1Idx, p2Idx).trim();
  }
  if (p2Idx >= 0) {
    part2 = (p3Idx > p2Idx ? markdownText.slice(p2Idx, p3Idx) : markdownText.slice(p2Idx)).trim();
  }
  if (p3Idx >= 0) {
    part3Raw = markdownText.slice(p3Idx).trim();
  }

  // Detect misplaced stages appended AFTER Part 3 (e.g. ### 【第十阶段...】)
  let misplacedStages = '';
  let part3Clean = part3Raw;
  const misplacedMatch = part3Raw.match(/\n(#{2,4}\s*【第[^\n]+[\s\S]*)$/);
  if (misplacedMatch) {
    misplacedStages = misplacedMatch[1].trim();
    part3Clean = part3Raw.slice(0, misplacedMatch.index).trim();
    part2 = `${part2}\n\n${misplacedStages}`.trim();
  }

  // Split Part 1 into rules (sections 1 & 2) vs character map (section 3)
  let rulesPrompt = part1;
  let characterProfile = '';
  const charIdx = part1.search(/^###\s*3\.\s*人物/m);
  if (charIdx >= 0) {
    rulesPrompt = part1.slice(0, charIdx).trim();
    characterProfile = part1.slice(charIdx).trim();
  }

  const parsedChron = parseImportedChronicle(part2 || markdownText);

  // Extract Part 3 anchor info
  const p3Time = (part3Clean.match(/【\*\*([^*]+)\*\*】/) || [])[1] || '';
  const p3Headers = [...part3Clean.matchAll(/【\*\*([^*]+)\*\*】/g)].map((m) => m[1]);
  const p3Loc = p3Headers[1] || '';
  const p3StateLine = (part3Clean.match(/现场状态[：:]([^\n]+)/) || [])[1]?.trim() || part3Clean.replace(/^##[^\n]+\n?/, '').trim();

  const latestChap = parsedChron.chapters[parsedChron.chapters.length - 1] || null;
  const hasMisplacedDesync = Boolean(misplacedStages);

  return {
    title: rawTitle || '导入长剧情',
    rulesPrompt,
    characterProfile,
    chronicleFullText: part2,
    chapters: parsedChron.chapters,
    maxTurn: parsedChron.maxTurn,
    part3Anchor: {
      time: p3Time || latestChap?.endTime || '未标注时间',
      location: p3Loc || '未标注地点',
      anchor: p3StateLine
    },
    hasMisplacedDesync,
    latestChapter: latestChap
  };
}

export function parseImportedWorldbook(markdownText, bookName = '导入世界书') {
  const sections = markdownText.split(/\n(?=##+\s+)/).map((s) => s.trim()).filter(Boolean);
  if (sections.length <= 1) {
    return [{
      bookName,
      title: bookName,
      keywords: '',
      alwaysActive: true,
      priority: 10,
      content: markdownText.trim()
    }];
  }
  return sections.map((sec, idx) => {
    const firstLine = sec.split('\n')[0].replace(/^#+\s*/, '').trim();
    const body = sec.split('\n').slice(1).join('\n').trim() || sec;
    const autoKw = firstLine.replace(/[【】《》：:()（）]/g, ' ').trim().split(/\s+/).slice(0, 4).join(',');
    return {
      bookName,
      title: firstLine || `词条 ${idx + 1}`,
      keywords: autoKw,
      alwaysActive: false,
      priority: 10,
      content: body
    };
  });
}
