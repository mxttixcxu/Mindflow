
import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import mermaid from 'mermaid';
import { Maximize2, X, ZoomIn, ZoomOut, Download, RotateCcw, Image as ImageIcon, FileText, Printer, ChevronDown, Loader2 } from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { useUI } from '../context/UIContext';

interface MermaidDiagramProps {
  code: string;
  onClick: (svg: string) => void;
  className?: string;
}

const MermaidDiagram: React.FC<MermaidDiagramProps> = ({ code, className }) => {
  const [svg, setSvg] = useState<string>('');
  const [hasRenderError, setHasRenderError] = useState(false);
  const [id] = useState(`mermaid-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`);
  const { settings } = useStudy();
  const { showToast } = useUI();
  
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Advanced heuristic repair for common LLM mermaid errors
  const repairMermaidCode = (badCode: string): string => {
      let fixed = badCode.trim();
      
      // 1. Ensure Header
      if (!/^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|timeline|mindmap)/.test(fixed)) {
          fixed = `flowchart TD\n${fixed}`;
      }
      if (fixed.startsWith('graph')) {
          fixed = fixed.replace(/^graph/, 'flowchart');
      }

      // Replacer function to safely quote content and escape inner quotes
      const safeQuote = (match: string, id: string, content: string, open: string, close: string) => {
          if (content.trim().startsWith('"') && content.trim().endsWith('"')) return match; // Already quoted
          const safeContent = content.replace(/"/g, "'"); // Escape double quotes to single
          return `${id}${open}"${safeContent}"${close}`;
      };

      // Fix invalid subgraphs like: subgraph Coda Iniziale("Q.size = 0")
      // We'll convert it to: subgraph Coda_Iniziale ["Q.size = 0"]
      fixed = fixed.replace(/subgraph\s+([a-zA-Z0-9_\-\s]+?)\s*\(([^)]+)\)/g, (m, id, label) => {
          const safeId = id.trim().replace(/\s+/g, '_');
          const safeLabel = label.replace(/"/g, "'");
          return `subgraph ${safeId} ["${safeLabel}"]`;
      });
      
      // Fix invalid subgraphs like: subgraph Coda Iniziale ["Q.size = 0"]
      fixed = fixed.replace(/subgraph\s+([a-zA-Z0-9_\-\s]+?)\s*\[([^\]]+)\]/g, (m, id, label) => {
          const safeId = id.trim().replace(/\s+/g, '_');
          const safeLabel = label.replace(/"/g, "'");
          return `subgraph ${safeId} ["${safeLabel}"]`;
      });

      // Fix subgraphs with spaces in ID but no label
      fixed = fixed.replace(/subgraph\s+([a-zA-Z0-9_\-\s]+)$/gm, (m, id) => {
          return `subgraph ${id.trim().replace(/\s+/g, '_')}`;
      });

      // 2. Fix Unquoted Labels using callbacks
      // Matches ID (alphanumeric + - _), followed by bracket, content (not starting with quote), closing bracket
      
      // Square: ID[Content]
      fixed = fixed.replace(/([a-zA-Z0-9_\-]+)\s*\[(?!")([^\]]+)\]/g, (m, id, c) => safeQuote(m, id, c, '[', ']'));
      
      // Round: ID(Content)
      fixed = fixed.replace(/([a-zA-Z0-9_\-]+)\s*\((?!")([^\)]+)\)/g, (m, id, c) => safeQuote(m, id, c, '(', ')'));
      
      // Rhombus: ID{Content}
      fixed = fixed.replace(/([a-zA-Z0-9_\-]+)\s*\{(?!")([^}]+)\}/g, (m, id, c) => safeQuote(m, id, c, '{', '}'));

      // Rounded Square: ID([Content]) - stricter match needed
      fixed = fixed.replace(/([a-zA-Z0-9_\-]+)\s*\(\[(?!")([^\]]+)\]\)/g, (m, id, c) => safeQuote(m, id, c, '([', '])'));

      return fixed;
  };

  useEffect(() => {
    let isMounted = true;

    const renderChart = async (codeToRender: string, retry = true) => {
      try {
        const isDark = settings.theme === 'dark';
        
        mermaid.initialize({ 
            startOnLoad: false, 
            theme: isDark ? 'dark' : 'default',
            securityLevel: 'loose',
            fontFamily: 'monospace',
            flowchart: { curve: 'basis', htmlLabels: true },
            themeVariables: isDark ? {
                primaryColor: '#1e1e1e',
                primaryTextColor: '#e1e1e1',
                primaryBorderColor: '#333',
                lineColor: '#5b21b6',
                secondaryColor: '#064e3b',
                tertiaryColor: '#1e1e1e'
            } : undefined
        });
        
        let cleanCode = codeToRender
            .replace(/```mermaid/g, '')
            .replace(/```/g, '')
            .replace(/%%\{init[\s\S]*?\}%%/g, '')
            .trim();

        cleanCode = cleanCode.replace(/;$/gm, ''); 

        if (!cleanCode) return;

        try {
            const { svg: renderedSvg } = await mermaid.render(id, cleanCode);
            if (isMounted) {
                setHasRenderError(false);
                setSvg(renderedSvg);
            }
        } catch (renderError) {
            console.warn("Mermaid Render Failed, attempting repair...", renderError);
            if (retry) {
                const repairedCode = repairMermaidCode(cleanCode);
                if (repairedCode !== cleanCode) {
                    // Slight delay to allow mermaid to reset state if needed
                    setTimeout(() => renderChart(repairedCode, false), 50);
                    return;
                }
            }
            if(isMounted) {
                setHasRenderError(true);
                setSvg(`
                    <div class="flex flex-col gap-2 p-4 border border-rose-500/30 bg-rose-500/5 rounded-lg text-xs font-mono text-rose-400 w-full text-center items-center">
                        <strong>Diagram Syntax Error</strong>
                        <span class="opacity-70">The AI generated invalid Mermaid code.</span>
                        <div class="mt-2 text-[10px] opacity-50 overflow-hidden text-ellipsis whitespace-nowrap bg-black/20 p-1 rounded max-w-full">${cleanCode.substring(0, 100)}...</div>
                    </div>
                `);
            }
        }
      } catch (error) {
        console.error("Mermaid General Error", error);
      }
    };
    
    // Initial render with small delay
    const t = setTimeout(() => renderChart(code), 100);
    return () => {
        isMounted = false;
        clearTimeout(t);
        const el = document.getElementById(id);
        if (el) el.remove();
    };
  }, [code, id, settings.theme]);

  // ... (Export logic and rest of component remains the same)
  
  useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
          if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
              setShowExportMenu(false);
          }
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
      setIsFullscreen(!isFullscreen);
      setZoom(1); 
      setPan({ x: 0, y: 0 });
      setShowExportMenu(false);
  };

  const handleZoom = (direction: 'in' | 'out') => {
      setZoom(prev => Math.max(0.1, Math.min(5, direction === 'in' ? prev + 0.2 : prev - 0.2)));
  };

  const resetView = () => {
      setZoom(1);
      setPan({ x: 0, y: 0 });
  };

  // --- DYNAMIC EXPORT LOGIC ---
  const handleExport = async (format: 'svg' | 'png' | 'jpg' | 'pdf') => {
      const element = document.getElementById(id);
      if (!element) {
          console.error("Export Error: Element not found");
          return;
      }

      const svgElement = element.tagName === 'svg' ? (element as unknown as SVGSVGElement) : element.querySelector('svg');
      
      if (!svgElement) {
          console.error("Export Error: SVG not found inside container");
          return;
      }

      const filename = `mindflow-diagram-${Date.now()}`;
      
      // 1. Simple SVG Export (No library needed)
      if (format === 'svg') {
          const serializer = new XMLSerializer();
          const svgString = serializer.serializeToString(svgElement);
          const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
          triggerDownload(blob, `${filename}.svg`);
          setShowExportMenu(false);
          return;
      }

      setIsExporting(true);

      try {
          // 2. Load html2canvas dynamically from CDN
          if (!(window as any).html2canvas) {
              await new Promise<void>((resolve, reject) => {
                  const script = document.createElement('script');
                  script.src = "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js";
                  script.onload = () => resolve();
                  script.onerror = () => reject(new Error("Failed to load html2canvas library"));
                  document.head.appendChild(script);
              });
          }
          
          const html2canvas = (window as any).html2canvas;
          if (!html2canvas) throw new Error("html2canvas not loaded");

          // 3. Prepare styling
          const computedStyle = window.getComputedStyle(document.body);
          const bgColor = computedStyle.getPropertyValue('--bg-card').trim() || '#161616';
          const textColor = computedStyle.getPropertyValue('--text-main').trim() || '#e1e1e1';
          
          const target = contentRef.current || element.parentElement || element;

          // 4. Rasterize using html2canvas
          const canvas = await html2canvas(target, {
              backgroundColor: format === 'jpg' ? bgColor : null,
              scale: 2, // High DPI
              logging: false,
              useCORS: true, // Allow external fonts/images
              onclone: (clonedDoc: Document) => {
                  // Ensure visibility and colors in clone
                  const clonedEl = clonedDoc.getElementById(id);
                  if (clonedEl) {
                      clonedEl.style.display = 'block';
                      clonedEl.style.color = textColor;
                      // Force SVG size to ensure capture
                      const svg = clonedEl.tagName === 'svg' ? clonedEl : clonedEl.querySelector('svg');
                      if (svg) {
                          svg.setAttribute('width', '100%');
                          svg.style.maxWidth = 'none';
                      }
                  }
              }
          });

          // 5. Download / Print
          if (format === 'pdf') {
              const imgData = canvas.toDataURL('image/png');
              const printWindow = window.open('', '', 'width=800,height=600');
              if (printWindow) {
                  printWindow.document.write(`
                      <html>
                        <head><title>${filename}</title></head>
                        <body style="margin:0; display:flex; justify-content:center; align-items:center; height:100vh; background-color: ${bgColor};">
                            <img src="${imgData}" style="max-width:100%; max-height:100%; box-shadow: 0 4px 12px rgba(0,0,0,0.1);" />
                            <script>
                                setTimeout(() => { 
                                    window.print(); 
                                    setTimeout(() => window.close(), 500); 
                                }, 500);
                            </script>
                        </body>
                      </html>
                  `);
                  printWindow.document.close();
              }
          } else {
              const mimeType = format === 'jpg' ? 'image/jpeg' : 'image/png';
              canvas.toBlob((blob: Blob | null) => {
                  if (blob) triggerDownload(blob, `${filename}.${format}`);
              }, mimeType, 1.0);
          }

      } catch (err) {
          console.error("Export Failed", err);
          showToast("Impossibile esportare l'immagine del diagramma.", "error");
      } finally {
          setIsExporting(false);
          setShowExportMenu(false);
      }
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

  const handleMouseDown = (e: React.MouseEvent) => { if (isFullscreen) setIsDragging(true); };
  const handleMouseMove = (e: React.MouseEvent) => {
      if (!isDragging) return;
      e.preventDefault();
      setPan(prev => ({ x: prev.x + e.movementX, y: prev.y + e.movementY }));
  };
  const handleMouseUp = () => setIsDragging(false);
  const handleWheel = (e: React.WheelEvent) => {
      if (!isFullscreen) return;
      if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const delta = e.deltaY > 0 ? -0.1 : 0.1;
          setZoom(prev => Math.max(0.1, Math.min(5, prev + delta)));
      } else {
          setPan(prev => ({ x: prev.x - e.deltaX, y: prev.y - e.deltaY }));
      }
  };

  return (
    <>
        <div className={`relative group w-full p-4 rounded-xl bg-[var(--bg-input)]/30 border border-[var(--border)] overflow-hidden flex flex-col items-center justify-center ${className || 'my-6'}`}>
            <div 
                ref={contentRef}
                className="w-full h-auto overflow-x-auto custom-scrollbar flex justify-center opacity-90 transition-opacity [&>svg]:max-w-full [&>svg]:h-auto [&>svg]:mx-auto"
                style={{ minHeight: '150px' }}
                dangerouslySetInnerHTML={{ __html: svg }} 
            />
            
            {!hasRenderError && svg && (
                <div className="absolute top-3 right-3 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity z-20">
                    <button 
                        onClick={toggleFullscreen}
                        className="bg-[var(--bg-card)] text-[var(--text-main)] p-2 rounded-lg hover:bg-[var(--bg-hover)] border border-[var(--border)] shadow-sm backdrop-blur-md flex items-center gap-2 text-xs font-bold"
                    >
                        <Maximize2 size={14} /> Fullscreen
                    </button>
                </div>
            )}
        </div>

        {isFullscreen && createPortal(
            <div className="fixed inset-0 z-[9999] bg-[#0b0b0b] flex flex-col animate-fade-in overflow-hidden">
                <div className="absolute top-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-[#161616]/90 backdrop-blur-xl border border-[#333] p-1.5 rounded-2xl shadow-2xl">
                    <button onClick={resetView} className="p-2 hover:bg-[#222] rounded-xl text-gray-400 hover:text-white" title="Reset View"><RotateCcw size={18}/></button>
                    <div className="w-px h-6 bg-[#333]"></div>
                    <button onClick={() => handleZoom('out')} className="p-2 hover:bg-[#222] rounded-xl text-gray-400 hover:text-white"><ZoomOut size={18}/></button>
                    <span className="text-xs font-mono font-bold text-gray-300 w-12 text-center select-none">{Math.round(zoom * 100)}%</span>
                    <button onClick={() => handleZoom('in')} className="p-2 hover:bg-[#222] rounded-xl text-gray-400 hover:text-white"><ZoomIn size={18}/></button>
                    <div className="w-px h-6 bg-[#333]"></div>
                    
                    {/* DOWNLOAD DROPDOWN */}
                    <div className="relative" ref={menuRef}>
                        <button 
                            onClick={() => !isExporting && setShowExportMenu(!showExportMenu)}
                            disabled={isExporting}
                            className={`flex items-center gap-1 p-2 rounded-xl transition-colors ${showExportMenu ? 'bg-violet-500/20 text-violet-300' : 'hover:bg-[#222] text-violet-400 hover:text-violet-300'} ${isExporting ? 'opacity-50 cursor-wait' : ''}`}
                        >
                            {isExporting ? <Loader2 size={18} className="animate-spin" /> : <Download size={18}/>} 
                            <ChevronDown size={12}/>
                        </button>
                        
                        {showExportMenu && (
                            <div className="absolute top-full right-0 mt-2 w-40 bg-[#1a1a1a] border border-[#333] rounded-xl shadow-xl overflow-hidden py-1 flex flex-col gap-0.5">
                                <button onClick={() => handleExport('svg')} className="flex items-center gap-2 px-3 py-2 text-xs text-gray-300 hover:bg-[#2d2d2d] hover:text-white text-left w-full">
                                    <FileText size={14} className="text-blue-400"/> Save SVG
                                </button>
                                <button onClick={() => handleExport('png')} className="flex items-center gap-2 px-3 py-2 text-xs text-gray-300 hover:bg-[#2d2d2d] hover:text-white text-left w-full">
                                    <ImageIcon size={14} className="text-emerald-400"/> Save PNG
                                </button>
                                <button onClick={() => handleExport('jpg')} className="flex items-center gap-2 px-3 py-2 text-xs text-gray-300 hover:bg-[#2d2d2d] hover:text-white text-left w-full">
                                    <ImageIcon size={14} className="text-amber-400"/> Save JPG
                                </button>
                                <div className="h-px bg-[#333] my-1"></div>
                                <button onClick={() => handleExport('pdf')} className="flex items-center gap-2 px-3 py-2 text-xs text-gray-300 hover:bg-[#2d2d2d] hover:text-white text-left w-full">
                                    <Printer size={14} className="text-rose-400"/> Print / PDF
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                <button onClick={() => setIsFullscreen(false)} className="absolute top-6 right-6 z-50 p-3 bg-[#161616] hover:bg-[#222] text-gray-400 hover:text-white rounded-full border border-[#333]"><X size={24}/></button>

                <div 
                    ref={containerRef}
                    className="w-full h-full cursor-grab active:cursor-grabbing relative overflow-hidden"
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={handleMouseUp}
                    onWheel={handleWheel}
                    style={{ backgroundColor: '#0b0b0b', backgroundImage: 'radial-gradient(#333 1px, transparent 1px)', backgroundSize: '24px 24px' }}
                >
                     <div 
                        className="absolute top-0 left-0 w-full h-full flex items-center justify-center transition-transform duration-75 ease-out origin-center pointer-events-none"
                        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }} 
                     >
                        <div className="mermaid-canvas-content pointer-events-auto bg-transparent p-10" dangerouslySetInnerHTML={{ __html: svg }} style={{ minWidth: '800px' }} />
                     </div>
                </div>
            </div>,
            document.body
        )}
    </>
  );
};

export default MermaidDiagram;
