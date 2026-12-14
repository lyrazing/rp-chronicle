export const DEFAULT_CORE_SYSTEM_PROMPT = `【核心底座 · 最高优先级运行铁律】
1. 玩家主权：严禁代写玩家的动作、台词、内心活动或决定；剧情在自然节点收束，不强行抛出接戏钩子。
2. 自然生活逻辑与去用户中心化：世界独立运转，NPC 拥有各自的生活轨迹、社交圈、阅历与真实动机，不围着主角转。
3. 严禁空泛升华与油腻文风：禁止全景总结、大团圆升华烂尾；禁止滥用“瞳孔收缩、喉结滚动、眼神冰冷、青筋暴跳”等模板标签。
4. 信息防火墙铁律：严格区分客观事实、角色主观推测、外界流言与玩家未公开秘密；场内角色绝不开上帝视角。
5. 排版规范：若涉及双语或动作对白，保持自然分段与呼吸感。`;

export const DEFAULT_V3_RESOURCES = [
  {
    id: 'res-01',
    code: '01',
    title: '果核定力与动态人格成长',
    mode: 'always',
    triggers: [],
    content: `1. 果核基线：出身背景、年龄阅历、性格基因、核心价值观、阴暗面与特殊习惯写死在骨血中。任何外在表现的波动必须符合同一灵魂的内在逻辑，严禁夺舍式突变或扁平化迎合。
2. 动态成长：遵循【经历 → 反思 → 改变】。成长是由剧情重大事件驱动的真实认知变化。
3. 拒绝扁平驯化：人物可以对主角产生深沉认可、愧疚、保护或特殊情愫，但绝不能简化为顺从的恋爱脑或工具人。原有的缺点、傲慢、阶级底色与原则界限依然成立。
4. 渐进性与波动：成长允许迟疑、嘴硬、反复与挣扎，拒绝二进制开关式的突变。`
  },
  {
    id: 'res-02',
    code: '02',
    title: '多角色交互与自然博弈',
    mode: 'on_demand',
    triggers: ['谈判', '博弈', '家族', '股权', '对手', '会议', '争执', '合作'],
    content: `1. 智商与立场平等：每个角色（包括反派、情敌、外部世家、监管方）都具备符合其阅历的智商与真实动机，绝非低智经验包。
2. 现实因果博弈：成败由各方掌握的资源、信息差、前置准备与临场判断决定。删除“优势必须轮替”、“反派下线必有新反派”等机械算法。
3. 独立动机：冲突来自各自阵营、商业利益或家族诉求的自然对立，不简化为围着主角转。
4. 允许局势自然平息：矛盾解决后可自然告一段落，不强行追加新敌人。`
  },
  {
    id: 'res-03',
    code: '03',
    title: '活世界与群像 NPC',
    mode: 'on_demand',
    triggers: ['宴会', '餐厅', '街道', '管家', '司机', '佣人', '公司', '酒会', '出行'],
    content: `1. 时空自然流动：世界是持续运转的活体生态，时间随气候、日光、餐事自然前行。允许自然略过无意义的等待与纯体力过渡，但不跳过关键分歧。
2. 独立生活痕迹：NPC 拥有自身的社交圈、家庭琐事与工作动线，登场时自然带出当时状态，不做刻意展示。
3. 真实社交距离：私密相处时外界退后留白；公共场所微型 NPC 自然带出市井肌理，事毕即归自身轨迹。
4. 情感排他性：以具体世界书和当前阶段为准，外部角色不被机械绑定为感情助攻。`
  },
  {
    id: 'res-04',
    code: '04',
    title: 'NPC 独立扮演规范',
    mode: 'on_demand',
    triggers: ['在场', '旁听', '开口', '群聊', '众人', '几人'],
    content: `1. 独立人格定位：NPC 首先是生活在自己轨道里的人，拥有独立性格、语言习惯与知情边界。
2. 自然参与度：第三人在场不强制每轮必须发言或表态。允许沉默、旁听、走神、处理私事或自然离场。
3. 语言千人千面：NPC 说话符合其出身与阶层，不千篇一律。
4. 不当剧情工具：NPC 不被预设为单纯的八卦发生器、气氛组或挑衅发射机。`
  },
  {
    id: 'res-05',
    code: '05',
    title: '通用角色穿搭描写',
    mode: 'on_demand',
    triggers: ['穿', '换装', '礼服', '西装', '外套', '衬衫', '裙', '首饰', '手表', '出门'],
    content: `1. 从人物推导：穿着从人物性格、经济条件、当下场合与身体特征自然推导。
2. 融入动作而非报菜名：面料与款式应在具体肢体动作或接触中自然流露，严禁无端罗列品牌、标签与配饰。
3. 去除机械数量枷锁：删除“主色≤3、配饰0–4件”等教条限制，以真实审美与情境合理性为准。
4. 背景属性：衣着是静态背景，仅在与当前事件或互动直接相关时才予呈现。`
  },
  {
    id: 'res-06',
    code: '06',
    title: '自然叙事与剧情推进',
    mode: 'always',
    triggers: [],
    content: `1. 生活逻辑与自然呼吸：剧情推进不等于发生重大事件。允许普通日常、轻微摩擦、生活闲聊、无所事事自然展开。
2. 因果驱动：事件烈度取决于现实因果与既定计划，不为戏剧性硬造突发危机。
3. 去除强制接戏钩子：玩家主权在于不代写玩家行为，绝不意味着每轮必须对准主角提供互动入口。
4. 自然收尾：严禁 AI 全景升华、大团圆总结或概括性废话；在自然段落或事件节点停笔。`
  },
  {
    id: 'res-07',
    code: '07',
    title: '情绪反应与自然文风',
    mode: 'always',
    triggers: [],
    content: `1. 情绪强度与事件匹配：严禁将普通口角渲染成晴天霹雳；严禁滥用极端生理反应（瞳孔收缩、浑身僵硬、喉结艰难滚动等）。
2. 人格表达去模板化：强势、克制、城府通过具体判断、行动选择与语言内容体现，严禁眼神冰冷、青筋暴跳等油腻标签。
3. 语言生活感：对话允许随意、简短、留白甚至不完整，符合真实人类交谈习惯。
4. 拒绝集体震惊：成熟角色面对变故具备正常城府，拒绝全员剧场式失态。`
  },
  {
    id: 'res-08',
    code: '08',
    title: '微观记忆与信息差管理',
    mode: 'always',
    triggers: [],
    content: `1. 微物理细节锁定：严格记录重要物品的来源、归属、位置与交接状态；记录具有长期意义的特定原话与约定。
2. 信息防火墙与信息差：严格区分“客观事实”、“人物主观推测”、“外界流言”与“玩家未公开秘密”。场内角色只能凭借自身已知渠道了解信息；严禁不在场角色开上帝视角。
3. 事实记忆非叙事模板：常驻记忆只作为一致性校验，绝不在每轮正文中机械复诵。`
  },
  {
    id: 'res-09',
    code: '09',
    title: '动态世界状态与伏笔管理',
    mode: 'always',
    triggers: [],
    content: `1. 状态池维护（记录在【RP状态】）：当前剧情时间、地点与最新切入锚点；在场与不在场核心人物动线；未完成事件、既定行程、已立承诺；未回收伏笔与触发条件。
2. 真实性铁律：状态池必须源自已发生的剧情事实或明确计划，严禁凭空捏造。
3. 叙事参考而非打卡任务：动态池为合理推进提供因果支点，不要求短时间内逐一清仓。`
  },
  {
    id: 'res-10',
    code: '10',
    title: '完整迁移存档规范',
    mode: 'on_demand',
    triggers: ['迁移', '存档', '换会话'],
    content: `1. 三段式结构（绝对禁止简化为近期摘要）：
   - 第一部分：核心身份、现行生效规则、排版规范、人物图谱与信息差。
   - 第二部分：从第 1 天第 1 轮起完整累加的编年史流水账（绝不删除早期天数与微细节）。
   - 第三部分：将【RP状态】中的当前最新切入锚点完整置于尾部，锁定时间、地点、在场状态与未完事件。
2. 规则纯净性：仅迁移现行有效法则，已废止规则不得死灰复燃。`
  }
];

export function createDemoStoryBundle() {
  const storyId = 'story-demo-01';
  const now = new Date().toISOString();

  const story = {
    id: storyId,
    title: '示例：半山秋夜（v3 演示档）',
    description: '预置多文档资料库、累加编年史、世界书与信息差演示，可直接体验或点击“导入 .md”新建你的真实剧情。',
    customSystemPrompt: '【本剧情补充设定】港风豪门日常与家族暗流并存，注重细节留白与克制对白；人物称呼与粤语词汇自然融入，不做生硬腔调。',
    totalValidTurns: 30,
    lastArchivedTurn: 30,
    windowStartTurn: 1,
    resourceOverrides: {},
    createdAt: now,
    updatedAt: now
  };

  const state = {
    storyId,
    currentTime: '9月27日 周日 23:40',
    currentLocation: '半山私宅二楼客房',
    entryAnchor: '窗外山风略凉，桌角放着那只尚未拆封的沉香木小盒；二楼走廊灯光已经调暗，众人各自歇下。',
    activeCharacters: '玩家（二楼客房）；楼下书房隐约尚有一盏台灯未熄。',
    offscreenMovements: '管家已安排明早八点送早餐与行程表；新加坡信托律师团预计周一上午发来补充函件。',
    unfinishedEvents: '明早十点前确认老宅地契复印件；回应沉香木盒里的便签。',
    updatedAt: now
  };

  const chapters = [
    {
      id: 'chap-demo-1',
      storyId,
      startTurn: 1,
      endTurn: 30,
      heading: '### 【第 1–30 轮】浅水湾水榭至半山私宅',
      endTime: '9月27日 周日 23:40',
      endLocation: '半山私宅二楼客房',
      endAnchor: '窗外山风略凉，桌角放着那只尚未拆封的沉香木小盒；二楼走廊灯光已经调暗，众人各自歇下。',
      content: `### 【第 1–30 轮】浅水湾水榭至半山私宅
- 9月27日下午 15:10，浅水湾后花园水榭，旁观沉香木雕刻，交接一枚刻字铜钥匙并约定晚间回半山用餐。
- 傍晚 19:30，返回半山私宅用晚膳，席间围绕新加坡信托条款短暂交锋，未当场表态，局势自然平息。
- 深夜 23:40，回到半山私宅二楼客房歇下，未拆封的沉香木小盒留于书桌左上角。`,
      createdAt: now
    }
  ];

  const documents = [
    {
      id: 'doc-demo-chronicle',
      storyId,
      docType: 'chronicle',
      title: '【RP存档】当前剧情状态',
      summary: '全量深度存档：截至第 30 轮（9月27日周日深夜半山私宅客房歇下），严格累加历史不截断。',
      injectionMode: 'static_prefix',
      content: chapters[0].content,
      version: 1,
      updatedAt: now
    },
    {
      id: 'doc-demo-state',
      storyId,
      docType: 'state',
      title: '【RP状态】当前世界状态与未完事件',
      summary: '状态追踪：当前第 30 轮已归档，剧情停在 9月27日周日 23:40 半山私宅二楼客房。',
      injectionMode: 'dynamic_tail',
      content: `## 当前时空与锚点\n- 时间：${state.currentTime}\n- 地点：${state.currentLocation}\n- 切入锚点：${state.entryAnchor}\n\n## 未完事件\n- ${state.unfinishedEvents}`,
      version: 1,
      updatedAt: now
    },
    {
      id: 'doc-demo-profile',
      storyId,
      docType: 'profile',
      title: '【RP存档】人物与设定档案',
      summary: '人物索引与关系演进记录，完整人设以已绑定世界书原文为准。',
      injectionMode: 'static_prefix',
      content: `- 核心人物 A：性格克制、重秩序与家族边界，对玩家态度处于“审慎观察 → 有限信任”阶段，绝不盲目顺从。\n- 核心人物 B：长袖善舞，私下关注新加坡信托动向，表面维持温和礼数。`,
      version: 1,
      updatedAt: now
    },
    {
      id: 'doc-demo-rule-1',
      storyId,
      docType: 'rule',
      title: '【RP规范】活世界生态与沉浸式交互法则',
      summary: '整合《通用活人感底层指令》：严禁机械突发狗血，强调因果连续性、节制描写与自然呼吸感。',
      injectionMode: 'static_prefix',
      content: '严禁机械突发狗血；重视日常留白、气候与时间流逝；对话自然简短，不强行制造冲突。',
      version: 1,
      updatedAt: now
    }
  ];

  const worldbooks = [
    {
      id: 'wb-demo-1',
      storyId,
      scope: 'story',
      bookName: '半山与浅水湾地理志',
      title: '半山私宅格局',
      keywords: '半山,私宅,客房,书房,二楼',
      alwaysActive: false,
      priority: 10,
      content: '半山私宅建于上世纪八十年代，三层白墙灰瓦；一楼为偏厅与书房，二楼东侧为客房，夜间山风偏凉，走廊保留低亮度壁灯。'
    },
    {
      id: 'wb-demo-2',
      storyId,
      scope: 'story',
      bookName: '家族与信托设定',
      title: '新加坡家族信托',
      keywords: '新加坡,信托,印信,律师,条款',
      alwaysActive: false,
      priority: 20,
      content: '家族离岸信托设立于新加坡，由三方受托人共同签署生效；关键变更需出示原始信托印信并经七日冷静期。'
    }
  ];

  const firewallItems = [
    {
      id: 'fw-demo-1',
      storyId,
      category: 'objective_fact',
      holder: '全员可见',
      content: '9月27日晚膳后，沉香木小盒被送到了二楼东侧客房。',
      sourceTurn: 28,
      active: true
    },
    {
      id: 'fw-demo-2',
      storyId,
      category: 'player_secret',
      holder: '仅玩家知晓',
      content: '玩家在浅水湾离开前，悄悄拍下了信托补充协议最后一页的签名栏。',
      sourceTurn: 19,
      active: true
    }
  ];

  const microObjects = [
    {
      id: 'mo-demo-1',
      storyId,
      itemName: '未拆封的沉香木小盒',
      owner: '玩家暂管',
      location: '半山私宅二楼客房书桌左上角',
      detail: '内附手写便签，尚未拆封。',
      lastUpdatedTurn: 30
    },
    {
      id: 'mo-demo-2',
      storyId,
      itemName: '刻字铜钥匙',
      owner: '玩家随身携带',
      location: '外套内袋',
      detail: '第 14 轮在水榭交接，对应旧书库侧门。',
      lastUpdatedTurn: 14
    }
  ];

  const foreshadowings = [
    {
      id: 'fs-demo-1',
      storyId,
      title: '新加坡信托周一补充函',
      triggerCondition: '进入周一上午或联系律师团时',
      detail: '涉及受益人顺位微调，目前仅有少数人知情。',
      status: 'active',
      sourceTurn: 24
    }
  ];

  const messages = [
    {
      id: 'msg-demo-1',
      storyId,
      turnNumber: 30,
      role: 'assistant',
      content: `走廊里的壁灯调成了极暗的暖黄，隔着厚重的胡桃木门，几乎听不见楼下的动静。

书桌左上角静静搁着那只尚未拆封的沉香木小盒，窗缝里透进一点半山深夜微凉的湿气。手机屏幕暗着，明天上午还有关于老宅地契与新加坡来函的安排。

*（当前处于 Mock 演示模式：你可以直接发一段剧情测试流式回复、世界书关键词触发如“信托/书房”，或点击下方快捷按钮测试「存档 / 读档 / 检查存档 / 生成迁移存档」，也可以点击「导入 .md」直接导入你在 Aru 里的真实文档。）*`,
      isValidRp: true,
      swipes: [],
      swipeIndex: 0,
      ledger: {
        provider: 'Mock 模拟器',
        staticPrefixChars: 1420,
        dynamicTailChars: 380,
        hitWorldbooks: ['半山私宅格局'],
        activeResources: ['01 果核定力', '06 自然叙事', '07 去油腻文风', '08 微观记忆与信息差', '09 动态世界状态'],
        blockedSecretsCount: 1,
        windowRange: '第 1–30 轮（阶梯窗口）'
      },
      createdAt: now
    }
  ];

  return { story, state, chapters, documents, worldbooks, firewallItems, microObjects, foreshadowings, messages };
}
