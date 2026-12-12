import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CloudDownload,
  Download,
  EyeOff,
  FlaskConical,
  FolderSync,
  LoaderCircle,
  MessageCircle,
  MessagesSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { SocialFile, SocialScanResult } from '../types';
import { formatBytes, formatFullDate } from '../lib/format';
import { useToast } from '../components/Toast';

type Platform = 'wechat' | 'qq';

const PLATFORM_LABEL: Record<Platform, string> = { wechat: '微信', qq: 'QQ' };

function fileTone(ext: string) {
  if (['pdf'].includes(ext)) return 'red';
  if (['doc', 'docx', 'txt', 'md', 'rtf'].includes(ext)) return 'blue';
  if (['xls', 'xlsx', 'xlsm', 'csv'].includes(ext)) return 'green';
  if (['ppt', 'pptx', 'pps', 'ppsx'].includes(ext)) return 'orange';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'violet';
  if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) return 'pink';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext)) return 'teal';
  return 'slate';
}

export function SocialView() {
  const toast = useToast();
  const [data, setData] = useState<SocialScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [platform, setPlatform] = useState<Platform>('wechat');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(120);
  const [searchByPlatform, setSearchByPlatform] = useState<Record<Platform, string>>({
    wechat: '',
    qq: '',
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const mounted = useRef(true);

  const scan = async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const result = await window.kura.social.scan();
      if (!mounted.current) return;
      setData(result);
      const accounts = result.accounts || [];
      const nextPlatform =
        accounts.some((account) => account.platform === platform)
          ? platform
          : accounts.some((account) => account.platform === 'qq')
            ? 'qq'
            : 'wechat';
      setPlatform(nextPlatform);
      const nextAccount = accounts.find((account) => account.platform === nextPlatform);
      setAccountId(nextAccount?.id || null);
      if (result.warnings.length) {
        toast(result.warnings[0]);
      }
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : '扫描 QQ / 微信文件失败');
    } finally {
      if (mounted.current) setLoading(false);
    }
  };

  useEffect(() => {
    mounted.current = true;
    void scan();
    return () => {
      mounted.current = false;
      void window.kura.social.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const accounts = useMemo(
    () => (data?.accounts || []).filter((account) => account.platform === platform),
    [data, platform]
  );
  const activeAccount = accounts.find((account) => account.id === accountId) || accounts[0] || null;
  const search = searchByPlatform[platform];
  const normalizedSearch = search.trim().toLowerCase();
  const platformFiles = useMemo(
    () =>
      (data?.files || []).filter(
        (file) =>
          file.platform === platform &&
          (!activeAccount || file.accountId === activeAccount.id) &&
          (!normalizedSearch || file.fileName.toLowerCase().includes(normalizedSearch))
      ),
    [data, platform, activeAccount, normalizedSearch]
  );
  const files = useMemo(
    () => [...platformFiles].sort((a, b) => b.sentAt - a.sentAt),
    [platformFiles]
  );
  const visibleFiles = files.slice(0, visibleLimit);

  useEffect(() => {
    setVisibleLimit(120);
  }, [platform, accountId, normalizedSearch]);

  const switchPlatform = (next: Platform) => {
    setPlatform(next);
    const nextAccount = (data?.accounts || []).find((account) => account.platform === next);
    setAccountId(nextAccount?.id || null);
  };

  const exclude = async (file: SocialFile) => {
    setBusyId(file.id);
    try {
      await window.kura.social.exclude(file.id);
      setData((prev) =>
        prev ? { ...prev, files: prev.files.filter((item) => item.id !== file.id) } : prev
      );
      toast('已排除该文件，不再展示', { tone: 'success', detail: file.fileName });
    } catch (err) {
      toast('排除失败', { tone: 'error', detail: err instanceof Error ? err.message : '未知错误' });
    } finally {
      setBusyId(null);
    }
  };

  const download = async (file: SocialFile) => {
    setBusyId(file.id);
    try {
      const result = await window.kura.social.download(file.id);
      if (result.canceled) return;
      toast('已下载到指定目录', { tone: 'success', detail: `${result.name || file.fileName} · 原文件仍在客户端` });
    } catch (err) {
      toast('下载失败', { tone: 'error', detail: err instanceof Error ? err.message : '未知错误' });
    } finally {
      setBusyId(null);
    }
  };

  const running = activeAccount?.running !== false;
  const noAccounts = !accounts.length;

  return (
    <div className="view social-view">
      <header className="social-hero">
        <div>
          <span className="eyebrow"><span className="eyebrow-rule" /> LOCAL CLIENT FILES</span>
          <h1>QQ / 微信文件</h1>
          <p>
            读取本机已登录客户端里可见的会话文件元信息。只展示，不自动下载；下载由你选择目录。
          </p>
        </div>
        <div className="social-hero-actions">
          <button type="button" className="button ghost" onClick={() => void scan()} disabled={loading}>
            {loading ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />}
            重新扫描
          </button>
          <button type="button" className="button primary" onClick={() => void scan()} disabled={loading}>
            <FolderSync size={16} />
            扫描客户端
          </button>
        </div>
      </header>

      <div className="social-note">
        <ShieldCheck size={15} />
        <span>仅本机读取 · 不登录新账号 · 不自动下载 · 拿不到的客户端文件直接跳过</span>
      </div>

      <div className="beta-banner social-beta">
        <FlaskConical size={17} />
        <div>
          <strong>本功能处于测试阶段</strong>
          <span>QQ / 微信客户端版本较多，读取能力可能不稳定；微信可用部分会保留，QQ 读取失败不会影响整个板块。</span>
        </div>
      </div>

      <div className="social-platforms" role="tablist" aria-label="平台">
        {(['wechat', 'qq'] as Platform[]).map((item) => {
          const platformAccounts = (data?.accounts || []).filter((account) => account.platform === item);
          const fileCount = (data?.files || []).filter((file) => file.platform === item).length;
          return (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={platform === item}
              className={`social-platform ${platform === item ? 'active' : ''} ${item}`}
              onClick={() => switchPlatform(item)}
            >
              {item === 'wechat' ? <MessageCircle size={17} /> : <MessagesSquare size={17} />}
              <span>{PLATFORM_LABEL[item]}</span>
              <em>{fileCount}</em>
              <small>{platformAccounts.length ? `${platformAccounts.length} 个账号` : '未发现账号'}</small>
            </button>
          );
        })}
      </div>

      {data ? (
        <div className="social-search">
          <Search size={16} />
          <input
            value={search}
            onChange={(event) =>
              setSearchByPlatform((prev) => ({ ...prev, [platform]: event.target.value }))
            }
            placeholder={`搜索${PLATFORM_LABEL[platform]}文件名…`}
            aria-label={`搜索${PLATFORM_LABEL[platform]}文件名`}
            spellCheck={false}
          />
          {search ? (
            <button
              type="button"
              className="social-search-clear"
              onClick={() => setSearchByPlatform((prev) => ({ ...prev, [platform]: '' }))}
              aria-label="清空搜索"
            >
              <X size={14} />
            </button>
          ) : null}
          <span>仅筛选当前{PLATFORM_LABEL[platform]}页面</span>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="social-loading">
          <LoaderCircle size={24} className="spin" />
          <strong>正在读取本机客户端会话文件…</strong>
          <p>不会下载任何文件，也不会访问客户端没有暴露的会话。</p>
        </div>
      ) : error ? (
        <div className="social-empty">
          <CloudDownload size={28} />
          <strong>暂时无法读取</strong>
          <p>{error}</p>
          <button type="button" className="button soft small" onClick={() => void scan()}>重试</button>
        </div>
      ) : noAccounts ? (
        <div className="social-empty">
          <CloudDownload size={30} />
          <strong>没有发现已登录的 {PLATFORM_LABEL[platform]} 账号</strong>
          <p>
            请确认对应客户端正在运行并已登录，且账号目录存在文件收发记录。部分客户端加密或未开放的会话不会出现在这里。
          </p>
          <button type="button" className="button soft small" onClick={() => void scan()}>
            <RefreshCw size={14} /> 再扫描一次
          </button>
        </div>
      ) : (
        <>
          <div className="social-accounts">
            <span className="section-kicker">ACCOUNTS</span>
            <div className="social-account-list">
              {accounts.map((account) => (
                <button
                  key={account.id}
                  type="button"
                  className={`social-account ${activeAccount?.id === account.id ? 'active' : ''}`}
                  onClick={() => setAccountId(account.id)}
                >
                  <span className="social-account-avatar">{account.name.slice(0, 1).toUpperCase()}</span>
                  <span>
                    <strong>{account.name}</strong>
                    <small>{account.running ? '本机已登录' : '客户端未运行'}</small>
                  </span>
                </button>
              ))}
            </div>
            <span className={`social-running ${running ? 'on' : ''}`}>
              <i /> {running ? '客户端在线' : '客户端未运行'}
            </span>
          </div>

          <div className="social-list-head">
            <span>{activeAccount?.name || PLATFORM_LABEL[platform]} · 全部文件</span>
            <span>{files.length} 个文件 · 不自动下载</span>
          </div>

          {files.length ? (
            <div className="social-file-list">
              <div className="social-file-head">
                <span>文件</span>
                <span>发送人</span>
                <span>发送时间</span>
                <span>所属会话</span>
                <span />
              </div>
              {visibleFiles.map((file) => (
                <div className="social-file-row" key={file.id}>
                  <div className="social-file-name">
                    <span className={`social-ext ${fileTone(file.ext)}`}>{file.ext.slice(0, 4)}</span>
                    <span>
                      <strong title={file.fileName}>{file.fileName}</strong>
                      <small>{formatBytes(file.size)}</small>
                    </span>
                  </div>
                  <span className="social-meta" title={file.sender}>{file.sender || '未知'}</span>
                  <span className="social-meta" title={formatFullDate(file.sentAt)}>{formatFullDate(file.sentAt)}</span>
                  <span className="social-conversation" title={file.conversationName}>
                    {file.conversationName}
                  </span>
                  <div className="social-actions">
                    <button
                      type="button"
                      className="social-action"
                      onClick={() => void download(file)}
                      disabled={busyId === file.id}
                      title="选择目录并复制一份到本地"
                    >
                      {busyId === file.id ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />}
                      下载
                    </button>
                    <button
                      type="button"
                      className="social-action danger"
                      onClick={() => void exclude(file)}
                      disabled={busyId === file.id}
                      title="不再展示这条文件（不删除原文件）"
                    >
                      <EyeOff size={14} />
                      排除
                    </button>
                  </div>
                </div>
              ))}
              {files.length > visibleFiles.length ? (
                <div className="social-more">
                  <button type="button" className="button ghost small" onClick={() => setVisibleLimit((value) => value + 120)}>
                    继续加载 {Math.min(120, files.length - visibleFiles.length)} 条
                  </button>
                  <span>共 {files.length} 条，已显示 {visibleFiles.length} 条</span>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="social-empty compact">
              <Search size={25} />
              <strong>{normalizedSearch ? '没有匹配到该名称的文件' : '这个分类下暂时没有文件'}</strong>
              <p>
                {normalizedSearch
                  ? `当前${PLATFORM_LABEL[platform]}页面没有文件名包含“${search.trim()}”的文件。`
                  : '只抓取客户端已落盘、能读取到的文件；换一个会话类型或重新扫描试试。'}
              </p>
              {normalizedSearch ? (
                <button
                  type="button"
                  className="button ghost small"
                  onClick={() => setSearchByPlatform((prev) => ({ ...prev, [platform]: '' }))}
                >
                  清空搜索
                </button>
              ) : null}
            </div>
          )}
        </>
      )}

      {data?.warnings.length && (data.accounts.length || data.files.length) ? (
        <div className="social-warnings">
          <span className="section-kicker">LIMITS</span>
          {data.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
