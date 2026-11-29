import React, { useState, useRef, useEffect } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { useUI } from '../context/UIContext';

interface VoiceMicButtonProps {
  onTranscript: (text: string) => void;
  className?: string;
  size?: number;
  title?: string;
}

const VoiceMicButton: React.FC<VoiceMicButtonProps> = ({
  onTranscript,
  className = '',
  size = 18,
  title,
}) => {
  const { settings, t } = useStudy();
  const { showToast } = useUI();
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const onTranscriptRef = useRef(onTranscript);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
        recognitionRef.current = null;
      }
    };
  }, []);

  const toggleListening = () => {
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      setIsListening(false);
      return;
    }

    const SpeechRecognitionAPI =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognitionAPI) {
      showToast(t('voice.notSupported'), 'warning');
      return;
    }

    try {
      const recognition = new SpeechRecognitionAPI();
      recognition.lang = settings.language === 'it' ? 'it-IT' : 'en-US';
      recognition.continuous = true;
      recognition.interimResults = false;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: any) => {
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            finalChunk += event.results[i][0].transcript + ' ';
          }
        }
        const cleaned = finalChunk.trim();
        if (cleaned) {
          onTranscriptRef.current(cleaned);
        }
      };

      recognition.onerror = (event: any) => {
        setIsListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          showToast(t('voice.permissionDenied'), 'error');
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          showToast(t('voice.error'), 'error');
        }
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      showToast(t('voice.error'), 'error');
    }
  };

  return (
    <button
      type="button"
      onClick={toggleListening}
      className={`transition-all flex items-center justify-center ${
        isListening
          ? 'bg-rose-500 text-white animate-pulse shadow-lg shadow-rose-500/30'
          : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
      } ${className}`}
      title={title || (isListening ? t('voice.stop') : t('voice.start'))}
      aria-label={isListening ? t('voice.stop') : t('voice.start')}
    >
      {isListening ? <MicOff size={size} /> : <Mic size={size} />}
    </button>
  );
};

export default VoiceMicButton;
