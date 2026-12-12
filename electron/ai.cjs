/**
 * OpenAI 兼容 API 标签客户端。
 * 不内置任何模型；用户自行配置 Base URL / Key / Model。
 * 未来接入 Ollama 时，只需要把它当成一个 OpenAI 兼容端点，不必改调用层。
 */
'use strict';

const { normalizeAiTags } = require('./tagging.cjs');

function resolveEndpoint(baseUrlRaw) {
  const base = String(baseUrlRaw || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('请先在设置中填写 API 地址');
  if (/\/chat\/completions$/i.test(base)) return base;
  if (/\/v1$/i.test(base)) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

function extractJsonArray(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1));
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // fall through
    }
  }
  try {
    const parsed = JSON.parse(candidate);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // fall through
  }
  // 某些小模型会输出 “标签：A、B、C”，做一次宽松解析。
  return candidate
    .replace(/^[\s\S]*?[:：]/, '')
    .split(/[\n,，、;；]+/)
    .map((item) => item.replace(/^[-*\d.\s"'[\]()]+|["'[\]]+$/g, '').trim())
    .filter((item) => item && item.length <= 24 && !/^[\[{]/.test(item));
}

function extractJsonObject(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      // fall through
    }
  }
  return null;
}

function cleanAnswer(raw) {
  let value = String(raw || '')
    .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
    .trim();
  // 有些模型会把思考过程、计划或自检写在最终回答前面；问答只保留最终结论与依据。
  value = value
    .replace(/^(?:思考过程|思考|推理过程|推理|分析过程|分析|内部思考|内心思考|计划|Reasoning|Thought|Analysis)\s*[:：][\s\S]*?(?=(?:最终回答|最终答案|回答|结论|依据)\s*[:：]|$)/i, '')
    .trim();
  const markerMatch = value.match(/(?:最终回答|最终答案|结论)\s*[:：]/i);
  if (markerMatch && markerMatch.index > 0) {
    const prefix = value.slice(0, markerMatch.index);
    if (/(?:思考|推理|分析|计划|步骤|we need|用户问|让我|首先)/i.test(prefix)) {
      value = value.slice(markerMatch.index).trim();
    }
  }
  const marked = value.match(/^(?:最终回答|最终答案|回答|结论|依据)\s*[:：]\s*([\s\S]+)$/i);
  if (marked?.[1]?.trim()) value = marked[1].trim();
  // 去掉模型偶尔加上的“以下是最终回答”之类开场白，不改变正文。
  value = value.replace(/^(?:以下是|这是)?(?:最终)?回答\s*[:：]\s*/i, '').trim();
  return value.slice(0, 6000);
}

function cleanSummary(raw) {
  let value = String(raw || '')    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!value) return '';
  const sentences = value.match(/[^。！？.!?]+[。！？.!?]?/g) || [];
  const picked = sentences.slice(0, 2).join('').trim();
  return (picked || value).slice(0, 220);
}

function parseTagPayload(text) {
  const object = extractJsonObject(text);
  if (object && (Array.isArray(object.tags) || typeof object.summary === 'string')) {
    return {
      // 新规则：AI 只保留一个最显著标签；空数组表示内容不匹配，不强行归类。
      tags: normalizeAiTags(Array.isArray(object.tags) ? object.tags : [], 1),
      summary: cleanSummary(object.summary),
      valid: true,
    };
  }
  const array = extractJsonArray(text);
  return {
    tags: normalizeAiTags(array || [], 1),
    summary: '',
    valid: Boolean(array),
  };
}

async function chat(config, messages, overrides = {}) {
  const endpoint = resolveEndpoint(config.baseUrl);
  if (!config.apiKey && !/localhost|127\.0\.0\.1/i.test(config.baseUrl)) {
    throw new Error('请先在设置中填写 API Key（本地端点可留空）');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs || 60000);
  const startedAt = Date.now();
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: overrides.temperature ?? config.temperature,
        max_tokens: overrides.maxTokens || config.maxTokens,
        stream: false,
      }),
      signal: controller.signal,
    });
    const text = await response.text();
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const detail =
        payload?.error?.message ||
        payload?.message ||
        text.slice(0, 220) ||
        `HTTP ${response.status}`;
      throw new Error(`API 返回 ${response.status}：${detail}`);
    }
    const message = payload?.choices?.[0]?.message;
    const arrayContent = Array.isArray(message?.content)
      ? message.content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('')
      : '';
    const objectContent =
      message?.content && typeof message.content === 'object' && !Array.isArray(message.content)
        ? String(message.content.text || message.content.content || '')
        : '';
    const rawContent =
      [
        arrayContent,
        objectContent,
        typeof message?.content === 'string' ? message.content : '',
        payload?.choices?.[0]?.text,
        payload?.message?.content,
        payload?.output_text,
      ].find((value) => value !== null && value !== undefined && String(value).trim()) ?? '';
    const content = String(rawContent || '');
    if (!content) throw new Error('API 没有返回可用的文本内容');
    return {
      content: String(content),
      usage: payload.usage || null,
      latencyMs: Date.now() - startedAt,
      model: payload.model || config.model,
    };
  } catch (error) {
    if (error.name === 'AbortError') throw new Error(`API 请求超时（${Math.round((config.timeoutMs || 60000) / 1000)} 秒）`);
    if (/fetch failed|ENOTFOUND|ECONNREFUSED/i.test(error.message)) {
      throw new Error(`无法连接 API：${error.message}`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function buildMessages({ fileName, ext, text, existingTags, language = 'zh', includeSummary = true }) {
  const isZh = language !== 'en';
  const zhLines = [
    '你是一名严谨的本地文档整理助手。',
    includeSummary
      ? '任务：只挑出唯一最贴合文档的显著主题标签，并给出 1-2 句话摘要。'
      : '任务：只挑出唯一最贴合文档的显著主题标签。',
    includeSummary
      ? '只输出 JSON 对象，不要 Markdown，不要解释，格式：{"summary":"1-2句话摘要","tags":["唯一标签"]}'
      : '只输出 JSON 对象，不要 Markdown，不要解释，格式：{"tags":["唯一标签"]}',
    'tags 要求：数组长度只能为 0 或 1；只有文档主题确实匹配才输出；不确定、只提过一次、只是路径/文件名巧合时输出 []。',
    '禁止为了凑数输出多个标签，禁止输出“文档”“文件”“内容”等空泛词；标签 2-8 个汉字（专有名词可保留英文）。',
  ];
  if (includeSummary) {
    zhLines.push('summary 要求：固定 1-2 句话、40-100 个汉字，只概括主旨/结论；禁止大段复制原文，禁止逐段复述。');
    zhLines.push('示例：{"summary":"实验比较了基础 CNN 与预训练 ResNet 在图像分类上的准确率和收敛速度。","tags":["图像分类"]}');
    zhLines.push('不匹配示例：{"summary":"本文记录了一次普通例会的时间与参会人。","tags":[]}');
  } else {
    zhLines.push('示例：{"tags":["图像分类"]}');
    zhLines.push('不匹配示例：{"tags":[]}');
  }
  const enLines = [
    'You are a meticulous local document librarian.',
    includeSummary
      ? 'Pick ONLY the single most salient topical tag and write a 1-2 sentence summary.'
      : 'Pick ONLY the single most salient topical tag.',
    includeSummary
      ? 'Output ONLY a JSON object: {"summary":"1-2 sentences","tags":["single tag"]}. No markdown, no prose.'
      : 'Output ONLY a JSON object: {"tags":["single tag"]}. No markdown, no prose.',
    'tags must contain 0 or 1 item. Return [] when uncertain, when the topic is only mentioned once, or when only the file path matches.',
    'Never pad with multiple tags or generic words like document/file/content.',
  ];
  if (includeSummary) {
    enLines.push('The summary must be exactly 1-2 sentences, 40-100 characters, stating the core purpose or conclusion; do not copy long passages.');
  }
  const system = (isZh ? zhLines : enLines).join('\n');
  const existing = (existingTags || []).map((tag) => tag.name).join('、') || '无';
  const excerpt = String(text || '').slice(0, 12000) || '（无可用正文）';
  const user = isZh
    ? `文件名：${fileName}\n格式：${ext || '未知'}\n已有标签：${existing}\n\n文档内容（可能被截断）：\n${excerpt}`
    : `Filename: ${fileName}\nFormat: ${ext || 'unknown'}\nExisting tags: ${existing}\n\nExcerpt:\n${excerpt}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/**
 * @param {object} config ai config
 * @param {{fileName:string, ext:string, text:string, existingTags?:Array}} input
 */
async function generateTags(config, input, options = {}) {
  if (!config?.enabled) throw new Error('AI 功能尚未开启');
  const includeSummary = options.includeSummary !== false;
  const messages = buildMessages({
    fileName: input.fileName,
    ext: input.ext,
    text: input.text,
    existingTags: input.existingTags,
    language: config.promptLanguage,
    includeSummary,
  });
  let lastError = null;
  // 首次调用偶发返回空内容/无法解析时重试一次；空 tags 但是有摘要属于正常结果。
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await chat(config, messages);
      const parsed = parseTagPayload(result.content);
      const usable = includeSummary
        ? Boolean(parsed.summary) || (parsed.tags.length && attempt === 1)
        : parsed.valid && (parsed.tags.length > 0 || attempt === 1);
      if (usable) {
        return {
          tags: parsed.tags,
          summary: includeSummary ? parsed.summary : '',
          raw: result.content.slice(0, 1000),
          usage: result.usage,
          latencyMs: result.latencyMs,
          model: result.model,
        };
      }
      lastError = new Error('API 返回的内容缺少摘要或标签，请检查模型是否支持 JSON 输出');
    } catch (error) {
      lastError = error;
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 260));
  }
  throw lastError || new Error('AI 摘要生成失败');
}

async function summarizeDocument(config, { fileName, text }) {
  if (!config?.enabled) throw new Error('AI 功能尚未开启');
  const context = String(text || '').slice(0, 18000);
  if (!context.trim()) throw new Error('文档没有可供提炼的正文');
  const messages = [
    {
      role: 'system',
      content: [
        '你是文档摘要助手。只依据用户提供的当前文档原文写摘要。',
        '固定输出 1-2 句话，40-120 个汉字，只概括主旨/结论；禁止大段复制原文，禁止逐段复述，禁止编造。',
        '直接输出摘要文本，不使用 Markdown，不写“本文档”之类套话。',
      ].join('\n'),
    },
    { role: 'user', content: `文档名：${fileName}\n\n文档原文（可能截断）：\n${context}` },
  ];
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await chat(config, messages, { maxTokens: 360 });
      const object = extractJsonObject(result.content);
      const summary = cleanSummary(object?.summary || result.content);
      if (summary) return { summary, usage: result.usage, latencyMs: result.latencyMs, model: result.model };
      lastError = new Error('AI 没有返回可用的摘要');
    } catch (error) {
      lastError = error;
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 260));
  }
  throw lastError || new Error('AI 摘要生成失败');
}

/**
 * 图片/扫描件优先尝试 AI OCR。识别失败时由调用方保持原有“待整理”，不强行改标签。
 */
async function generateImageInsight(config, { fileName, ext, dataUrl, existingTags = [], existingOnly = false }) {
  if (!config?.enabled) throw new Error('AI 功能尚未开启');
  const allowed = (existingTags || []).map((tag) => String(tag.name || '').trim()).filter(Boolean);
  const tagRule = existingOnly
    ? `tags 只能从这些已有标签中选择 0 或 1 个：${allowed.join('、') || '（没有已有标签）'}；禁止创建新标签。`
    : 'tags 最多 1 个，并且必须是图片内容确实匹配的主题；没有可识别文档主题时输出 []。';
  const messages = [
    {
      role: 'system',
      content: [
        '你是一名 OCR 文档识别助手。先识别图片中的可见文字，再基于识别出的文字判断文档主题。',
        '只输出 JSON 对象，不要 Markdown：{"text":"识别出的文字","summary":"1-2句摘要","tags":["标签"]}',
        '如果图片不是文档/扫描件，或没有可读文字，返回 {"text":"","summary":"","tags":[]}。',
        tagRule,
        'summary 只在有可读文字时输出，固定 1-2 句；禁止根据图片外观猜内容。',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        { type: 'text', text: `文件名：${fileName}\n格式：${ext || 'image'}\n请识别并归类。` },
        { type: 'image_url', image_url: { url: dataUrl } },
      ],
    },
  ];
  const result = await chat(config, messages, { maxTokens: 600 });
  const object = extractJsonObject(result.content) || {};
  const text = String(object.text || '').slice(0, 60000);
  const summary = cleanSummary(object.summary);
  let tags = normalizeAiTags(Array.isArray(object.tags) ? object.tags : [], 1);
  if (existingOnly) {
    const allowedKeys = new Set(allowed.map((name) => name.toLowerCase()));
    tags = tags.filter((tag) => allowedKeys.has(tag.name.toLowerCase()));
  }
  if (!text && !summary && !tags.length) {
    throw new Error('AI 未能从图片中识别出文档内容');
  }
  return {
    text,
    summary,
    tags,
    raw: result.content.slice(0, 1000),
    usage: result.usage,
    latencyMs: result.latencyMs,
    model: result.model,
  };
}

/** 批量打标只从现有标签中挑选，不允许新建。 */
async function pickExistingTag(config, { fileName, text, tags }) {
  if (!config?.enabled) throw new Error('AI 功能尚未开启');
  const usable = (tags || []).filter((tag) => tag?.name).slice(0, 160);
  if (!usable.length) return null;
  const list = usable.map((tag) => tag.name).join('、');
  const messages = [
    {
      role: 'system',
      content: [
        '你是严格的文档标签匹配器。只能从给定标签库中选择，不允许创建新标签。',
        '只输出 JSON 对象：{"tag":"标签名"}；没有任何合适标签时输出 {"tag":""}。',
        '只有文档主题确实匹配才选择；不确定、只提一次、只靠文件名巧合时返回空。',
        '绝对不要输出标签库以外的名称。',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `标签库：${list}\n\n文件名：${fileName}\n\n文档正文（截断）：\n${String(text || '').slice(0, 12000)}`,
    },
  ];
  const result = await chat(config, messages, { maxTokens: 80 });
  const object = extractJsonObject(result.content);
  const picked = String(object?.tag || '').trim();
  if (!picked) return null;
  return usable.find((tag) => tag.name.toLowerCase() === picked.toLowerCase()) || null;
}

function selectRelevantText(text, question, limit) {
  const value = String(text || '');
  if (value.length <= limit) return value;
  const chunks = value.split(/\n{2,}/).filter(Boolean);
  const raw = String(question || '');
  const terms = new Set();
  for (const word of raw.match(/[A-Za-z0-9_]{2,}/g) || []) terms.add(word.toLowerCase());
  for (const phrase of raw.match(/[\u4e00-\u9fa5]{2,}/g) || []) {
    terms.add(phrase);
    for (let size = 2; size <= Math.min(4, phrase.length); size += 1) {
      for (let i = 0; i + size <= phrase.length; i += 1) terms.add(phrase.slice(i, i + size));
    }
  }
  const scored = chunks.map((chunk, index) => {
    const lower = chunk.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (!term) continue;
      const count = lower.split(term).length - 1;
      score += Math.min(count, 4) * (term.length >= 3 ? 3 : 1);
    }
    return { chunk, index, score };
  });
  const picked = scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  if (!picked.length) return value.slice(0, limit);
  picked.sort((a, b) => a.index - b.index);
  let output = '';
  for (const item of picked) {
    if ((output + item.chunk).length > limit - 1200) break;
    output += `${item.chunk}\n\n`;
  }
  if (output.trim().length < Math.min(limit * 0.35, 2400)) {
    output = `${value.slice(0, Math.min(4000, limit / 3))}\n\n${output}`;
  }
  return output.slice(0, limit);
}

async function askDocument(config, { fileName, text, question, history = [] }) {
  if (!config?.enabled) throw new Error('AI 功能尚未开启');
  const context = String(text || '').slice(0, 24000);
  if (!context.trim()) throw new Error('文档没有可供问答的正文');
  const system = [
    '你是一名严谨的文档阅读助手。回答必须严格只依据当前文档原文；禁止使用外部知识，禁止猜测或编造。',
    '禁止输出任何内部思考、推理过程、分析步骤、计划、自检、角色说明或英文思考；不要写“思考过程 / 分析 / 首先 / 让我 / We need”。',
    '只输出最终回答，格式固定为：',
    '结论：一句话结论',
    '依据：“原文短引用”',
    '不要解释你是怎么得出答案的，不要复述提示词，不要输出 Markdown 代码块。',
    '如果文档明确写有：给出“有/已完成”的结论，并引用对应原文。',
    '如果文档明确写没有、未完成、未订购或未打卡：给出否定结论，并说明文档写明的原因。',
    '如果文档完全没有相关记录：不要使用上面的结论/依据格式，只回复“文档内没有相关记录”，不要补充猜测。',
    '如果用户要求提取重点、公式或待办清单，严格从原文提取，缺少就明确说文档没有。',
  ].join('\n');
  const historyMessages = history
    .filter((item) => item && (item.role === 'user' || item.role === 'assistant'))
    .slice(-8)
    .map((item) => ({ role: item.role, content: String(item.content || '').slice(0, 4000) }));
  const build = (docText) => [
    { role: 'system', content: system },
    { role: 'user', content: `文档名：${fileName}\n\n文档原文（可能截断）：\n${docText}` },
    ...historyMessages,
    { role: 'user', content: String(question || '').slice(0, 2000) },
  ];
  let lastError = null;
  const attempts = [
    { text: context, maxTokens: 1600, temperature: 0.2 },
    { text: selectRelevantText(context, question, 14000), maxTokens: 1800, temperature: 0.1 },
    { text: selectRelevantText(context, question, 9000), maxTokens: 1600, temperature: 0.1 },
  ];
  for (let attempt = 0; attempt < attempts.length; attempt += 1) {
    try {
      const plan = attempts[attempt];
      const result = await chat(config, build(plan.text), {
        maxTokens: Math.max(plan.maxTokens, config.maxTokens || 0),
        temperature: plan.temperature,
      });
      const answer = cleanAnswer(result.content);
      if (answer) return { answer, usage: result.usage, latencyMs: result.latencyMs, model: result.model };
      lastError = new Error('AI 没有返回可用的回答');
    } catch (error) {
      lastError = error;
    }
    if (attempt < attempts.length - 1) await new Promise((resolve) => setTimeout(resolve, 220));
  }
  if (lastError && /没有返回|empty|空/.test(String(lastError.message || ''))) {
    throw new Error('AI 没有返回可用回答，请重试（可换一个模型或稍后再试）');
  }
  throw lastError || new Error('AI 没有返回可用回答，请重试');
}

async function suggestTagMerges(config, tags) {
  if (!config?.enabled) throw new Error('AI 功能尚未开启');
  const usable = (tags || []).filter((tag) => tag?.name).slice(0, 120);
  if (usable.length < 2) return { suggestions: [], latencyMs: 0, usage: null };
  const list = usable.map((tag) => `${tag.name}（${tag.category || '主题'}，${tag.usage || 0} 篇）`).join('\n');
  const result = await chat(
    config,
    [
      {
        role: 'system',
        content: [
          '你是标签治理助手。识别同义、近义、错别字、繁简/缩写不一致的标签，提出合并建议。',
          '只输出 JSON 数组，不要 Markdown：',
          '[{"canonical":"规范标签名","aliases":["别名1","别名2"],"reason":"简短原因"}]',
          '规则：canonical 与 aliases 必须是下面给出的标签名；每组至少一个别名；最多 8 组；不确定的不要输出。',
          '示例：高数 / 高等数学 -> {"canonical":"高等数学","aliases":["高数"],"reason":"同一学科的不同写法"}',
        ].join('\n'),
      },
      { role: 'user', content: list },
    ],
    { maxTokens: 700 }
  );
  const parsed = extractJsonArray(result.content) || [];
  const names = new Set(usable.map((tag) => tag.name));
  const suggestions = [];
  const seen = new Set();
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const canonical = String(item.canonical || '').trim().slice(0, 24);
    const aliases = Array.isArray(item.aliases)
      ? item.aliases.map((alias) => String(alias || '').trim()).filter((alias) => alias && alias !== canonical && names.has(alias))
      : [];
    if (!canonical || !aliases.length) continue;
    const key = canonical.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push({
      canonical,
      aliases,
      reason: String(item.reason || '').slice(0, 160),
    });
    if (suggestions.length >= 8) break;
  }
  return { suggestions, latencyMs: result.latencyMs, usage: result.usage, model: result.model };
}

async function testConnection(config) {
  if (!config?.baseUrl) throw new Error('请先填写 API 地址');
  const started = Date.now();
  const result = await chat(
    { ...config, timeoutMs: Math.min(config.timeoutMs || 60000, 30000) },
    [
      { role: 'system', content: '只输出 JSON 数组，不要解释。' },
      { role: 'user', content: '输出三个简短中文测试标签，例如 ["连接正常","文档检索","标签测试"]' },
    ],
    { maxTokens: 80 }
  );
  const tags = normalizeAiTags(extractJsonArray(result.content) || [], 5);
  return {
    ok: true,
    latencyMs: Date.now() - started,
    model: result.model,
    sampleTags: tags.map((tag) => tag.name),
    usage: result.usage,
  };
}

module.exports = {
  generateTags,
  summarizeDocument,
  generateImageInsight,
  pickExistingTag,
  testConnection,
  askDocument,
  suggestTagMerges,
  resolveEndpoint,
  extractJsonArray,
  extractJsonObject,
  buildMessages,
};
