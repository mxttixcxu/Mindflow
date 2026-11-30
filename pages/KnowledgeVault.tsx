import React, { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStudy, generateId } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { uploadFileRawToGemini, uploadToGeminiFiles } from '../services/geminiService';
import { syncService } from '../services/SyncService';
import PageHeader from '../components/PageHeader';
import { VaultDocument } from '../types';
import {
  FolderArchive, Upload, FileText, Image as ImageIcon, Trash2, MessageSquare,
  Layers, GraduationCap, Mic, Cloud, Loader2, Search, RefreshCw,
  Film, Music, FileSpreadsheet, FileCode
} from 'lucide-react';
import { resolveVaultDocumentForAI } from '../components/VaultPickerModal';
import { ORAL_MEDIA_ACCEPT, inferMediaMimeType, categorizeMedia, fileToBase64 } from '../utils/mediaFiles';

const KnowledgeVault: React.FC = () => {
  const {
    vaultDocuments, tests, settings,
    addVaultDocument, updateVaultDocument, deleteVaultDocument
  } = useStudy();
  const { showToast, confirmDialog } = useUI();
  const navigate = useNavigate();
  const isIt = settings.language === 'it';

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedTestFilter, setSelectedTestFilter] = useState<string>('all');
  const [uploadTestId, setUploadTestId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const realTests = useMemo(() => tests.filter(ex => ex.type !== 'simulation'), [tests]);
  const testMap = useMemo(() => new Map(realTests.map(ex => [ex.id, ex])), [realTests]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vaultDocuments.filter(doc => {
      if (selectedTestFilter !== 'all' && doc.testId !== selectedTestFilter) return false;
      if (q && !doc.title.toLowerCase().includes(q) && !doc.fileName.toLowerCase().includes(q) && !(doc.subject || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [vaultDocuments, selectedTestFilter, searchQuery]);

  const processUploadFiles = async (files: File[]) => {
    if (files.length === 0) return;

    setUploading(true);
    let added = 0;

    for (const file of files) {
      if (file.size > 40 * 1024 * 1024) {
        showToast(`${file.name}: max 40 MB`, 'warning');
        continue;
      }

      try {
        const mimeType = inferMediaMimeType(file.name, file.type);
        const base64 = await fileToBase64(file);
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        const linkedExam = uploadTestId ? testMap.get(uploadTestId) : undefined;
        const docId = generateId();

        // Run Gemini Files API upload & Cloud Vault binary sync in parallel
        const [geminiRes, cloudRes] = await Promise.all([
          (async () => {
            try {
              return await uploadFileRawToGemini(file, { mimeType });
            } catch {
              if (file.size < 24 * 1024 * 1024) {
                try {
                  return await uploadToGeminiFiles(base64, mimeType, file.name);
                } catch {
                  return null;
                }
              }
              return null;
            }
          })(),
          syncService.uploadVaultBlobCloud(docId, file, mimeType, file.name).catch(() => null),
        ]);

        const doc: VaultDocument = {
          id: docId,
          title: cleanTitle,
          fileName: file.name,
          mimeType,
          sizeBytes: file.size,
          testId: uploadTestId || undefined,
          subject: linkedExam?.subject || linkedExam?.title,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          geminiFileUri: geminiRes?.uri,
          geminiFileExpiresAt: geminiRes?.expiresAt,
          cloudBlobPath: cloudRes || undefined,
        };

        await addVaultDocument(doc, base64);
        added++;
      } catch (err: any) {
        showToast(`${file.name}: ${err?.message || 'Upload error'}`, 'error');
      }
    }

    setUploading(false);
    if (added > 0) {
      showToast(
        isIt
          ? `${added} ${added === 1 ? 'documento salvato' : 'documenti salvati'} nel Knowledge Vault!`
          : `${added} document(s) saved to Knowledge Vault!`,
        'success'
      );
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await processUploadFiles(files);
  };

  const handleRefreshGeminiCache = async (doc: VaultDocument) => {
    setSyncingId(doc.id);
    try {
      await resolveVaultDocumentForAI({ ...doc, geminiFileExpiresAt: 0 }, updateVaultDocument, { requireCacheRefresh: true });
      showToast(isIt ? 'Cache Gemini 48h aggiornata!' : 'Gemini 48h file cache refreshed!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Refresh failed', 'error');
    } finally {
      setSyncingId(null);
    }
  };

  const handleDeleteDoc = async (doc: VaultDocument) => {
    const ok = await confirmDialog({
      title: isIt ? 'Elimina Documento' : 'Delete Document',
      message: isIt ? `Rimuovere "${doc.title}" dal Knowledge Vault?` : `Remove "${doc.title}" from Knowledge Vault?`,
      confirmLabel: isIt ? 'Elimina' : 'Delete',
      cancelLabel: isIt ? 'Annulla' : 'Cancel',
      variant: 'danger',
    });
    if (ok) deleteVaultDocument(doc.id);
  };

  const totalSizeMB = vaultDocuments.reduce((acc, d) => acc + d.sizeBytes, 0) / (1024 * 1024);

  return (
    <div className="px-4 pt-3 pb-10 sm:p-6 md:p-8 max-w-6xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen animate-fade-in space-y-6">
      <PageHeader
        title="Knowledge Vault"
        icon={FolderArchive}
        subtitle={
          isIt
            ? `Carica i tuoi PDF/appunti una sola volta e riusali istantaneamente in AI Coach, Flashcard, Esami Scritti e Orali (${totalSizeMB.toFixed(1)} MB)`
            : `Upload PDFs & study notes once and reuse them across AI Coach, Flashcards, Written & Oral Exams (${totalSizeMB.toFixed(1)} MB)`
        }
      />

      {/* Upload Dropzone Bar */}
      <div
        onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={e => { if (e.currentTarget === e.target) setIsDragging(false); }}
        onDrop={e => {
          e.preventDefault();
          setIsDragging(false);
          const dropped = Array.from(e.dataTransfer.files || []);
          void processUploadFiles(dropped);
        }}
        className={`bg-[var(--bg-card)] border-2 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm transition-colors ${
          isDragging ? 'border-violet-500 bg-violet-500/5 border-dashed' : 'border-[var(--border)]'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="p-3 rounded-2xl bg-amber-500/15 text-amber-400 shrink-0">
            <Upload size={22} />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[var(--text-main)]">
              {isDragging
                ? (isIt ? 'Rilascia qui i file per caricarli nel Vault' : 'Drop files here to upload to Vault')
                : (isIt ? 'Aggiungi o trascina PDF, Slide, Immagini, Video o Audio' : 'Add or drop PDFs, Slides, Images, Video or Audio')}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {isIt
                ? 'Archiviazione IndexedDB + Cloud Vault sincronizzato (fino a 40 MB/file) + Cache Gemini 48h automatica.'
                : 'IndexedDB + synced Cloud Vault storage (up to 40 MB/file) + automatic 48h Gemini Files caching.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {realTests.length > 0 && (
            <select
              value={uploadTestId}
              onChange={e => setUploadTestId(e.target.value)}
              className="px-3 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] text-xs text-[var(--text-main)] outline-none focus:border-violet-500 max-w-[180px]"
            >
              <option value="">🎓 {isIt ? 'Collega a Esame...' : 'Link to Exam...'}</option>
              {realTests.map(ex => <option key={ex.id} value={ex.id}>{ex.title}</option>)}
            </select>
          )}
          <input ref={fileInputRef} type="file" multiple accept={ORAL_MEDIA_ACCEPT} onChange={handleFileUpload} className="hidden" />
          <button
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-violet-500/20 transition-all"
          >
            {uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
            {uploading ? (isIt ? 'Caricamento...' : 'Uploading...') : (isIt ? 'Carica Documenti' : 'Upload Documents')}
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setSelectedTestFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
              selectedTestFilter === 'all'
                ? 'bg-[var(--text-main)] text-[var(--bg-main)] border-[var(--text-main)]'
                : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)]'
            }`}
          >
            {isIt ? 'Tutti' : 'All'} ({vaultDocuments.length})
          </button>
          {realTests.map(ex => {
            const count = vaultDocuments.filter(d => d.testId === ex.id).length;
            if (count === 0) return null;
            return (
              <button
                key={ex.id}
                onClick={() => setSelectedTestFilter(ex.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
                  selectedTestFilter === ex.id
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)]'
                }`}
              >
                🎓 {ex.title} ({count})
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-56">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={isIt ? 'Cerca documento...' : 'Search document...'}
            className="w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-xl pl-9 pr-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-violet-500"
          />
        </div>
      </div>

      {/* Documents Grid */}
      {filteredDocs.length === 0 ? (
        <div className="p-14 rounded-2xl border border-dashed border-[var(--border)] text-center space-y-2">
          <FolderArchive size={36} className="mx-auto text-[var(--text-muted)] opacity-35" />
          <p className="text-sm font-semibold text-[var(--text-main)]">
            {isIt ? 'Nessun documento nel Vault' : 'No documents in your Vault yet'}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {isIt ? 'Carica una dispensa PDF o slide per usarle in tutta l’app con un solo click.' : 'Upload a lecture PDF or slide deck to use it everywhere in one click.'}
          </p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredDocs.map(doc => {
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
              <div key={doc.id} className="bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500/35 rounded-2xl p-4 flex flex-col justify-between gap-4 transition-all shadow-sm">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBoxClass}`}>
                        {kind === 'image' ? <ImageIcon size={20} /> : kind === 'video' ? <Film size={20} /> : kind === 'audio' ? <Music size={20} /> : kind === 'office' ? <FileSpreadsheet size={20} /> : kind === 'text' ? <FileCode size={20} /> : <FileText size={20} />}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[var(--text-main)] truncate" title={doc.title}>{doc.title}</h3>
                        <p className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                          {(doc.sizeBytes / 1024 / 1024).toFixed(2)} MB · {doc.fileName.split('.').pop()?.toUpperCase()}
                        </p>
                      </div>
                    </div>
                    <button onClick={() => handleDeleteDoc(doc)} className="p-1.5 text-[var(--text-muted)] hover:text-rose-400 rounded-lg hover:bg-rose-500/10 shrink-0" title={isIt ? 'Elimina' : 'Delete'}>
                      <Trash2 size={14} />
                    </button>
                  </div>

                  {/* Exam Link & Gemini Cache Status */}
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={doc.testId || ''}
                      onChange={e => updateVaultDocument(doc.id, { testId: e.target.value || undefined, subject: e.target.value ? testMap.get(e.target.value)?.title : undefined })}
                      className="flex-1 min-w-0 bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2 py-1 text-[11px] text-[var(--text-muted)] outline-none"
                    >
                      <option value="">{isIt ? 'Nessun esame collegato' : 'Unlinked'}</option>
                      {realTests.map(ex => <option key={ex.id} value={ex.id}>🎓 {ex.title}</option>)}
                    </select>

                    <button
                      onClick={() => handleRefreshGeminiCache(doc)}
                      disabled={syncingId === doc.id}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 shrink-0 ${
                        isCached
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                          : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:text-violet-400'
                      }`}
                      title={isIt ? 'Aggiorna cache Gemini 48h' : 'Refresh Gemini 48h cache'}
                    >
                      {syncingId === doc.id ? <Loader2 size={10} className="animate-spin" /> : isCached ? <Cloud size={10} /> : <RefreshCw size={10} />}
                      {isCached ? 'AI Ready' : 'Cache'}
                    </button>
                  </div>
                </div>

                {/* 1-Click Launch Actions across ALL Modules */}
                <div className="grid grid-cols-2 gap-1.5 pt-3 border-t border-[var(--border)]">
                  <button
                    onClick={() => navigate('/chat', { state: { vaultDocId: doc.id } })}
                    className="py-1.5 px-2.5 rounded-lg bg-[var(--bg-input)] hover:bg-indigo-500/15 hover:text-indigo-400 border border-[var(--border)] text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <MessageSquare size={12} /> AI Coach
                  </button>
                  <button
                    onClick={() => navigate('/cards', { state: { vaultDocId: doc.id, action: 'flashcards' } })}
                    className="py-1.5 px-2.5 rounded-lg bg-[var(--bg-input)] hover:bg-violet-500/15 hover:text-violet-400 border border-[var(--border)] text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Layers size={12} /> Flashcards
                  </button>
                  <button
                    onClick={() => navigate('/cards', { state: { vaultDocId: doc.id, action: 'quiz' } })}
                    className="py-1.5 px-2.5 rounded-lg bg-[var(--bg-input)] hover:bg-emerald-500/15 hover:text-emerald-400 border border-[var(--border)] text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <GraduationCap size={12} /> {isIt ? 'Esame Scritto' : 'Written Exam'}
                  </button>
                  <button
                    onClick={() => navigate('/cards', { state: { vaultDocId: doc.id, action: 'oral' } })}
                    className="py-1.5 px-2.5 rounded-lg bg-[var(--bg-input)] hover:bg-rose-500/15 hover:text-rose-400 border border-[var(--border)] text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Mic size={12} /> {isIt ? 'Orale AI' : 'Oral Exam'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default KnowledgeVault;
