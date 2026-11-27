
import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import MermaidDiagram from './MermaidDiagram';
import { Check, Copy } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackText: string;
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

  componentDidCatch(error: any) {
    console.warn("Markdown rendering fallback engaged:", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-[var(--text-main)] opacity-90">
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
    return <MermaidDiagram code={codeText} onClick={() => {}} />;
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
        <div className="my-3 rounded-lg overflow-hidden border border-[var(--border)] bg-[#1e1e1e] text-gray-200 shadow-sm relative group font-sans">
            <div className="flex justify-between items-center px-4 py-1.5 bg-[#2d2d2d] border-b border-[#444]">
                <span className="text-[10px] uppercase font-mono text-gray-400">{lang || 'code'}</span>
                <button 
                    onClick={handleCopy}
                    className="flex items-center gap-1 text-[10px] text-gray-400 hover:text-white transition-colors"
                    title="Copy code"
                >
                    {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                </button>
            </div>
            <pre className="p-4 overflow-x-auto custom-scrollbar bg-[#1e1e1e] m-0">
                <code className={`font-mono text-xs md:text-sm leading-relaxed whitespace-pre language-${lang}`}>
                    {children}
                </code>
            </pre>
        </div>
    );
  }

  return (
    <code className="font-mono text-xs bg-[var(--bg-input)] border border-[var(--border)] px-1.5 py-0.5 rounded text-violet-400 mx-0.5" {...props}>
      {children}
    </code>
  );
};

interface RichTextProps {
  content: string;
  className?: string;
}

const RichText = ({ content, className = '' }: RichTextProps) => {
  const safeContent = typeof content === 'string' ? content : String(content || '');

  return (
    <RichTextErrorBoundary fallbackText={safeContent}>
      <div className={`markdown-content text-sm leading-relaxed text-[var(--text-main)] space-y-2 ${className}`}>
          <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false, errorColor: '#ef4444' }]]}
              components={{
                  code: CodeBlock,
                  p: ({children}) => <p className="mb-2 last:mb-0 whitespace-pre-wrap">{children}</p>,
                  ul: ({children}) => <ul className="list-disc pl-4 mb-2 space-y-1 ml-2">{children}</ul>,
                  ol: ({children}) => <ol className="list-decimal pl-4 mb-2 space-y-1 ml-2">{children}</ol>,
                  li: ({children}) => <li className="pl-1 marker:text-violet-500">{children}</li>,
                  h1: ({children}) => <h1 className="text-xl font-bold mt-4 mb-2 text-[var(--text-main)] border-b border-[var(--border)] pb-1">{children}</h1>,
                  h2: ({children}) => <h2 className="text-lg font-bold mt-3 mb-2 text-[var(--text-main)]">{children}</h2>,
                  h3: ({children}) => <h3 className="text-base font-bold mt-2 mb-1 text-[var(--text-main)]">{children}</h3>,
                  blockquote: ({children}) => <blockquote className="border-l-4 border-violet-500 pl-4 py-1 my-2 bg-violet-500/10 italic text-[var(--text-muted)] rounded-r">{children}</blockquote>,
                  a: ({href, children}) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline hover:text-blue-300">{children}</a>,
                  table: ({children}) => <div className="overflow-x-auto my-2 rounded border border-[var(--border)]"><table className="min-w-full divide-y divide-[var(--border)]">{children}</table></div>,
                  thead: ({children}) => <thead className="bg-[var(--bg-input)]">{children}</thead>,
                  th: ({children}) => <th className="px-3 py-2 text-left text-xs font-medium text-[var(--text-muted)] uppercase tracking-wider">{children}</th>,
                  td: ({children}) => <td className="px-3 py-2 whitespace-nowrap text-xs border-t border-[var(--border)]">{children}</td>,
                  img: ({src, alt}) => <img src={src} alt={alt} className="max-w-full rounded-lg my-2 border border-[var(--border)]" />
              }}
          >
              {safeContent}
          </ReactMarkdown>
      </div>
    </RichTextErrorBoundary>
  );
};

export default RichText;
