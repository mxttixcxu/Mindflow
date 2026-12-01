import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import mermaid from 'mermaid';
import {
  Maximize2, X, ZoomIn, ZoomOut, Download, RotateCcw,
  Image as ImageIcon, FileText, Printer, ChevronDown, Loader2, AlertTriangle, Copy, Check
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { cleanMermaidInput, repairMermaidCode } from '../utils/mermaidRepair';

// Serialize mermaid.initialize + mermaid.render calls so concurrent diagrams on the same page
// (e.g. multiple chat messages) never race on Mermaid's global config or DOM container.
let mermaidRenderQueue: Promise<void> = Promise.resolve();
function enqueueMermaidRender<T>(task: () => Promise<T>): Promise<T> {
  const run = mermaidRenderQueue.then(task, task);
  mermaidRenderQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

interface MermaidDiagramProps {
  code: string;
  onClick?: (svg: string) => void;
  className?: string;
}

const MermaidDiagram: React.FC<MermaidDiagramProps> = ({ code, className }) => {
  const [svg, setSvg] = useState<string>('');
  const [errorCodePreview, setErrorCodePreview] = useState<string | null>(null);
  const [id] = useState(() => `mermaid-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`);
  const { settings } = useStudy();
  const { showToast } = useUI();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [copiedErrorCode, setCopiedErrorCode] = useState(false);

  const inlineRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const touchStateRef = useRef<{ lastX: number; lastY: number; pinchDist?: number } | null>(null);

  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true : true
  );

  useEffect(() => {
    if (settings.theme !== 'system' || typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mql.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, [settings.theme]);

  const isLight =
    settings.theme === 'light' ||
    settings.theme === 'sepia' ||
    (settings.theme === 'system' && !systemPrefersDark);

  useEffect(() => {
    let isMounted = true;

    const renderChart = async () => {
      const cleanCode = cleanMermaidInput(code);
      if (!cleanCode) return;

      await enqueueMermaidRender(async () => {
        if (!isMounted) return;
        const isDark = !isLight;
        mermaid.initialize({
          startOnLoad: false,
          theme: isDark ? 'dark' : 'default',
          securityLevel: 'strict', // Prevents XSS from LLM-generated Mermaid code!
          fontFamily: 'monospace',
          flowchart: { curve: 'basis', htmlLabels: false },
          themeVariables: isDark
            ? {
                primaryColor: '#1e1e1e',
                primaryTextColor: '#e1e1e1',
                primaryBorderColor: '#3f3f46',
                lineColor: '#7c3aed',
                secondaryColor: '#064e3b',
                tertiaryColor: '#1e1e1e',
              }
            : undefined,
        });

        const cleanupStrayNodes = (renderId: string) => {
          document.getElementById(`d${renderId}`)?.remove();
          const straySvg = document.getElementById(renderId);
          if (straySvg && straySvg.parentElement === document.body) {
            straySvg.remove();
          }
        };

        const tryRender = async (candidate: string, suffix = '') => {
          const renderId = `${id}${suffix}`;
          cleanupStrayNodes(renderId);

          // Pre-validate syntax before touching the DOM so invalid/streaming code never spawns Mermaid's error SVG bomb
          await mermaid.parse(candidate);

          const sandbox = document.createElement('div');
          sandbox.style.cssText =
            'position:fixed;left:-99999px;top:-99999px;width:1200px;height:0;overflow:hidden;visibility:hidden;pointer-events:none;';
          document.body.appendChild(sandbox);
          try {
            const { svg: renderedSvg } = await mermaid.render(renderId, candidate, sandbox);
            if (!renderedSvg || renderedSvg.includes('Syntax error in text')) {
              throw new Error('Mermaid returned error SVG');
            }
            return renderedSvg;
          } finally {
            sandbox.remove();
            cleanupStrayNodes(renderId);
          }
        };

        try {
          const renderedSvg = await tryRender(cleanCode);
          if (isMounted) {
            setErrorCodePreview(null);
            setSvg(renderedSvg);
          }
          return;
        } catch {
          // Retry once with quote-aware, single-pass syntax repair
          const repaired = repairMermaidCode(cleanCode);
          if (repaired && repaired !== cleanCode) {
            try {
              const renderedSvg = await tryRender(repaired, '-r');
              if (isMounted) {
                setErrorCodePreview(null);
                setSvg(renderedSvg);
              }
              return;
            } catch {
              // Fall through to error preview below
            }
          }
          if (isMounted) {
            setSvg('');
            setErrorCodePreview(cleanCode);
          }
        }
      });
    };

    const timer = setTimeout(() => {
      renderChart().catch((err) => console.error('Mermaid General Error', err));
    }, 90);
    return () => {
      isMounted = false;
      clearTimeout(timer);
      document.getElementById(`d${id}`)?.remove();
      document.getElementById(`d${id}-r`)?.remove();
      const s1 = document.getElementById(id);
      if (s1 && s1.parentElement === document.body) s1.remove();
      const s2 = document.getElementById(`${id}-r`);
      if (s2 && s2.parentElement === document.body) s2.remove();
    };
  }, [code, id, isLight]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setShowExportMenu(false);
    };
    if (showExportMenu) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showExportMenu]);

  useEffect(() => {
    if (!isFullscreen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isFullscreen]);

  const toggleFullscreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsFullscreen(v => !v);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setShowExportMenu(false);
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // 100% Offline Native SVG -> Canvas Rasterizer (zero CDN html2canvas!)
  const handleExport = async (format: 'svg' | 'png' | 'jpg' | 'pdf') => {
    const svgElement = inlineRef.current?.querySelector('svg');
    if (!svgElement) return;

    const filename = `mindflow-diagram-${Date.now()}`;
    const serializer = new XMLSerializer();
    const cloned = svgElement.cloneNode(true) as SVGSVGElement;
    const bbox = svgElement.getBoundingClientRect();
    const vb = svgElement.viewBox?.baseVal;
    const width = Math.max(300, Math.round(vb?.width || bbox.width || 800));
    const height = Math.max(200, Math.round(vb?.height || bbox.height || 500));

    cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    cloned.setAttribute('width', String(width));
    cloned.setAttribute('height', String(height));
    const svgString = serializer.serializeToString(cloned);

    if (format === 'svg') {
      triggerDownload(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }), `${filename}.svg`);
      setShowExportMenu(false);
      return;
    }

    setIsExporting(true);
    try {
      const computedStyle = window.getComputedStyle(document.body);
      const bgColor = computedStyle.getPropertyValue('--bg-main').trim() || (isLight ? '#f4f7fb' : '#0b0b0b');
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(svgBlob);
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = dataUrl;
      });

      if (format === 'jpg' || format === 'pdf') {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      if (format === 'pdf') {
        const imgData = canvas.toDataURL('image/png');
        const printWindow = window.open('', '', 'width=900,height=650');
        if (printWindow) {
          printWindow.document.write(
            `<html><head><title>${filename}</title></head><body style="margin:0;display:flex;justify-content:center;align-items:center;min-height:100vh;background:${bgColor};"><img src="${imgData}" style="max-width:96%;max-height:96vh;"/><script>setTimeout(()=>{window.print();setTimeout(()=>window.close(),400);},400);</script></body></html>`
          );
          printWindow.document.close();
        }
      } else {
        const mimeType = format === 'jpg' ? 'image/jpeg' : 'image/png';
        canvas.toBlob((blob) => {
          if (blob) triggerDownload(blob, `${filename}.${format}`);
        }, mimeType, 0.96);
      }
    } catch (err) {
      console.error('Export Failed', err);
      showToast('Impossibile esportare il diagramma.', 'error');
    } finally {
      setIsExporting(false);
      setShowExportMenu(false);
    }
  };

  // Mouse & Touch Pan/Zoom in Fullscreen
  const handleWheel = (e: React.WheelEvent) => {
    if (!isFullscreen) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      setZoom(prev => Math.max(0.25, Math.min(5, prev + (e.deltaY > 0 ? -0.15 : 0.15))));
    } else {
      setPan(prev => ({ x: prev.x - e.deltaX, y: prev.y - e.deltaY }));
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      touchStateRef.current = { lastX: e.touches[0].clientX, lastY: e.touches[0].clientY };
    } else if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      touchStateRef.current = {
        lastX: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        lastY: (e.touches[0].clientY + e.touches[1].clientY) / 2,
        pinchDist: Math.hypot(dx, dy),
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const state = touchStateRef.current;
    if (!state) return;
    if (e.touches.length === 1) {
      const dx = e.touches[0].clientX - state.lastX;
      const dy = e.touches[0].clientY - state.lastY;
      setPan(prev => ({ x: prev.x + dx, y: prev.y + dy }));
      state.lastX = e.touches[0].clientX;
      state.lastY = e.touches[0].clientY;
    } else if (e.touches.length === 2 && state.pinchDist) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const ratio = dist / state.pinchDist;
      setZoom(prev => Math.max(0.25, Math.min(5, prev * ratio)));
      state.pinchDist = dist;
    }
  };

  // Deduplicate SVG internal IDs when mirrored into fullscreen portal
  const fullscreenSvg = svg ? svg.replaceAll(id, `${id}-fs`) : '';

  return (
    <>
      <div className={`relative group w-full p-4 rounded-xl bg-[var(--bg-input)]/30 border border-[var(--border)] overflow-hidden flex flex-col items-center justify-center ${className || 'my-5'}`}>
        {errorCodePreview ? (
          <div className="flex flex-col gap-1.5 p-4 border border-rose-500/30 bg-rose-500/5 rounded-xl text-xs font-mono text-rose-500 dark:text-rose-400 w-full text-center items-center">
            <AlertTriangle size={16} />
            <strong>Diagram Syntax Error</strong>
            <span className="opacity-75">Could not render Mermaid diagram.</span>
            <pre className="mt-1 text-[10px] opacity-80 overflow-x-auto max-w-full max-h-32 text-left bg-[var(--bg-input)] text-[var(--text-main)] px-2.5 py-2 rounded-lg border border-[var(--border)]">
              {errorCodePreview.slice(0, 400)}
            </pre>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(errorCodePreview).then(() => {
                  setCopiedErrorCode(true);
                  setTimeout(() => setCopiedErrorCode(false), 1800);
                }).catch(() => {});
              }}
              className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-[10px] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            >
              {copiedErrorCode ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
              {copiedErrorCode ? 'Copiato' : 'Copia codice Mermaid'}
            </button>
          </div>
        ) : (
          <div
            ref={inlineRef}
            className="w-full h-auto overflow-x-auto custom-scrollbar flex justify-center [&>svg]:max-w-full [&>svg]:h-auto [&>svg]:mx-auto"
            style={{ minHeight: '140px' }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}

        {!errorCodePreview && svg && (
          <div className="absolute top-3 right-3 flex gap-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity z-20">
            <button
              onClick={toggleFullscreen}
              className="bg-[var(--bg-card)]/95 text-[var(--text-main)] px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] border border-[var(--border)] shadow-sm backdrop-blur-md flex items-center gap-1.5 text-xs font-bold"
            >
              <Maximize2 size={13} /> <span className="hidden sm:inline">Fullscreen</span>
            </button>
          </div>
        )}
      </div>

      {isFullscreen && createPortal(
        <div className="fixed inset-0 z-[9999] bg-[var(--bg-main)] text-[var(--text-main)] flex flex-col animate-fade-in overflow-hidden">
          <div className="absolute top-[max(1rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 bg-[var(--bg-card)]/95 backdrop-blur-xl border border-[var(--border)] p-1.5 rounded-2xl shadow-2xl">
            <button onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} className="p-2 hover:bg-[var(--bg-input)] rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)]" title="Reset"><RotateCcw size={17} /></button>
            <div className="w-px h-5 bg-[var(--border)]" />
            <button onClick={() => setZoom(z => Math.max(0.25, z - 0.2))} className="p-2 hover:bg-[var(--bg-input)] rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)]"><ZoomOut size={17} /></button>
            <span className="text-xs font-mono font-bold w-11 text-center select-none">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom(z => Math.min(5, z + 0.2))} className="p-2 hover:bg-[var(--bg-input)] rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)]"><ZoomIn size={17} /></button>
            <div className="w-px h-5 bg-[var(--border)]" />

            <div className="relative" ref={menuRef}>
              <button
                onClick={() => !isExporting && setShowExportMenu(v => !v)}
                disabled={isExporting}
                className={`flex items-center gap-1 p-2 rounded-xl transition-colors ${showExportMenu ? 'bg-violet-500/20 text-violet-400' : 'hover:bg-[var(--bg-input)] text-violet-400'}`}
              >
                {isExporting ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
                <ChevronDown size={12} />
              </button>

              {showExportMenu && (
                <div className="absolute top-full right-0 mt-2 w-40 bg-[var(--bg-card)] border border-[var(--border)] rounded-xl shadow-2xl overflow-hidden py-1 flex flex-col">
                  <button onClick={() => handleExport('svg')} className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-[var(--bg-input)] text-left"><FileText size={14} className="text-blue-400" /> Save SVG</button>
                  <button onClick={() => handleExport('png')} className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-[var(--bg-input)] text-left"><ImageIcon size={14} className="text-emerald-400" /> Save PNG</button>
                  <button onClick={() => handleExport('jpg')} className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-[var(--bg-input)] text-left"><ImageIcon size={14} className="text-amber-400" /> Save JPG</button>
                  <div className="h-px bg-[var(--border)] my-1" />
                  <button onClick={() => handleExport('pdf')} className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-[var(--bg-input)] text-left"><Printer size={14} className="text-rose-400" /> Print / PDF</button>
                </div>
              )}
            </div>
          </div>

          <button
            onClick={() => setIsFullscreen(false)}
            className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 z-50 p-2.5 bg-[var(--bg-card)] hover:bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-main)] rounded-full border border-[var(--border)] shadow-lg"
            aria-label="Close fullscreen"
          >
            <X size={20} />
          </button>

          <div
            className="w-full h-full cursor-grab active:cursor-grabbing relative overflow-hidden touch-none"
            onMouseDown={() => setIsDragging(true)}
            onMouseMove={(e) => { if (isDragging) setPan(p => ({ x: p.x + e.movementX, y: p.y + e.movementY })); }}
            onMouseUp={() => setIsDragging(false)}
            onMouseLeave={() => setIsDragging(false)}
            onWheel={handleWheel}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={() => { touchStateRef.current = null; }}
            style={{
              backgroundImage: `radial-gradient(${isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)'} 1px, transparent 1px)`,
              backgroundSize: '24px 24px',
            }}
          >
            <div
              className="absolute inset-0 flex items-center justify-center transition-transform duration-75 ease-out origin-center pointer-events-none"
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
            >
              <div className="pointer-events-auto p-10" dangerouslySetInnerHTML={{ __html: fullscreenSvg }} />
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

export default MermaidDiagram;
