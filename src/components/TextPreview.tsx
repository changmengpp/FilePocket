import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Prism from 'prismjs';
import 'prismjs/components/prism-markup';
import 'prismjs/components/prism-css';
import 'prismjs/components/prism-clike';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-tsx';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-yaml';
import 'prismjs/components/prism-markdown';
import 'prismjs/components/prism-go';
import 'prismjs/components/prism-rust';
import 'prismjs/components/prism-java';
import 'prismjs/components/prism-c';
import 'prismjs/components/prism-cpp';

const LANGUAGE_MAP: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'tsx',
  jsx: 'jsx',
  py: 'python',
  json: 'json',
  html: 'markup',
  htm: 'markup',
  xml: 'markup',
  css: 'css',
  scss: 'css',
  less: 'css',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  sql: 'sql',
  yml: 'yaml',
  yaml: 'yaml',
  go: 'go',
  rs: 'rust',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  md: 'markdown',
  markdown: 'markdown',
  txt: '',
};

function codeLanguage(ext: string) {
  return LANGUAGE_MAP[String(ext || '').toLowerCase()] || '';
}

export function CodePreview({ text, ext }: { text: string; ext: string }) {
  const language = codeLanguage(ext);
  const html = useMemo(() => {
    if (!language || !Prism.languages[language]) return null;
    try {
      return Prism.highlight(text, Prism.languages[language], language);
    } catch {
      return null;
    }
  }, [text, language]);

  const lines = text.split('\n').length;

  return (
    <div className="code-preview">
      <div className="code-toolbar">
        <span className="code-lang">{language || 'plain text'}</span>
        <span>{lines.toLocaleString()} 行</span>
      </div>
      <pre className={`language-${language || 'none'}`}>
        {html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text}</code>}
      </pre>
    </div>
  );
}

export function MarkdownPreview({ text }: { text: string }) {
  return (
    <div className="markdown-preview prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

export function PlainTextPreview({ text }: { text: string }) {
  return (
    <div className="plain-preview">
      <pre>{text}</pre>
    </div>
  );
}
