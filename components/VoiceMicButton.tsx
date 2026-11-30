import React, { useState, useRef, useEffect } from 'react';
import { Mic, MicOff, Loader2 } from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { transcribeAudioGemini } from '../services/geminiService';

interface VoiceMicButtonProps {
  onTranscript: (text: string) => void;
  className?: string;
  size?: number;
  title?: string;
  preferGeminiSTT?: boolean; // Use Gemini 3.5 Transcribe (great for oral exam & technical terms!)
}

const VoiceMicButton: React.FC<VoiceMicButtonProps> = ({
  onTranscript,
  className = '',
  size = 18,
  title,
  preferGeminiSTT = false,
}) => {
  const { settings, t } = useStudy();
  const { showToast } = useUI();
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const onTranscriptRef = useRef(onTranscript);
  const isMountedRef = useRef(true);

  useEffect(() => { onTranscriptRef.current = onTranscript; }, [onTranscript]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      try { recognitionRef.current?.abort(); } catch {}
      if (mediaRecorderRef.current) {
        mediaRecorderRef.current.onstop = null;
        try { mediaRecorderRef.current.stop(); } catch {}
      }
      mediaStreamRef.current?.getTracks().forEach(tr => tr.stop());
    };
  }, []);

  const stopMediaRecorder = () => {
    try { mediaRecorderRef.current?.stop(); } catch {}
    setIsListening(false);
  };

  const startGeminiRecorder = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast(t('voice.notSupported'), 'warning');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach(tr => tr.stop());
        mediaStreamRef.current = null;
        if (!isMountedRef.current) {
          chunksRef.current = [];
          return;
        }
        const rawMime = (recorder.mimeType || 'audio/webm').split(';')[0].trim();
        const blob = new Blob(chunksRef.current, { type: rawMime || 'audio/webm' });
        chunksRef.current = [];
        if (blob.size < 400) return;

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const str = String(reader.result || '');
              resolve(str.includes(',') ? str.split(',')[1] : str);
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          if (!isMountedRef.current) return;
          const result = await transcribeAudioGemini(base64, rawMime || 'audio/webm', settings.language);
          if (isMountedRef.current && result?.text?.trim()) onTranscriptRef.current(result.text.trim());
        } catch (err: any) {
          if (isMountedRef.current) showToast(err?.message || t('voice.error'), 'error');
        } finally {
          if (isMountedRef.current) setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
    } catch {
      showToast(t('voice.permissionDenied'), 'error');
      setIsListening(false);
    }
  };

  const toggleListening = () => {
    if (isTranscribing) return;

    if (isListening) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        stopMediaRecorder();
        return;
      }
      try { recognitionRef.current?.stop(); } catch {}
      setIsListening(false);
      return;
    }

    const SpeechRecognitionAPI =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    // Prefer Gemini 3.5 Transcribe when requested or when Web Speech API is unavailable (e.g., Firefox / some WebViews)
    if (preferGeminiSTT || !SpeechRecognitionAPI) {
      startGeminiRecorder();
      return;
    }

    try {
      const recognition = new SpeechRecognitionAPI();
      recognition.lang = settings.language === 'it' ? 'it-IT' : 'en-US';
      recognition.continuous = true;
      recognition.interimResults = false;

      recognition.onstart = () => setIsListening(true);
      recognition.onresult = (event: any) => {
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) finalChunk += event.results[i][0].transcript + ' ';
        }
        const cleaned = finalChunk.trim();
        if (cleaned) onTranscriptRef.current(cleaned);
      };
      recognition.onerror = (event: any) => {
        setIsListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          showToast(t('voice.permissionDenied'), 'error');
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          // Graceful fallback to Gemini MediaRecorder STT
          startGeminiRecorder();
        }
      };
      recognition.onend = () => setIsListening(false);

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      startGeminiRecorder();
    }
  };

  return (
    <button
      type="button"
      disabled={isTranscribing}
      onClick={toggleListening}
      className={`transition-all flex items-center justify-center ${
        isListening
          ? 'bg-rose-500 text-white animate-pulse shadow-lg shadow-rose-500/30'
          : isTranscribing
            ? 'bg-violet-500/20 text-violet-400'
            : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
      } ${className}`}
      title={title || (isTranscribing ? 'Transcribing...' : isListening ? t('voice.stop') : t('voice.start'))}
      aria-label={isListening ? t('voice.stop') : t('voice.start')}
    >
      {isTranscribing ? <Loader2 size={size} className="animate-spin" /> : isListening ? <MicOff size={size} /> : <Mic size={size} />}
    </button>
  );
};

export default VoiceMicButton;
