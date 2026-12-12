import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cpu,
  Database,
  Eye,
  EyeOff,
  FolderCog,
  FolderOpen,
  FolderPlus,
  HardDrive,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Type,
  WandSparkles,
  X,
} from 'lucide-react';
import type { AppConfig, Bootstrap, TypographyConfig } from '../types';
import { Switch, Segmented } from '../components/Modal';
import { useToast } from '../components/Toast';
import { errorMessage, formatBytes } from '../lib/format';
import { applyTypography, DEFAULT_TYPOGRAPHY } from '../lib/typography';

interface SettingsViewProps {
  boot: Bootstrap;
  onRefresh: () => Promise<void>;
  onPickRoot: () => void;
  onLoadDemo: () => void;
}

export function SettingsView({ boot, onRefresh, onPickRoot, onLoadDemo }: SettingsViewProps) {
  const [draft, setDraft] = useState<AppConfig>(() => structuredClone(boot.config));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; latencyMs: number; model: string; sampleTags: string[] } | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [autoSavedAt, setAutoSavedAt] = useState<number | null>(null);
  const aiRef = useRef(draft.ai);
  const typographyRef = useRef(draft.typography);
  const uiRef = useRef(draft.ui);
  const didMount = useRef(false);
  const autoSaveTimer = useRef(0);
  const dirtyRef = useRef(false);
  const toast = useToast();

  aiRef.current = draft.ai;
  typographyRef.current = draft.typography;
  uiRef.current = draft.ui;

  useEffect(() => {
    setDraft((prev) => ({
      ...prev,
      libraryRoots: boot.config.libraryRoots,
      libraryRoot: boot.config.libraryRoot,
    }));
  }, [boot.config.libraryRoots, boot.config.libraryRoot]);

  const setAi = <K extends keyof AppConfig['ai']>(key: K, value: AppConfig['ai'][K]) => {
    setDraft((prev) => ({ ...prev, ai: { ...prev.ai, [key]: value } }));
  };

  const setUi = <K extends keyof AppConfig['ui']>(key: K, value: AppConfig['ui'][K]) => {
    const nextUi = { ...draft.ui, [key]: value };
    setDraft((prev) => ({ ...prev, ui: { ...prev.ui, [key]: value } }));
    if (key === 'hideHelpText') {
      document.documentElement.dataset.hints = value ? 'off' : 'on';
    }
    if (key === 'animations') {
      document.documentElement.dataset.motion = value ? 'on' : 'off';
    }
    // 关闭行为会被主进程在下一次关闭窗口时立即读取，不能只依赖 700ms 自动保存。
    if (key === 'closeBehavior') {
      window.kura
        .saveConfig({ ui: nextUi })
        .then(() => onRefresh())
        .catch((error) => toast('关闭设置保存失败', { tone: 'error', detail: errorMessage(error) }));
    }
  };

  // API 配置是全局的：编辑后自动保存。即使用户直接点侧边栏“添加文件夹”离开设置页，
  // 也不会因为组件卸载而丢失 Key / 地址 / 模型。
  useEffect(() => {
    if (!didMount.current) {
      didMount.current = true;
      return;
    }
    dirtyRef.current = true;
    window.clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = window.setTimeout(async () => {
      try {
        await window.kura.saveConfig({ ai: aiRef.current, typography: typographyRef.current, ui: uiRef.current });
        dirtyRef.current = false;
        setAutoSavedAt(Date.now());
        await onRefresh();
      } catch (error) {
        // 自动保存失败不能被静默吞掉，否则用户会误以为设置已经生效。
        toast('设置自动保存失败', { tone: 'error', detail: errorMessage(error) });
      }
    }, 700);
    return () => window.clearTimeout(autoSaveTimer.current);
  }, [draft.ai, draft.typography, draft.ui]);

  useEffect(() => {
    return () => {
      if (dirtyRef.current) {
        window.kura.saveConfig({ ai: aiRef.current, typography: typographyRef.current, ui: uiRef.current }).catch(() => {});
      }
    };
  }, []);

  const setTypography = (next: TypographyConfig) => {
    applyTypography(next);
    setDraft((prev) => ({ ...prev, typography: next }));
    dirtyRef.current = true;
  };

  const setGlobalScale = (value: number) => {
    setTypography({ ...draft.typography, globalScale: value });
  };

  const setSectionScale = (section: keyof TypographyConfig['sections'], value: number) => {
    setTypography({
      ...draft.typography,
      sections: { ...draft.typography.sections, [section]: value },
    });
  };

  const resetTypography = () => {
    setTypography(structuredClone(DEFAULT_TYPOGRAPHY));
  };

  const save = async () => {
    setSaving(true);
    try {
      const result = await window.kura.saveConfig(draft);
      setDraft(result.config);
      applyTypography(result.config.typography);
      dirtyRef.current = false;
      await onRefresh();
      toast('设置已保存', { tone: 'success', detail: '配置写入 FilePocketData/config.json；资料库文件未被修改。' });
    } catch (error) {
      toast('保存设置失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    setTestError(null);
    try {
      const result = await window.kura.ai.test(draft.ai);
      setTestResult(result);
      toast('API 连接成功', { tone: 'success', detail: `${result.model} · ${result.latencyMs} ms` });
    } catch (error) {
      setTestError(errorMessage(error));
      toast('API 连接失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setTesting(false);
    }
  };

  const rescan = async () => {
    setRescanning(true);
    try {
      const result = await window.kura.library.rescan();
      await onRefresh();
      toast(`扫描完成，索引 ${result.result.indexed} 个文件`, { tone: 'success' });
    } catch (error) {
      toast('扫描失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setRescanning(false);
    }
  };

  const openPath = async (kind: 'data' | 'config' | 'root') => {
    try {
      const result =
        kind === 'data'
          ? await window.kura.openDataDir()
          : kind === 'config'
            ? await window.kura.openConfigFile()
            : await window.kura.library.openRoot();
      if (!result.ok) throw new Error(result.error || '无法打开路径');
    } catch (error) {
      toast('无法打开路径', { tone: 'error', detail: errorMessage(error) });
    }
  };

  const themeChange = async (theme: 'light' | 'dark' | 'system') => {
    setDraft((prev) => ({ ...prev, theme }));
    await window.kura.saveConfig({ theme });
    await onRefresh();
  };

  return (
    <div className="view settings-view">
      <header className="view-head">
        <div className="view-title">
          <span className="eyebrow">
            <span className="eyebrow-rule" />
            PREFERENCES
          </span>
          <h1>设置</h1>
          <p>索引、标签与配置保存在 FilePocketData；不会自动迁移原始文档。API Key 仅在你自己的电脑上。</p>
        </div>
        <div className="view-actions">
          <button type="button" className="button primary" onClick={save} disabled={saving}>
            {saving ? <LoaderCircle size={15} className="spin" /> : <Save size={15} />}
            {saving ? '保存中…' : '保存设置'}
          </button>
        </div>
      </header>

      <div className="settings-layout">
        <div className="settings-main">
          <section className="settings-card" id="settings-ai">
            <header className="settings-card-head">
              <span className="settings-icon violet"><Sparkles size={18} /></span>
              <div>
                <h2>AI 能力（全局）</h2>
                <p>标签、摘要、问答和标签规整共用同一套 AI API。</p>
              </div>
              <Switch checked={draft.ai.enabled} onChange={(value) => setAi('enabled', value)} label="开启全局 AI 功能" />
            </header>
            <div className="security-warning">
              <strong>AI 与数据安全提示</strong>
              <p>开启 AI 后，文档片段和 OCR 图片会发送到你配置的 API 服务；API Key 以明文保存在配置文件中。请勿直接分享或上传 FilePocketData 文件夹。</p>
            </div>

            <div className={`settings-section ${draft.ai.enabled ? '' : 'muted'}`}>
              <div className="global-config-note">
                API 配置全局持久化保存；添加或切换资料库文件夹不会清空这一组设置。
                {autoSavedAt ? <span> 已自动保存 {new Date(autoSavedAt).toLocaleTimeString()}</span> : null}
              </div>
              <div className="form-row two">
                <label className="field">
                  <span>API 地址（Base URL）</span>
                  <textarea
                    rows={2}
                    className="compact-textarea"
                    value={draft.ai.baseUrl}
                    onChange={(event) => setAi('baseUrl', event.target.value)}
                    placeholder="https://api.deepseek.com/v1"
                  />
                  <small>默认 DSH / DeepSeek（https://api.deepseek.com/v1），也支持任意 OpenAI 兼容地址。</small>
                </label>
                <label className="field">
                  <span>模型</span>
                  <input value={draft.ai.model} onChange={(event) => setAi('model', event.target.value)} placeholder="deepseek-flash" />
                  <small>默认 deepseek-flash，可按服务商实际模型名修改</small>
                </label>
              </div>
              <label className="field">
                <span>API Key</span>
                <div className="secret-field">
                  <KeyRound size={15} />
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={draft.ai.apiKey}
                    onChange={(event) => setAi('apiKey', event.target.value)}
                    placeholder="sk-…（本地端点可留空）"
                    autoComplete="off"
                  />
                  <button type="button" className="icon-button" onClick={() => setShowKey((prev) => !prev)} aria-label="显示或隐藏密钥">
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <small>密钥保存于本地 config.json。请勿把包含密钥的配置提交到 Git。</small>
              </label>

              <div className="form-row three">
                <label className="field">
                  <span>Temperature</span>
                  <div className="range-field">
                    <input
                      type="range"
                      min="0"
                      max="1.5"
                      step="0.1"
                      value={draft.ai.temperature}
                      onChange={(event) => setAi('temperature', Number(event.target.value))}
                    />
                    <em>{draft.ai.temperature.toFixed(1)}</em>
                  </div>
                </label>
                <label className="field">
                  <span>最大 Token</span>
                  <input
                    type="number"
                    min="64"
                    max="4000"
                    value={draft.ai.maxTokens}
                    onChange={(event) => setAi('maxTokens', Number(event.target.value))}
                  />
                </label>
                <label className="field">
                  <span>超时（秒）</span>
                  <input
                    type="number"
                    min="5"
                    max="300"
                    value={Math.round(draft.ai.timeoutMs / 1000)}
                    onChange={(event) => setAi('timeoutMs', Number(event.target.value) * 1000)}
                  />
                </label>
              </div>

              <div className="settings-two-col">
                <div className="setting-toggle-row">
                  <div>
                    <strong>导入后自动调用 AI</strong>
                    <span>仅对扫描到的新文件执行，生成单一最匹配标签与 1–2 句摘要，会消耗你的 API 额度。</span>
                  </div>
                  <Switch checked={draft.ai.autoTagOnImport} onChange={(value) => setAi('autoTagOnImport', value)} label="自动 AI 标签" />
                </div>
                <div className="setting-toggle-row">
                  <div>
                    <strong>标签语言</strong>
                    <span>AI 输出标签的首选语言。</span>
                  </div>
                  <Segmented
                    value={draft.ai.promptLanguage}
                    onChange={(value) => setAi('promptLanguage', value)}
                    options={[
                      { value: 'zh', label: '中文' },
                      { value: 'en', label: 'English' },
                    ]}
                    className="mini-segmented"
                  />
                </div>
              </div>

              <div className="request-preview">
                <span>请求参数预览</span>
                <code>
                  {JSON.stringify(
                    {
                      model: draft.ai.model,
                      temperature: draft.ai.temperature,
                      max_tokens: draft.ai.maxTokens,
                      stream: false,
                    },
                    null,
                    0
                  )}
                </code>
              </div>

              <div className="settings-actions">
                <button type="button" className="button soft" onClick={test} disabled={testing || !draft.ai.baseUrl}>
                  {testing ? <LoaderCircle size={14} className="spin" /> : <WandSparkles size={14} />}
                  {testing ? '正在连接…' : '测试 API 连接'}
                </button>
                {!draft.ai.enabled ? <span className="settings-hint">开启后才会在主界面显示 AI 操作。</span> : null}
              </div>

              {testResult ? (
                <div className="test-result success">
                  <Check size={15} />
                  <div>
                    <strong>连接成功 · {testResult.model} · {testResult.latencyMs} ms</strong>
                    <div className="test-tags">
                      {testResult.sampleTags.map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
              {testError ? (
                <div className="test-result error">
                  <X size={15} />
                  <div>
                    <strong>连接失败</strong>
                    <p>{testError}</p>
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          <section className="settings-card" id="settings-library">
            <header className="settings-card-head">
              <span className="settings-icon teal"><FolderCog size={18} /></span>
              <div>
                <h2>总资料库来源</h2>
                <p>所有来源合并为同一个资料库；只建立索引，不移动或重命名文件。</p>
              </div>
            </header>
            <div className="settings-section">
              <div className="root-sources compact">
                <div className="root-sources-head">
                  <div>
                    <span>总资料库文件夹</span>
                    <strong>{(boot.config.libraryRoots || []).length} 个位置</strong>
                  </div>
                  <button type="button" className="button ghost small" onClick={onPickRoot}>
                    <FolderPlus size={14} /> 添加文件夹
                  </button>
                </div>
                <p className="root-sources-note">
                  在左侧「总资料库」二级菜单中切换文件夹视图，或单独删除某一条文件夹记录。
                  首次启动只自动扫描「下载 / 图片 / 音乐 / 视频」的根层文件，不扫描桌面、文档、整个用户目录或整个 C 盘。
                  切换文件夹不会丢失其他文件夹的索引；删除记录只移除索引，原文件始终不动。
                </p>
              </div>

              <div className="settings-two-col">
                <div className="setting-toggle-row">
                  <div>
                    <strong>实时监控新文件</strong>
                    <span>所有来源使用文件系统事件，发现新增/修改时更新索引。</span>
                  </div>
                  <Switch
                    checked={draft.watch.enabled}
                    onChange={(value) => setDraft({ ...draft, watch: { ...draft.watch, enabled: value } })}
                    label="实时监控"
                  />
                </div>
                <div className="setting-toggle-row">
                  <div>
                    <strong>跳过隐藏文件/目录</strong>
                    <span>避免索引 .git、.ssh、.env 等隐藏内容。</span>
                  </div>
                  <Switch
                    checked={draft.skipHidden}
                    onChange={(value) => setDraft({ ...draft, skipHidden: value })}
                    label="跳过隐藏文件"
                  />
                </div>
              </div>

              <div className="settings-two-col">
                <div className="setting-toggle-row">
                  <div>
                    <strong>轮询模式</strong>
                    <span>网络盘或 events 失效时开启，会增加磁盘访问。</span>
                  </div>
                  <Switch
                    checked={draft.watch.usePolling}
                    onChange={(value) => setDraft({ ...draft, watch: { ...draft.watch, usePolling: value } })}
                    label="轮询监控"
                  />
                </div>
                <label className="field">
                  <span>忽略目录（逗号分隔）</span>
                  <textarea
                    rows={2}
                    className="compact-textarea"
                    value={draft.ignoredDirs.join(', ')}
                    onChange={(event) =>
                      setDraft({ ...draft, ignoredDirs: event.target.value.split(',').map((item) => item.trim()).filter(Boolean) })
                    }
                  />
                </label>
              </div>

              <div className="form-row two">
                <label className="field">
                  <span>防抖延迟（毫秒）</span>
                  <input
                    type="number"
                    min={200}
                    max={10000}
                    value={draft.watch.debounceMs}
                    onChange={(event) => setDraft({ ...draft, watch: { ...draft.watch, debounceMs: Number(event.target.value) } })}
                  />
                </label>
                <label className="field">
                  <span>正文提取上限（MB）</span>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={draft.scan.maxContentFileSizeMB}
                    onChange={(event) => setDraft({ ...draft, scan: { ...draft.scan, maxContentFileSizeMB: Number(event.target.value) } })}
                  />
                </label>
              </div>

              <div className="settings-actions">
                <button type="button" className="button soft small" onClick={rescan} disabled={rescanning}>
                  {rescanning ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
                  立即重新扫描
                </button>
                <button type="button" className="button ghost small" onClick={() => openPath('root')}>
                  <FolderOpen size={14} /> 打开资料库
                </button>
                {boot.status.lastScanAt ? (
                  <span className="settings-hint">上次扫描：{new Date(boot.status.lastScanAt).toLocaleString()}</span>
                ) : null}
              </div>
            </div>
          </section>

          <section className="settings-card">
            <header className="settings-card-head">
              <span className="settings-icon coral"><Trash2 size={18} /></span>
              <div>
                <h2>回收站策略</h2>
                <p>只对“软件回收站中的标记删除项”计时，永远不会自动删文件。</p>
              </div>
            </header>
            <div className="settings-section">
              <div className="form-row two">
                <label className="field">
                  <span>保留天数</span>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={draft.trashRetentionDays}
                    onChange={(event) => setDraft({ ...draft, trashRetentionDays: Number(event.target.value) })}
                  />
                  <small>到期后仅提示确认；可选择仅移除索引或永久删除原文件。</small>
                </label>
                <label className="field">
                  <span>预览大小上限（MB）</span>
                  <input
                    type="number"
                    min={1}
                    max={1024}
                    value={draft.preview.maxFileSizeMB}
                    onChange={(event) => setDraft({ ...draft, preview: { ...draft.preview, maxFileSizeMB: Number(event.target.value) } })}
                  />
                  <small>超过上限会提示使用系统程序打开，不会修改文件。</small>
                </label>
              </div>
              <div className="safety-note">
                <ShieldCheck size={16} />
                <p>
                  默认删除只标记索引，原文件不变。只有点击「移入系统回收站」才会调用 Windows API；
                  只有点击「永久删除文件」并在二次确认中勾选确认项，才会物理删除。
                </p>
              </div>
            </div>
          </section>

          <section className="settings-card" id="settings-font">
            <header className="settings-card-head">
              <span className="settings-icon violet"><Type size={18} /></span>
              <div>
                <h2>字体大小</h2>
                <p>先调整全局字号，再按板块微调。修改会立即预览并自动保存。</p>
              </div>
              <button type="button" className="button ghost small" onClick={resetTypography}>
                <RotateCcw size={13} /> 恢复默认
              </button>
            </header>
            <div className="settings-section">
              <div className="font-global-row">
                <div>
                  <strong>全局字号</strong>
                  <span>影响整个界面；板块字号会在此基础上叠加。</span>
                </div>
                <div className="font-slider">
                  <input
                    type="range"
                    min="0.8"
                    max="1.35"
                    step="0.01"
                    value={draft.typography.globalScale}
                    onChange={(event) => setGlobalScale(Number(event.target.value))}
                  />
                  <em>{Math.round(draft.typography.globalScale * 100)}%</em>
                </div>
              </div>

              <div className="font-section-grid">
                {[
                  ['sidebar', '侧边栏'],
                  ['library', '资料库 / 卡片 / 列表'],
                  ['tags', '标签墙 / 标签库'],
                  ['detail', '文档详情 / 预览'],
                  ['settings', '设置页'],
                ].map(([key, label]) => {
                  const sectionKey = key as keyof TypographyConfig['sections'];
                  return (
                    <label className="font-slider-row" key={key}>
                      <span>{label}</span>
                      <div className="font-slider">
                        <input
                          type="range"
                          min="0.8"
                          max="1.35"
                          step="0.01"
                          value={draft.typography.sections[sectionKey]}
                          onChange={(event) => setSectionScale(sectionKey, Number(event.target.value))}
                        />
                        <em>{Math.round(draft.typography.sections[sectionKey] * 100)}%</em>
                      </div>
                    </label>
                  );
                })}
              </div>
              <div className="settings-hint">字体设置会自动保存；如果对字号不满意，可以一键恢复默认。</div>
            </div>
          </section>

          <section className="settings-card">
            <header className="settings-card-head">
              <span className="settings-icon gold"><Cpu size={18} /></span>
              <div>
                <h2>外观</h2>
                <p>选择界面主题，只影响 FilePocket 本身。</p>
              </div>
            </header>
            <div className="settings-section">
              <div className="theme-options">
                {[
                  { value: 'light' as const, label: '浅色' },
                  { value: 'dark' as const, label: '深色' },
                  { value: 'system' as const, label: '跟随系统' },
                ].map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`theme-option ${draft.theme === item.value ? 'active' : ''}`}
                    onClick={() => themeChange(item.value)}
                  >
                    <span className={`theme-preview theme-${item.value}`}>
                      <i /><i /><i />
                    </span>
                    <strong>{item.label}</strong>
                    {draft.theme === item.value ? <Check size={13} /> : null}
                  </button>
                ))}
              </div>
              <div className="setting-toggle-row">
                <div>
                  <strong>隐藏界面辅助小字说明</strong>
                  <span>隐藏标签、AI 提示等辅助说明文字，只保留核心信息与操作；会自动保存。</span>
                </div>
                <Switch
                  checked={draft.ui.hideHelpText}
                  onChange={(value) => setUi('hideHelpText', value)}
                  label="隐藏界面辅助小字说明"
                />
              </div>
              <div className="setting-toggle-row">
                <div>
                  <strong>弹性交互动画</strong>
                  <span>关闭后停止弹性过渡和关键帧动画，可降低渲染开销。</span>
                </div>
                <Switch
                  checked={draft.ui.animations}
                  onChange={(value) => setUi('animations', value)}
                  label="弹性交互动画"
                />
              </div>
              <div className="setting-toggle-row">
                <div>
                  <strong>关闭主窗口时</strong>
                  <span>首次关闭会询问并保存默认行为；也可以在这里直接修改。</span>
                </div>
                <Segmented
                  value={draft.ui.closeBehavior}
                  onChange={(value) => setUi('closeBehavior', value)}
                  options={[
                    { value: 'ask', label: '每次询问' },
                    { value: 'tray', label: '最小化托盘' },
                    { value: 'quit', label: '直接退出' },
                  ]}
                  className="mini-segmented"
                />
              </div>
            </div>
          </section>
        </div>

        <aside className="settings-side">
          <section className="settings-side-card">
            <h3><Database size={15} /> 本地数据</h3>
            <div className="side-kv">
              <span>数据库</span>
              <code title={boot.paths.databasePath}>{boot.paths.databasePath}</code>
            </div>
            <div className="side-kv">
              <span>配置</span>
              <code title={boot.paths.configPath}>{boot.paths.configPath}</code>
            </div>
            <div className="side-kv">
              <span>索引文件</span>
              <strong>{boot.stats.totalFiles} 个</strong>
            </div>
            <div className="side-kv">
              <span>存储占用</span>
              <strong>{formatBytes(boot.stats.totalSize)}</strong>
            </div>
            <div className="side-actions">
              <button type="button" className="button ghost small full" onClick={() => openPath('data')}>
                <HardDrive size={14} /> 打开数据目录
              </button>
              <button type="button" className="button ghost small full" onClick={() => openPath('config')}>
                <FolderCog size={14} /> 打开 config.json
              </button>
              <button type="button" className="button ghost small full" onClick={onLoadDemo}>
                <Sparkles size={14} /> 载入示例资料库
              </button>
            </div>
          </section>

          <section className="settings-side-card about-card">
            <div className="about-mark">F</div>
            <h3>FilePocket <span>v{boot.version}</span></h3>
            <p>本地优先、标签驱动的开源文档库。文件夹是事实来源，数据库只是可丢弃的索引。</p>
            <div className="about-badges">
              <span>MIT License</span>
              <span>Windows x64</span>
              <span>离线可用</span>
            </div>
            <p className="about-note">默认使用 DSH / DeepSeek，地址、Key、模型可自行修改，也支持 OpenAI 兼容格式。</p>
          </section>

          <section className="settings-side-card safety-card">
            <ShieldCheck size={17} />
            <div>
              <h3>数据安全</h3>
              <p>索引与标签保存在 FilePocketData，不会自动迁移原始文档。删除该目录只会丢失索引，不会删除文档。</p>
            </div>
          </section>
        </aside>
      </div>

      <div className="settings-savebar">
        <span><ShieldCheck size={14} /> 设置只写入本地配置文件</span>
        <button type="button" className="button primary" onClick={save} disabled={saving}>
          {saving ? <LoaderCircle size={15} className="spin" /> : <Save size={15} />}
          保存设置
        </button>
      </div>
    </div>
  );
}
