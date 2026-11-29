import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { VaultDocument } from '../types';
import { useStudy } from '../context/StudyContext';
import { idbGetVaultBlob } from '../utils/indexedDb';
import { uploadToGeminiFiles } from '../services/geminiService';
import { FolderArchive, X, Check, FileText, Image as ImageIcon, Cloud, Film, Music, FileSpreadsheet, FileCode } from 'lucide-react';
import { categorizeMedia } from '../utils/mediaFiles';

/**
 * Ensures a VaultDocument is ready to send to any Gemini endpoint:
 * - If its Gemini Files API URI is still fresh (<46h old), returns { fileUri } directly (0 upload latency!).
 * - Otherwise loads its local blob from IndexedDB, uploads to Gemini Files API, updates metadata, or falls back to inline base64!
 */
export async function resolveVaultDocumentForAI(
  doc: VaultDocument,
  updateVaultDocument: (id: string, updates: Partial<VaultDocument>) => void
): Promise<{
  fileUri?: { uri: string; mimeType: string; name?: string };
  inlineFile?: { mimeType: string; data: string; name?: string };
}> {
  const now = Date.now();
  if (doc.geminiFileUri && doc.geminiFileExpiresAt && doc.geminiFileExpiresAt - now > 2 * 60 * 60 * 1000) {
    return {
      fileUri: { uri: doc.geminiFileUri, mimeType: doc.mimeType, name: doc.fileName }
    };
  }

  const blob = await idbGetVaultBlob(doc.id);
  const base64 = blob?.base64;
  if (!base64) {
    if (doc.geminiFileUri) {
      return { fileUri: { uri: doc.geminiFileUri, mimeType: doc.mimeType, name: doc.fileName } };
    }
    throw new Error(`File "${doc.fileName}" non trovato nella cache locale di questo dispositivo. Ricaricalo nel Knowledge Vault.`);
  }

  try {
    const uploaded = await uploadToGeminiFiles(base64, doc.mimeType, doc.fileName);
    updateVaultDocument(doc.id, {
      geminiFileUri: uploaded.uri,
      geminiFileExpiresAt: uploaded.expiresAt,
    });
    return {
      fileUri: { uri: uploaded.uri, mimeType: uploaded.mimeType || doc.mimeType, name: doc.fileName }
    };
  } catch {
    // Fallback cleanly to inline base64 if Files API is unreachable
    return {
      inlineFile: { mimeType: doc.mimeType, data: base64, name: doc.fileName }
    };
  }
}

interface VaultPickerModalProps {
  open: boolean;
  onClose: () => void;
  selectedIds?: string[];
  multiSelect?: boolean;
  onConfirm: (docs: VaultDocument[]) => void;
}

const VaultPickerModal: React.FC<VaultPickerModalProps> = ({
  open,
  onClose,
  selectedIds = [],
  multiSelect = true,
  onConfirm,
}) => {
  const { vaultDocuments, tests, settings } = useStudy();
  const [picked, setPicked] = useState<string[]>(selectedIds);
  const isIt = settings.language === 'it';

  useEffect(() => {
    if (open) setPicked(selectedIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const toggle = (id: string) => {
    if (multiSelect) {
      setPicked(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
    } else {
      setPicked([id]);
    }
  };

  const testMap = new Map(tests.map(ex => [ex.id, ex.title]));

  return createPortal(
    <div onClick={onClose} className="fixed inset-0 z-[180] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div onClick={e => e.stopPropagation()} className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80dvh] animate-scale-in">
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
            <FolderArchive size={16} className="text-amber-400" />
            {isIt ? 'Seleziona dal Knowledge Vault' : 'Pick from Knowledge Vault'}
          </h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-input)]"><X size={16} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2 custom-scrollbar">
          {vaultDocuments.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              {isIt ? 'Il tuo Knowledge Vault è vuoto. Carica PDF o appunti nella sezione Vault!' : 'Your Knowledge Vault is empty. Upload PDFs or notes in the Vault page!'}
            </div>
          ) : (
            vaultDocuments.map(doc => {
              const isSelected = picked.includes(doc.id);
              const isCached = Boolean(doc.geminiFileUri && doc.geminiFileExpiresAt && doc.geminiFileExpiresAt > Date.now());
              const kind = categorizeMedia(doc.mimeType);
              const iconBoxClass =
                kind === 'image' ? 'bg-blue-500/15 text-blue-400'
                  : kind === 'video' ? 'bg-purple-500/15 text-purple-400'
                  : kind === 'audio' ? 'bg-emerald-500/15 text-emerald-400'
                  : kind === 'office' ? 'bg-cyan-500/15 text-cyan-400'
                  : kind === 'text' ? 'bg-slate-500/15 text-slate-400'
                  : 'bg-amber-500/15 text-amber-400';
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => toggle(doc.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-all flex items-center gap-3 ${
                    isSelected
                      ? 'bg-violet-500/15 border-violet-500/45'
                      : 'bg-[var(--bg-input)]/60 border-[var(--border)] hover:border-violet-500/30'
                  }`}
                >
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${iconBoxClass}`}>
                    {kind === 'image' ? <ImageIcon size={16} /> : kind === 'video' ? <Film size={16} /> : kind === 'audio' ? <Music size={16} /> : kind === 'office' ? <FileSpreadsheet size={16} /> : kind === 'text' ? <FileCode size={16} /> : <FileText size={16} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-bold text-[var(--text-main)] truncate">{doc.title}</div>
                    <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-2 mt-0.5 flex-wrap">
                      <span>{(doc.sizeBytes / 1024 / 1024).toFixed(2)} MB</span>
                      {doc.testId && testMap.get(doc.testId) && <span className="text-violet-400">🎓 {testMap.get(doc.testId)}</span>}
                      {isCached && <span className="text-emerald-400 inline-flex items-center gap-0.5"><Cloud size={10} /> Gemini Cache</span>}
                    </div>
                  </div>
                  <div className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${isSelected ? 'bg-violet-600 border-violet-600 text-white' : 'border-[var(--border)]'}`}>
                    {isSelected && <Check size={12} />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-5 py-3 border-t border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--bg-input)]/40">
          <span className="text-xs text-[var(--text-muted)] font-mono">
            {picked.length} {isIt ? 'selezionati' : 'selected'}
          </span>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs text-[var(--text-muted)] hover:bg-[var(--bg-input)]">
              {isIt ? 'Annulla' : 'Cancel'}
            </button>
            <button
              disabled={picked.length === 0}
              onClick={() => {
                onConfirm(vaultDocuments.filter(d => picked.includes(d.id)));
                onClose();
              }}
              className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Check size={13} /> {isIt ? 'Usa selezionati' : 'Use Selected'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default VaultPickerModal;
