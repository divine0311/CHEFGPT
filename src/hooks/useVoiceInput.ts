import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceState = 'idle' | 'listening' | 'paused';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

const GREETING_REGEX = /\b(hi+|hello+|hey+|namaste|namaskar|hola|salaam|salam|hii+|yo|good morning|good afternoon|good evening|kya haal|kaise ho)\b/i;

export function useVoiceInput() {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [committedText, setCommittedText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [isGreetingDetected, setIsGreetingDetected] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [speechLang, setSpeechLang] = useState<'en-IN' | 'hi-IN' | 'en-US'>('en-IN');

  const voiceStateRef = useRef<VoiceState>('idle');
  const committedRef = useRef('');
  const interimRef = useRef('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const hasSpokenSegmentRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const usingFallbackRecorderRef = useRef(false);
  const manualPauseRequestedRef = useRef(false);
  const baseCommittedBeforeSegmentRef = useRef('');

  const setSyncedVoiceState = useCallback((next: VoiceState) => {
    voiceStateRef.current = next;
    setVoiceState(next);
  }, []);

  const updateCommitted = useCallback((next: string) => {
    committedRef.current = next;
    setCommittedText(next);
  }, []);

  const updateInterim = useCallback((next: string) => {
    interimRef.current = next;
    setInterimText(next);
  }, []);

  const checkGreeting = useCallback((text: string) => {
    if (GREETING_REGEX.test(text)) {
      setIsGreetingDetected(true);
    }
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const cleanupAudioGraph = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const transcribeFallbackBlob = useCallback(async (blob: Blob) => {
    if (blob.size < 100) return;
    setIsTranscribing(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });

      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: base64, mimeType: blob.type || 'audio/webm' }),
      });
      if (!res.ok) throw new Error('Transcription failed');
      const data = await res.json();
      const segment = String(data.transcript || '').trim();
      if (segment) {
        const joined = [committedRef.current, segment].filter(Boolean).join(' ').trim();
        updateCommitted(joined);
        checkGreeting(joined);
      }
    } catch {
      setErrorMessage('Could not transcribe voice. You can type or try speaking again.');
    } finally {
      setIsTranscribing(false);
    }
  }, [checkGreeting, updateCommitted]);

  const pauseListening = useCallback(() => {
    if (voiceStateRef.current !== 'listening') return;
    manualPauseRequestedRef.current = true;
    clearSilenceTimer();

    // Flush any interim speech into committed text immediately so Send Arrow enables at once
    if (interimRef.current.trim()) {
      const merged = [committedRef.current, interimRef.current.trim()].filter(Boolean).join(' ').trim();
      updateCommitted(merged);
      baseCommittedBeforeSegmentRef.current = merged;
    }
    updateInterim('');

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      recognitionRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    } else {
      cleanupAudioGraph();
    }

    setSyncedVoiceState('paused');
  }, [cleanupAudioGraph, clearSilenceTimer, setSyncedVoiceState, updateCommitted, updateInterim]);

  const schedulePauseAfterSilence = useCallback((ms = 1700) => {
    clearSilenceTimer();
    silenceTimerRef.current = window.setTimeout(() => {
      if (voiceStateRef.current === 'listening' && hasSpokenSegmentRef.current) {
        pauseListening();
      }
    }, ms);
  }, [clearSilenceTimer, pauseListening]);

  const startFallbackRecorder = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioContextRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      if (typeof MediaRecorder !== 'undefined') {
        audioChunksRef.current = [];
        const recorder = new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };
        recorder.onstop = () => {
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          audioChunksRef.current = [];
          cleanupAudioGraph();
          if (usingFallbackRecorderRef.current) {
            void transcribeFallbackBlob(blob);
          }
        };
        recorder.start(250);
      }

      const tick = () => {
        if (voiceStateRef.current !== 'listening') return;
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
        const normalized = Math.min(1, sum / dataArray.length / 70);
        setAudioLevel(normalized);

        if (normalized > 0.14) {
          hasSpokenSegmentRef.current = true;
          schedulePauseAfterSilence(1800);
        }

        animFrameRef.current = requestAnimationFrame(tick);
      };
      animFrameRef.current = requestAnimationFrame(tick);
      return true;
    } catch {
      return false;
    }
  }, [cleanupAudioGraph, schedulePauseAfterSilence, transcribeFallbackBlob]);

  const startListening = useCallback(async (append = false) => {
    setErrorMessage(null);
    manualPauseRequestedRef.current = false;
    hasSpokenSegmentRef.current = false;

    if (!append) {
      updateCommitted('');
      updateInterim('');
      baseCommittedBeforeSegmentRef.current = '';
      setIsGreetingDetected(false);
    } else {
      baseCommittedBeforeSegmentRef.current = committedRef.current;
      updateInterim('');
    }

    setSyncedVoiceState('listening');

    const SpeechRecognitionCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      usingFallbackRecorderRef.current = true;
      const micOk = await startFallbackRecorder();
      if (!micOk) {
        setErrorMessage('Microphone permission is required to speak with ChefGPT.');
        setSyncedVoiceState(append && committedRef.current ? 'paused' : 'idle');
      }
      return;
    }

    // Do NOT open getUserMedia concurrently with SpeechRecognition to prevent mic contention on mobile/desktop Chrome
    usingFallbackRecorderRef.current = false;

    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = speechLang;
    recognitionRef.current = recognition;

    recognition.onstart = () => {
      setSyncedVoiceState('listening');
    };

    recognition.onspeechstart = () => {
      setAudioLevel(0.65);
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      // Build full segment transcript from all results in this recognition session
      let sessionFinal = '';
      let sessionInterim = '';

      for (let i = 0; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          sessionFinal += transcript + ' ';
        } else {
          sessionInterim += transcript;
        }
      }

      const fullCommitted = [baseCommittedBeforeSegmentRef.current, sessionFinal.trim()]
        .filter(Boolean)
        .join(' ')
        .trim();

      if (sessionFinal.trim()) {
        updateCommitted(fullCommitted);
        checkGreeting(fullCommitted);
        hasSpokenSegmentRef.current = true;
      }

      if (sessionInterim.trim()) {
        updateInterim(sessionInterim.trim());
        checkGreeting(sessionInterim);
        hasSpokenSegmentRef.current = true;
        setAudioLevel(0.75);
      } else {
        updateInterim('');
        setAudioLevel(0.25);
      }

      if (hasSpokenSegmentRef.current && voiceStateRef.current === 'listening') {
        schedulePauseAfterSilence(1700);
      }
    };

    recognition.onspeechend = () => {
      setAudioLevel(0.1);
      if (hasSpokenSegmentRef.current && voiceStateRef.current === 'listening') {
        schedulePauseAfterSilence(900);
      }
    };

    recognition.onerror = async (event: SpeechRecognitionErrorEventLike) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setErrorMessage('Please allow microphone access so ChefGPT can hear you.');
        setAudioLevel(0);
        setSyncedVoiceState(committedRef.current ? 'paused' : 'idle');
        return;
      }

      // Fall back to MediaRecorder + Gemini Transcribe on network/audio-capture/aborted errors
      if (
        (event.error === 'network' || event.error === 'audio-capture' || event.error === 'aborted') &&
        !usingFallbackRecorderRef.current &&
        !manualPauseRequestedRef.current
      ) {
        usingFallbackRecorderRef.current = true;
        recognitionRef.current = null;
        const ok = await startFallbackRecorder();
        if (!ok) {
          setErrorMessage('Microphone unavailable. You can type your query in the box.');
          setSyncedVoiceState(committedRef.current ? 'paused' : 'idle');
        }
        return;
      }

      if (event.error === 'no-speech' && voiceStateRef.current === 'listening') {
        if (hasSpokenSegmentRef.current || committedRef.current) {
          pauseListening();
        }
      }
    };

    recognition.onend = () => {
      if (usingFallbackRecorderRef.current) return;
      setAudioLevel(0);

      // Ensure any remaining interim text is preserved
      if (interimRef.current.trim()) {
        const merged = [committedRef.current, interimRef.current.trim()].filter(Boolean).join(' ').trim();
        updateCommitted(merged);
        baseCommittedBeforeSegmentRef.current = merged;
        updateInterim('');
      }

      if (manualPauseRequestedRef.current) {
        return;
      }

      if (voiceStateRef.current === 'listening') {
        if (hasSpokenSegmentRef.current || committedRef.current.trim()) {
          setSyncedVoiceState('paused');
        } else {
          setSyncedVoiceState('idle');
        }
      }
    };

    try {
      recognition.start();
    } catch {
      setAudioLevel(0);
      setSyncedVoiceState(committedRef.current ? 'paused' : 'idle');
    }
  }, [
    checkGreeting,
    pauseListening,
    schedulePauseAfterSilence,
    setSyncedVoiceState,
    speechLang,
    startFallbackRecorder,
    updateCommitted,
    updateInterim,
  ]);

  const resetQuery = useCallback(() => {
    clearSilenceTimer();
    manualPauseRequestedRef.current = true;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      usingFallbackRecorderRef.current = false;
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    cleanupAudioGraph();
    updateCommitted('');
    updateInterim('');
    baseCommittedBeforeSegmentRef.current = '';
    setIsGreetingDetected(false);
    setErrorMessage(null);
    setSyncedVoiceState('idle');
  }, [cleanupAudioGraph, clearSilenceTimer, setSyncedVoiceState, updateCommitted, updateInterim]);

  const consumeQueryForSend = useCallback((): string => {
    const full = [committedRef.current, interimRef.current.trim()].filter(Boolean).join(' ').trim();
    resetQuery();
    return full;
  }, [resetQuery]);

  useEffect(() => {
    return () => {
      clearSilenceTimer();
      cleanupAudioGraph();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, [cleanupAudioGraph, clearSilenceTimer]);

  const fullDraftText = [committedText, interimText.trim()].filter(Boolean).join(' ').trim();

  return {
    voiceState,
    fullDraftText,
    interimText,
    audioLevel,
    isGreetingDetected,
    isTranscribing,
    errorMessage,
    speechLang,
    setSpeechLang,
    startListening,
    pauseListening,
    resetQuery,
    consumeQueryForSend,
  };
}
