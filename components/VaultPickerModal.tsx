import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { VaultDocument } from '../types';
import { useStudy } from '../context/StudyContext';
import { idbGetVaultBlob, idbSaveVaultBlob } from '../utils/indexedDb';
import { uploadFileRawToGemini, uploadToGeminiFiles } from '../services/geminiService';
import { syncService } from '../services/SyncService';
import { FolderArchive, X, Check, FileText, Image as ImageIcon, Cloud, Film, Music, FileSpreadsheet, FileCode } from 'lucide-react';
import { categorizeMedia, fileToBase64 } from '../utils/mediaFiles';

function base64ToFile(base64: string, mimeType: string, fileName: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], fileName, { type: mimeType });
}

/**
 * Ensures a VaultDocument is ready to send to any Gemini endpoint:
 * - If its Gemini Files API URI is still fresh (<46h old), returns { fileUri } directly (0 upload latency!).
 * - Otherwise loads its local blob from IndexedDB (or hydrates it transparently from Cloud Vault Storage if uploaded on another device!).
 * - Uploads via streaming `/api/gemini/files/upload-raw` to refresh the 48h Gemini URI, updating metadata.
 */
export async function resolveVaultDocumentForAI(
  doc: VaultDocument,
  updateVaultDocument: (id: string, updates: Partial<VaultDocument>) => void,
  options?: { requireCacheRefresh?: boolean }
): Promise<{
  fileUri?: { uri: string; mimeType: string; name?: string };
  inlineFile?: { mimeType: string; data: string; name?: string };
}> {
  const now = Date.now();
  if (!options?.requireCacheRefresh && doc.geminiFileUri && doc.geminiFileExpiresAt && doc.geminiFileExpiresAt - now > 2 * 60 * 60 * 1000) {
    return {
      fileUri: { uri: doc.geminiFileUri, mimeType: doc.mimeType, name: doc.fileName }
    };
  }

  let blob = await idbGetVaultBlob(doc.id);
  let base64 = blob?.base64;

  // Cross-device hydration: fetch binary blob from Cloud Vault Storage if not in local IndexedDB
  if (!base64) {
    try {
      const cloudBlob = await syncService.downloadVaultBlobCloud(doc.id);
      if (cloudBlob && cloudBlob.size > 0) {
        const mime = cloudBlob.type || doc.mimeType;
        const downloadedFile = new File([cloudBlob], doc.fileName, { type: mime });
        base64 = await fileToBase64(downloadedFile);
        await idbSaveVaultBlob({ id: doc.id, base64, mimeType: mime, fileName: doc.fileName }).catch(() => {});
      }
    } catch {
      // ignore cloud fetch miss, handled below
    }
  }

  if (!base64) {
    // Only reuse an existing Gemini URI if it has NOT expired
    const stillValid = Boolean(doc.geminiFileUri && (!doc.geminiFileExpiresAt || doc.geminiFileExpiresAt > now));
    if (stillValid && !options?.requireCacheRefresh) {
      return { fileUri: { uri: doc.geminiFileUri!, mimeType: doc.mimeType, name: doc.fileName } };
    }
    throw new Error(
      `File "${doc.fileName}" non trovato né in locale né nel Cloud Vault (o cache Gemini scaduta). Ricaricalo nel Knowledge Vault.`
    );
  }

  try {
    let uploaded: { uri: string; mimeType?: string; expiresAt: number };
    try {
      const file = base64ToFile(base64, doc.mimeType, doc.fileName);
      uploaded = await uploadFileRawToGemini(file, { mimeType: doc.mimeType });
    } catch (rawErr) {
      // Fallback to JSON base64 upload only for files under ~25 MB
      if (base64.length < 34 * 1024 * 1024) {
        uploaded = await uploadToGeminiFiles(base64, doc.mimeType, doc.fileName);
      } else {
        throw rawErr;
      }
    }
    updateVaultDocument(doc.id, {
      geminiFileUri: uploaded.uri,
      geminiFileExpiresAt: uploaded.expiresAt,
    });
    return {
      fileUri: { uri: uploaded.uri, mimeType: uploaded.mimeType || doc.mimeType, name: doc.fileName }
    };
  } catch (err) {
    if (options?.requireCacheRefresh) {
      throw err;
    }
    // Fallback cleanly to inline base64 only for smaller files
    if (base64.length < 34 * 1024 * 1024) {
      return {
        inlineFile: { mimeType: doc.mimeType, data: base64, name: doc.fileName }
      };
    }
    throw err;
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
