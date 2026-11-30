import React, { useState, Suspense, lazy } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { Check, Copy, Loader2 } from 'lucide-react';

// Lazy-load 2.8 MB Mermaid only when a ```mermaid block actually renders!
const MermaidDiagram = lazy(() => import('./MermaidDiagram'));

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackText: string;
  resetKey: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class RichTextErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error: any) {
    console.warn('Markdown rendering fallback engaged:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="whitespace-pre-wrap font-sans leading-relaxed text-[var(--text-main)] opacity-90">
          {this.props.fallbackText}
        </div>
      );
    }
    return this.props.children;
  }
}

const CodeBlock = ({ inline, className, children, ...props }: any) => {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  const lang = match ? match[1] : '';
  const codeText = String(children || '').replace(/\n$/, '');
  const isInline = inline ?? (!match && !codeText.includes('\n'));

  if (!isInline && lang === 'mermaid') {
    return (
      <Suspense fallback={<div className="my-4 p-6 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]"><Loader2 size={14} className="animate-spin" /> Diagram...</div>}>
        <MermaidDiagram code={codeText} />
      </Suspense>
    );
  }

  if (!isInline && (match || codeText.includes('\n'))) {
    const handleCopy = () => {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(codeText);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    };

    return (
      <div className="my-3 rounded-lg overflow-hidden border border-[var(--border)] bg-[#1e1e1e] text-gray-200 shadow-sm relative group font-sans text-left">
        <div className="flex justify-between items-center px-4 py-1.5 bg-[#2d2d2d] border-b border-[#444]">
          <span className="text-[10px] uppercase font-mono text-gray-400">{lang || 'code'}</span>
          <button onClick={handleCopy} className="flex items-center gap-1 text-[10px] text-gray-400 hover:text-white transition-colors" title="Copy code">
            {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
          </button>
        </div>
        <pre className="p-4 overflow-x-auto custom-scrollbar bg-[#1e1e1e] m-0">
          <code className={`font-mono text-xs md:text-sm leading-relaxed whitespace-pre language-${lang}`}>{children}</code>
        </pre>
      </div>
    );
  }

  return (
    <code className="font-mono text-[0.88em] bg-[var(--bg-input)] border border-[var(--border)] px-1.5 py-0.5 rounded text-violet-700 dark:text-violet-400 mx-0.5" {...props}>
      {children}
    </code>
  );
};

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS: any[] = [[rehypeKatex, { throwOnError: false, strict: false, errorColor: '#ef4444' }]];
const MARKDOWN_COMPONENTS: any = {
  code: CodeBlock,
  p: ({ children }: any) => <p className="mb-2 last:mb-0 whitespace-pre-wrap">{children}</p>,
  ul: ({ children }: any) => <ul className="list-disc pl-4 mb-2 space-y-1 ml-2 text-left">{children}</ul>,
  ol: ({ children }: any) => <ol className="list-decimal pl-4 mb-2 space-y-1 ml-2 text-left">{children}</ol>,
  li: ({ children }: any) => <li className="pl-1 marker:text-violet-500">{children}</li>,
  h1: ({ children }: any) => <h1 className="text-xl font-bold mt-4 mb-2 text-[var(--text-main)] border-b border-[var(--border)] pb-1">{children}</h1>,
  h2: ({ children }: any) => <h2 className="text-lg font-bold mt-3 mb-2 text-[var(--text-main)]">{children}</h2>,
  h3: ({ children }: any) => <h3 className="text-base font-bold mt-2 mb-1 text-[var(--text-main)]">{children}</h3>,
  blockquote: ({ children }: any) => <blockquote className="border-l-4 border-violet-500 pl-4 py-1 my-2 bg-violet-500/10 italic text-[var(--text-muted)] rounded-r text-left">{children}</blockquote>,
  a: ({ href, children }: any) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline hover:text-blue-500 dark:hover:text-blue-300">{children}</a>,
  table: ({ children }: any) => <div className="overflow-x-auto my-2 rounded border border-[var(--border)]"><table className="min-w-full divide-y divide-[var(--border)]">{children}</table></div>,
  thead: ({ children }: any) => <thead className="bg-[var(--bg-input)]">{children}</thead>,
  th: ({ children }: any) => <th className="px-3 py-2 text-left text-xs font-medium text-[var(--text-muted)] uppercase tracking-wider">{children}</th>,
  td: ({ children }: any) => <td className="px-3 py-2 whitespace-nowrap text-xs border-t border-[var(--border)]">{children}</td>,
  img: ({ src, alt }: any) => <img src={src} alt={alt} className="max-w-full rounded-lg my-2 border border-[var(--border)]" />
};

interface RichTextProps {
  content: string;
  className?: string;
}

const RichText = React.memo(({ content, className = '' }: RichTextProps) => {
  const safeContent = typeof content === 'string' ? content : String(content || '');
  // Allow callers (e.g. Flashcard Front) to pass larger text sizes like text-xl without text-sm overriding them
  const hasCustomSize = /\btext-(xs|sm|base|lg|xl|2xl|3xl)\b/.test(className);

  return (
    <RichTextErrorBoundary fallbackText={safeContent} resetKey={safeContent}>
      <div className={`markdown-content ${hasCustomSize ? '' : 'text-sm'} leading-relaxed text-[var(--text-main)] space-y-2 ${className}`}>
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={REHYPE_PLUGINS}
          components={MARKDOWN_COMPONENTS}
        >
          {safeContent}
        </ReactMarkdown>
      </div>
    </RichTextErrorBoundary>
  );
});

export default RichText;
