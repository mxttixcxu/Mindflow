import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { OcclusionMask } from '../../types';
import { detectImageOcclusionMasks } from '../../services/geminiService';
import { useStudy, generateId } from '../../context/StudyContext';
import { useUI } from '../../context/UIContext';
import { X, Upload, Sparkles, Loader2, Trash2, Check, Image as ImageIcon } from 'lucide-react';

interface ImageOcclusionModalProps {
  open: boolean;
  onClose: () => void;
  onSaveCard: (cardData: { front: string; back: string; imageData: string; occlusionMasks: OcclusionMask[] }) => void;
}

const ImageOcclusionModal: React.FC<ImageOcclusionModalProps> = ({ open, onClose, onSaveCard }) => {
  const { settings } = useStudy();
  const { showToast } = useUI();
  const isIt = settings.language === 'it';

  const [imageData, setImageData] = useState<string>('');
  const [imageMime, setImageMime] = useState<string>('image/jpeg');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [masks, setMasks] = useState<OcclusionMask[]>([]);
  const [detecting, setDetecting] = useState(false);

  // Drag-to-draw box state (percentages 0..100)
  const imgBoxRef = useRef<HTMLDivElement>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurr, setDragCurr] = useState<{ x: number; y: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    // Resize large images slightly to keep IndexedDB/sync fast & snappy
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1100;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          // Fill white background before JPEG export so transparent PNG diagrams never turn pitch-black
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
          setImageData(dataUrl);
          setImageMime('image/jpeg');
          setMasks([]);
          if (!title) setTitle(file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '));
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleAutoDetect = async () => {
    if (!imageData) return;
    setDetecting(true);
    try {
      const base64 = imageData.includes(',') ? imageData.split(',')[1] : imageData;
      const res = await detectImageOcclusionMasks(base64, imageMime, settings.language);
      if (res.masks && res.masks.length > 0) {
        setMasks(res.masks.map(m => ({ ...m, id: m.id || generateId() })));
        showToast(isIt ? `${res.masks.length} etichette rilevate con Gemini Vision!` : `${res.masks.length} labels detected with Gemini Vision!`, 'success');
      } else {
        showToast(isIt ? 'Nessuna etichetta rilevata automaticamente. Trascina sull’immagine per disegnare riquadri!' : 'No labels auto-detected. Drag over the image to draw boxes!', 'info');
      }
    } catch (e: any) {
      showToast(e?.message || 'Vision detection error', 'error');
    } finally {
      setDetecting(false);
    }
  };

  const getRelPct = (clientX: number, clientY: number) => {
    const rect = imgBoxRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const pt = getRelPct(e.clientX, e.clientY);
    setDragStart(pt);
    setDragCurr(pt);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    setDragCurr(getRelPct(e.clientX, e.clientY));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    if (dragStart && dragCurr) {
      const x = Math.min(dragStart.x, dragCurr.x);
      const y = Math.min(dragStart.y, dragCurr.y);
      const w = Math.abs(dragCurr.x - dragStart.x);
      const h = Math.abs(dragCurr.y - dragStart.y);
      if (w >= 3 && h >= 2.5) {
        setMasks(prev => [...prev, { id: generateId(), x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), w: Number(w.toFixed(1)), h: Number(h.toFixed(1)), label: `#${prev.length + 1}` }]);
      }
    }
    setDragStart(null);
    setDragCurr(null);
  };

  const handlePointerCancel = () => {
    setDragStart(null);
    setDragCurr(null);
  };

  const handleSave = () => {
    if (!imageData || masks.length === 0) {
      showToast(isIt ? 'Carica un’immagine e aggiungi almeno 1 maschera.' : 'Upload an image and add at least 1 mask.', 'warning');
      return;
    }
    const labelsText = masks.map((m, i) => `${i + 1}. ${m.label || 'Hidden area'}`).join('\n');
    onSaveCard({
      front: title.trim() || (isIt ? 'Identifica le aree oscurate nell’immagine' : 'Identify the occluded areas'),
      back: notes.trim() || labelsText,
      imageData,
      occlusionMasks: masks,
    });
    setImageData('');
    setTitle('');
    setNotes('');
    setMasks([]);
    onClose();
  };

  return createPortal(
    <div onClick={onClose} className="fixed inset-0 z-[185] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div onClick={e => e.stopPropagation()} className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh] animate-scale-in">
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
            <ImageIcon size={16} className="text-violet-400" />
            {isIt ? 'Crea Flashcard Image Occlusion' : 'Create Image Occlusion Card'}
          </h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-input)]"><X size={16} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          <input ref={fileRef} type="file" accept="image/*" onChange={handleImagePick} className="hidden" />

          {!imageData ? (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full py-12 border-2 border-dashed border-[var(--border)] hover:border-violet-500/50 rounded-2xl flex flex-col items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            >
              <Upload size={28} className="text-violet-400" />
              <span className="text-sm font-bold">{isIt ? 'Carica Diagramma / Schema / Anatomia / Circuito' : 'Upload Diagram / Chart / Anatomy Image'}</span>
              <span className="text-xs opacity-70">{isIt ? 'Gemini Vision rileverà automaticamente le etichette da oscurare!' : 'Gemini Vision will auto-detect labels to mask!'}</span>
            </button>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-muted)]">
                  {isIt ? 'Trascina sull’immagine per aggiungere riquadri, oppure usa AI Vision:' : 'Drag over image to draw boxes, or auto-detect with AI:'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={detecting}
                    onClick={handleAutoDetect}
                    className="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    {detecting ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                    {isIt ? 'Rileva con Gemini Vision' : 'Auto-Detect (Gemini Vision)'}
                  </button>
                  <button type="button" onClick={() => fileRef.current?.click()} className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] text-xs text-[var(--text-muted)]">
                    {isIt ? 'Cambia foto' : 'Replace'}
                  </button>
                </div>
              </div>

              <div
                ref={imgBoxRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                className="relative w-full rounded-xl overflow-hidden border border-[var(--border)] select-none touch-none cursor-crosshair bg-black/20"
              >
                <img src={imageData} alt="Occlusion target" className="w-full h-auto block pointer-events-none" />

                {masks.map((m, idx) => (
                  <div
                    key={m.id}
                    style={{ left: `${m.x}%`, top: `${m.y}%`, width: `${m.w}%`, height: `${m.h}%` }}
                    className="absolute bg-violet-600/80 border-2 border-violet-300 rounded flex items-center justify-center group"
                  >
                    <span className="text-[10px] font-bold text-white drop-shadow px-1 truncate">{idx + 1}</span>
                    <button
                      type="button"
                      onClick={() => setMasks(prev => prev.filter(x => x.id !== m.id))}
                      className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center opacity-90 hover:scale-110"
                      title="Remove mask"
                    >
                      <X size={10} />
                    </button>
                  </div>
                ))}

                {dragStart && dragCurr && (
                  <div
                    style={{
                      left: `${Math.min(dragStart.x, dragCurr.x)}%`,
                      top: `${Math.min(dragStart.y, dragCurr.y)}%`,
                      width: `${Math.abs(dragCurr.x - dragStart.x)}%`,
                      height: `${Math.abs(dragCurr.y - dragStart.y)}%`,
                    }}
                    className="absolute bg-amber-400/35 border-2 border-dashed border-amber-400 rounded pointer-events-none"
                  />
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold uppercase text-[var(--text-muted)] block mb-1">{isIt ? 'Titolo / Domanda' : 'Prompt / Title'}</label>
                  <input value={title} onChange={e => setTitle(e.target.value)} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-violet-500" />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-[var(--text-muted)] block mb-1">{isIt ? 'Note sul Retro (opzionale)' : 'Back Notes (optional)'}</label>
                  <input value={notes} onChange={e => setNotes(e.target.value)} placeholder={isIt ? 'Dettagli extra...' : 'Extra details...'} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-violet-500" />
                </div>
              </div>

              {masks.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>{masks.length} {isIt ? 'aree oscurate pronte (modifica etichette):' : 'occluded masks ready (edit labels):'}</span>
                    <button type="button" onClick={() => setMasks([])} className="text-rose-400 hover:underline flex items-center gap-1">
                      <Trash2 size={12} /> {isIt ? 'Pulisci tutto' : 'Clear masks'}
                    </button>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto custom-scrollbar pr-1">
                    {masks.map((m, idx) => (
                      <div key={m.id} className="flex items-center gap-2 bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2.5 py-1.5">
                        <span className="text-[10px] font-mono font-bold text-violet-500 shrink-0">#{idx + 1}</span>
                        <input
                          value={m.label || ''}
                          onChange={(e) => setMasks(prev => prev.map(x => x.id === m.id ? { ...x, label: e.target.value } : x))}
                          placeholder={isIt ? 'Etichetta area...' : 'Area label...'}
                          className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-main)] outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setMasks(prev => prev.filter(x => x.id !== m.id))}
                          className="text-[var(--text-muted)] hover:text-rose-500 p-0.5 shrink-0"
                          title={isIt ? 'Rimuovi' : 'Remove'}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[var(--border)] flex justify-end gap-2 bg-[var(--bg-input)]/40">
          <button onClick={onClose} className="px-3.5 py-2 rounded-xl text-xs text-[var(--text-muted)] hover:bg-[var(--bg-input)]">{isIt ? 'Annulla' : 'Cancel'}</button>
          <button
            disabled={!imageData || masks.length === 0}
            onClick={handleSave}
            className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <Check size={14} /> {isIt ? 'Salva Image Occlusion' : 'Save Occlusion Card'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ImageOcclusionModal;
