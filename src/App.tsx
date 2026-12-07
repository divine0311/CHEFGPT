import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Menu,
  X,
  Plus,
  Search,
  Bookmark,
  Settings,
  SquarePen,
  ArrowUp,
  AudioLines,
  RotateCcw,
  Volume2,
  Copy,
  Check,
  Download,
  Trash2,
  Image as ImageIcon,
  FileText,
  ChevronDown,
  Mic,
} from 'lucide-react';
import { AnimatedBoloOrb, BoloOrb } from './components/BoloLogo';
import { PWAInstallButton, OfflineIndicator } from './components/PWAInstallButton';
import { useVoiceInput } from './hooks/useVoiceInput';

interface ChatImage {
  base64: string;
  mimeType: string;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  speechText?: string | null;
  audioBase64?: string | null;
  audioMimeType?: string | null;
  language?: string;
  replayCount?: number;
  image?: ChatImage | null;
  imagePrompt?: string | null;
  imageError?: string | null;
}

function parseImageDataUrl(dataUrl: string): ChatImage {
  const match = /^data:([^;,]+)(?:;[^;,]+)*;base64,([\s\S]*)$/.exec(dataUrl);
  if (match) {
    return { mimeType: match[1], base64: match[2] };
  }
  return { mimeType: 'image/jpeg', base64: dataUrl };
}

interface SavedChat {
  id: string;
  title: string;
  savedAt: string;
  messages: Array<{ id: string; role: 'user' | 'assistant'; text: string }>;
}

const SAVED_CHATS_KEY = 'bolo_ai_saved_chats_v1';
const USER_NAME_KEY = 'bolo_ai_user_name_v1';

const GALAXY_STARS = Array.from({ length: 50 }).map((_, i) => ({
  id: i,
  x: (i * 37 + 13) % 100,
  y: (i * 53 + 7) % 100,
  size: (i % 3) * 0.7 + 1,
  delay: (i % 7) * 0.45,
}));

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [inputMode, setInputMode] = useState<'chat' | 'voice'>('voice');
  const [messages, setMessages] = useState<Message[]>([]);
  const [typedInput, setTypedInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [attachedFile, setAttachedFile] = useState<{
    name: string;
    mimeType: string;
    base64?: string;
    textContent?: string;
  } | null>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [isThinking, setIsThinking] = useState(false);

  const [userName, setUserName] = useState<string>(() => {
    try {
      return localStorage.getItem(USER_NAME_KEY) || 'Sakshi';
    } catch {
      return 'Sakshi';
    }
  });
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSettings, setShowSettings] = useState(false);

  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [savePromptStatus, setSavePromptStatus] = useState<'hidden' | 'pending' | 'saved' | 'dismissed'>('hidden');
  const [savedChats, setSavedChats] = useState<SavedChat[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_CHATS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [activeSavedChatId, setActiveSavedChatId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const thinkingRef = useRef(false);

  const {
    voiceState,
    fullDraftText,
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
  } = useVoiceInput();

  const isMicActive = voiceState === 'listening';
  const isPaused = voiceState === 'paused';

  const stopAllAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPlayingMessageId(null);
  }, []);

  const unlockAudioElement = useCallback(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
    }
  }, []);

  const speakMessageAudio = useCallback(
    (msg: Message) => {
      stopAllAudio();
      setPlayingMessageId(msg.id);

      const finishPlayback = () => {
        setPlayingMessageId((curr) => (curr === msg.id ? null : curr));
      };

      if (msg.audioBase64) {
        try {
          if (!audioRef.current) {
            audioRef.current = new Audio();
          }
          const audio = audioRef.current;
          audio.src = `data:${msg.audioMimeType || 'audio/wav'};base64,${msg.audioBase64}`;
          audio.onended = finishPlayback;
          audio.onerror = () => {
            if ('speechSynthesis' in window) {
              const utter = new SpeechSynthesisUtterance(msg.speechText || msg.text);
              utter.lang = msg.language === 'hi' ? 'hi-IN' : 'en-IN';
              utter.onend = finishPlayback;
              utter.onerror = finishPlayback;
              window.speechSynthesis.speak(utter);
            } else {
              finishPlayback();
            }
          };
          void audio.play().catch(() => {
            if ('speechSynthesis' in window) {
              const utter = new SpeechSynthesisUtterance(msg.speechText || msg.text);
              utter.lang = msg.language === 'hi' ? 'hi-IN' : 'en-IN';
              utter.onend = finishPlayback;
              utter.onerror = finishPlayback;
              window.speechSynthesis.speak(utter);
            } else {
              finishPlayback();
            }
          });
          return;
        } catch {
          // fallback below
        }
      }

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(msg.speechText || msg.text);
        utter.lang = msg.language === 'hi' ? 'hi-IN' : 'en-IN';
        utter.onend = finishPlayback;
        utter.onerror = finishPlayback;
        window.speechSynthesis.speak(utter);
      } else {
        finishPlayback();
      }
    },
    [stopAllAudio]
  );

  const handleReplay = (msg: Message) => {
    const used = msg.replayCount ?? 0;
    if (used >= 2) return;

    const nextCount = used + 1;
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, replayCount: nextCount } : m))
    );
    speakMessageAudio(msg);
  };

  const handleCopy = async (msg: Message) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      setTimeout(() => {
        setCopiedId((curr) => (curr === msg.id ? null : curr));
      }, 1800);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking, savePromptStatus, fullDraftText, isMicActive]);

  useEffect(() => {
    return () => {
      stopAllAudio();
    };
  }, [stopAllAudio]);

  const handleSend = async (
    textToSend: string,
    imageToSend?: string | null,
    fileToSend?: typeof attachedFile
  ) => {
    if (thinkingRef.current) return;

    const trimmed = textToSend.trim();
    const activeFile = fileToSend ?? attachedFile;
    if (!trimmed && !imageToSend && !activeFile) return;

    thinkingRef.current = true;
    unlockAudioElement();
    stopAllAudio();

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      text:
        trimmed ||
        (activeFile ? `Please analyze this file: ${activeFile.name}` : 'Please describe this image.'),
      image: imageToSend ? parseImageDataUrl(imageToSend) : null,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setTypedInput('');
    setAttachedImage(null);
    setAttachedFile(null);
    setIsThinking(true);
    setSavePromptStatus('hidden');

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          imageBase64: imageToSend || undefined,
          attachedFile: activeFile || undefined,
        }),
      });

      const rawBody = await res.text();
      let data: any = null;
      try {
        data = rawBody ? JSON.parse(rawBody) : null;
      } catch {
        data = null;
      }

      if (!res.ok) {
        throw new Error(
          typeof data?.error === 'string' && data.error.trim()
            ? data.error
            : `Request failed (${res.status}). Please try again.`
        );
      }

      if (!data || typeof data.text !== 'string' || !data.text.trim()) {
        throw new Error('The assistant returned an empty response. Please try again.');
      }

      const assistantMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        text: data.text,
        speechText: data.speechText || data.text,
        audioBase64: data.audioBase64 ?? null,
        audioMimeType: data.audioMimeType || 'audio/mpeg',
        language: data.language || 'en',
        replayCount: 0,
        image:
          data.imageBase64
            ? {
                base64: data.imageBase64,
                mimeType: data.imageMimeType || 'image/png',
              }
            : null,
        imagePrompt: data.imagePrompt || null,
        imageError: data.imageError || null,
      };

      setMessages((prev) => [...prev, assistantMsg]);
      setSavePromptStatus(activeSavedChatId ? 'saved' : 'pending');
      speakMessageAudio(assistantMsg);
    } catch (error) {
      const errorText =
        error instanceof Error && error.message && error.message !== 'Failed to fetch'
          ? error.message
          : 'Connection issue. Please try asking again.';
      const errorMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        text: errorText,
        speechText: errorText,
        audioBase64: null,
        language: 'en',
        replayCount: 0,
      };
      setMessages((prev) => [...prev, errorMsg]);
      setSavePromptStatus(activeSavedChatId ? 'saved' : 'pending');
      speakMessageAudio(errorMsg);
    } finally {
      thinkingRef.current = false;
      setIsThinking(false);
    }
  };

  const handleSendVoice = () => {
    const voiceText = consumeQueryForSend();
    const combined = [voiceText, typedInput.trim()].filter(Boolean).join(' ').trim();
    if (combined || attachedImage || attachedFile) {
      void handleSend(combined, attachedImage, attachedFile);
    }
  };

  const handleSpeakButtonClick = () => {
    unlockAudioElement();
    if (isMicActive) {
      pauseListening();
      return;
    }
    if (isPaused || fullDraftText.length > 0) {
      void startListening(true);
    } else {
      void startListening(false);
    }
  };

  const handleSaveChatDecision = (shouldSave: boolean) => {
    if (shouldSave) {
      const firstUser = messages.find((m) => m.role === 'user')?.text || 'Voice conversation';
      const title = firstUser.length > 44 ? `${firstUser.slice(0, 44)}...` : firstUser;
      const newChat: SavedChat = {
        id: Date.now().toString(),
        title,
        savedAt: new Date().toISOString(),
        messages: messages.map((m) => ({ id: m.id, role: m.role, text: m.text })),
      };
      const updated = [newChat, ...savedChats];
      setSavedChats(updated);
      setActiveSavedChatId(newChat.id);
      try {
        localStorage.setItem(SAVED_CHATS_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      setSavePromptStatus('saved');
    } else {
      setSavePromptStatus('dismissed');
    }
  };

  const handleDeleteSavedChat = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = savedChats.filter((c) => c.id !== id);
    setSavedChats(updated);
    if (activeSavedChatId === id) {
      setActiveSavedChatId(null);
    }
    try {
      localStorage.setItem(SAVED_CHATS_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!activeSavedChatId) return;

    setSavedChats((prev) => {
      let changed = false;
      const updated = prev.map((chat) => {
        if (chat.id !== activeSavedChatId) return chat;

        const nextMessages = messages.map((m) => ({ id: m.id, role: m.role, text: m.text }));
        const same =
          chat.messages.length === nextMessages.length &&
          chat.messages.every(
            (m, i) =>
              m.id === nextMessages[i].id &&
              m.role === nextMessages[i].role &&
              m.text === nextMessages[i].text
          );
        if (same) return chat;

        changed = true;
        return { ...chat, messages: nextMessages, savedAt: new Date().toISOString() };
      });

      if (!changed) return prev;
      try {
        localStorage.setItem(SAVED_CHATS_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  }, [messages, activeSavedChatId]);

  const handleNewChat = () => {
    stopAllAudio();
    resetQuery();
    setMessages([]);
    setTypedInput('');
    setAttachedImage(null);
    setAttachedFile(null);
    setActiveSavedChatId(null);
    setSavePromptStatus('hidden');
    setSidebarOpen(false);
  };

  const handleOpenSavedChat = (chat: SavedChat) => {
    stopAllAudio();
    resetQuery();
    setMessages(
      chat.messages.map((m) => ({
        ...m,
        replayCount: 0,
      }))
    );
    setActiveSavedChatId(chat.id);
    setSavePromptStatus('saved');
    setSidebarOpen(false);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setShowAttachMenu(false);

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setAttachedImage(String(event.target?.result || ''));
        setAttachedFile(null);
      };
      reader.readAsDataURL(file);
    } else if (
      file.type.startsWith('text/') ||
      /\.(txt|csv|md|json|js|ts|py|html|css)$/i.test(file.name)
    ) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setAttachedFile({
          name: file.name,
          mimeType: file.type || 'text/plain',
          textContent: String(event.target?.result || ''),
        });
        setAttachedImage(null);
      };
      reader.readAsText(file);
    } else {
      const reader = new FileReader();
      reader.onload = (event) => {
        setAttachedFile({
          name: file.name,
          mimeType: file.type || 'application/pdf',
          base64: String(event.target?.result || ''),
        });
        setAttachedImage(null);
      };
      reader.readAsDataURL(file);
    }

    e.target.value = '';
  };

  const handleSaveName = (nextName: string) => {
    const cleaned = nextName.trim() || 'Sakshi';
    setUserName(cleaned);
    try {
      localStorage.setItem(USER_NAME_KEY, cleaned);
    } catch {
      // ignore
    }
  };

  const filteredRecent = savedChats.filter((chat) =>
    chat.title.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  const hasSendableQuery =
    inputMode === 'voice'
      ? Boolean(fullDraftText.trim() || typedInput.trim() || attachedImage || attachedFile)
      : Boolean(typedInput.trim() || attachedImage || attachedFile);

  const speakButtonLabel = isMicActive
    ? 'Listening — tap to pause'
    : isPaused || Boolean(fullDraftText.trim())
    ? 'Aur bolo — tap mic to continue'
    : 'Tap mic to speak';

  const showChatArea =
    messages.length > 0 || Boolean(fullDraftText.trim()) || isMicActive || isTranscribing;

  const languageLabelMap: Record<'en-IN' | 'hi-IN' | 'en-US', string> = {
    'en-IN': 'Hindi / English',
    'hi-IN': 'Hindi',
    'en-US': 'English',
  };

  const renderInputCard = () => (
    <div className="w-full rounded-[24px] glass-dark input-card-shadow p-3.5 sm:p-4 transition-all duration-200">
      {(attachedImage || attachedFile) && (
        <div className="mb-2.5 flex items-center gap-2 flex-wrap">
          {attachedImage && (
            <div className="relative inline-block">
              <img
                src={attachedImage}
                alt="Attached preview"
                className="w-14 h-14 object-cover rounded-xl border border-white/20"
              />
              <button
                onClick={() => setAttachedImage(null)}
                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#0B1026] border border-white/30 text-white flex items-center justify-center shadow"
                aria-label="Remove attached image"
                title="Remove image"
              >
                <X size={12} />
              </button>
            </div>
          )}
          {attachedFile && (
            <div className="inline-flex items-center gap-2 rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-xs text-white">
              <FileText size={14} className="text-[#5EDFFF] shrink-0" />
              <span className="max-w-[180px] truncate">{attachedFile.name}</span>
              <button
                type="button"
                onClick={() => setAttachedFile(null)}
                className="text-white/60 hover:text-white"
                aria-label="Remove attached file"
                title="Remove file"
              >
                <X size={13} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Top row: placeholder "Bolo ya likho..." */}
      <div className="flex items-start gap-2 px-1">
        <textarea
          rows={1}
          value={typedInput}
          onChange={(e) => {
            setTypedInput(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (inputMode === 'voice') {
                handleSendVoice();
              } else {
                void handleSend(typedInput, attachedImage);
              }
            }
          }}
          placeholder={
            isTranscribing
              ? 'Processing your voice...'
              : isMicActive
              ? isGreetingDetected
                ? 'Namaste! Sun rahi hoon...'
                : 'Sun rahi hoon... uper chat mein live dikh raha hai'
              : 'Recipe, kitchen ya kuch bhi poochho...'
          }
          aria-label="Ask ChefGPT"
          className="w-full resize-none bg-transparent text-base text-white placeholder:text-white/45 outline-none leading-relaxed max-h-32 sm:max-h-36"
        />

        {inputMode === 'voice' && (
          <button
            type="button"
            onClick={() => {
              if (isMicActive) pauseListening();
              setInputMode('chat');
            }}
            className="shrink-0 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium text-white/80 hover:text-white transition-colors"
            title="Switch to Chat typing"
            aria-label="Switch to Chat mode"
          >
            Chat
          </button>
        )}
      </div>

      {errorMessage && (
        <p className="px-1 mt-1.5 text-xs text-rose-300">{errorMessage}</p>
      )}

      {/* Bottom row */}
      {inputMode === 'chat' ? (
        <div className="mt-3 pt-1 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 relative">
            <button
              type="button"
              onClick={() => setShowAttachMenu((v) => !v)}
              className="w-9 h-9 rounded-full border border-white/15 bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/75 hover:text-white transition-colors"
              title="Attach image or options"
              aria-label="Attach or options"
            >
              <Plus size={18} />
            </button>

            {showAttachMenu && (
              <div className="absolute bottom-11 left-0 z-30 w-44 rounded-2xl glass-dark border border-white/20 shadow-2xl p-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-white hover:bg-white/15 transition-colors text-left"
                >
                  <ImageIcon size={16} className="text-[#5EDFFF]" />
                  <span>Upload image</span>
                </button>
              </div>
            )}

            <div
              className="inline-flex items-center p-1 rounded-full bg-white/10 border border-white/10"
              role="tablist"
              aria-label="Input mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={true}
                onClick={() => setInputMode('chat')}
                className="px-3.5 py-1 rounded-full text-xs font-medium bg-gradient-to-r from-[#5EDFFF] to-[#6C63FF] text-white shadow-sm transition-all"
              >
                Chat
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={false}
                onClick={() => setInputMode('voice')}
                className="px-3.5 py-1 rounded-full text-xs font-medium text-white/70 hover:text-white transition-all"
              >
                Voice
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <select
                value={speechLang}
                onChange={(e) => setSpeechLang(e.target.value as 'en-IN' | 'hi-IN' | 'en-US')}
                aria-label="Language preference"
                title="Select language"
                className="appearance-none bg-white/10 hover:bg-white/15 border border-white/15 rounded-full pl-3 pr-7 py-1.5 text-xs font-medium text-white/85 outline-none cursor-pointer transition-colors"
              >
                <option value="en-IN" className="bg-[#0B1026] text-white">Hindi / English</option>
                <option value="hi-IN" className="bg-[#0B1026] text-white">Hindi</option>
                <option value="en-US" className="bg-[#0B1026] text-white">English</option>
              </select>
              <ChevronDown
                size={13}
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-white/70"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setInputMode('voice');
                unlockAudioElement();
                void startListening(false);
              }}
              className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center text-white/75 hover:text-[#5EDFFF] transition-colors"
              title="Switch to Voice and speak"
              aria-label="Start voice input"
            >
              <AudioLines size={18} />
            </button>

            {hasSendableQuery && (
              <button
                type="button"
                onClick={() => void handleSend(typedInput, attachedImage)}
                className="w-9 h-9 rounded-full bg-gradient-to-tr from-[#5EDFFF] to-[#6C63FF] hover:opacity-90 text-white flex items-center justify-center transition-opacity shadow-md"
                title="Send message"
                aria-label="Send message"
              >
                <ArrowUp size={17} />
              </button>
            )}
          </div>
        </div>
      ) : (
        /* Voice controls: "+" on far left; Mic + Send Arrow grouped on right (no Pause button) */
        <div className="mt-4 pt-1 flex items-center justify-between gap-2">
          {/* LEFT: "+" button for uploading files/images */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-11 h-11 rounded-full border border-white/35 bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition-colors shrink-0 cursor-pointer shadow-sm"
            title="Upload file or image"
            aria-label="Upload file or image"
          >
            <Plus size={21} strokeWidth={2.5} />
          </button>

          {/* RIGHT GROUP: Mic + Send Arrow side-by-side */}
          <div className="flex items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={handleSpeakButtonClick}
              title={speakButtonLabel}
              aria-label={speakButtonLabel}
              className={`w-11 h-11 rounded-full flex items-center justify-center text-white transition-all duration-200 shrink-0 select-none cursor-pointer ${
                isMicActive
                  ? 'speak-pill-listening listening-gentle-pulse scale-105'
                  : 'speak-pill-3d hover:scale-105'
              }`}
            >
              <Mic size={20} strokeWidth={2.4} />
            </button>

            <button
              type="button"
              onClick={handleSendVoice}
              disabled={!hasSendableQuery || isTranscribing}
              title={
                hasSendableQuery
                  ? 'Send voice query'
                  : 'Speak or type first to send'
              }
              aria-label="Send query"
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-all duration-200 shrink-0 ${
                hasSendableQuery && !isTranscribing
                  ? 'bg-gradient-to-tr from-[#5EDFFF] to-[#6C63FF] text-white border border-white/50 shadow-[0_0_18px_rgba(94,223,255,0.55)] cursor-pointer hover:scale-105'
                  : 'bg-white/15 text-white/85 border border-white/35 cursor-not-allowed'
              }`}
            >
              <ArrowUp size={21} strokeWidth={2.75} />
            </button>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.pdf,.txt,.csv,.md,.json,.doc,.docx"
        className="hidden"
        onChange={handleFileUpload}
      />
    </div>
  );

  return (
    <div className="relative flex h-dvh w-full bg-[#0B1026] text-white overflow-hidden">
      {/* Galaxy Blue & Black Background */}
      <div className="galaxy-bg">
        {GALAXY_STARS.map((star) => (
          <div
            key={star.id}
            className="star"
            style={{
              left: `${star.x}%`,
              top: `${star.y}%`,
              width: `${star.size}px`,
              height: `${star.size}px`,
              animationDelay: `${star.delay}s`,
            }}
          />
        ))}
      </div>

      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/55 backdrop-blur-xs md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar (260px on desktop, slide-in drawer on mobile) */}
      <aside
        className={`fixed md:static inset-y-0 left-0 z-40 w-[260px] shrink-0 bg-[#080C1F]/90 backdrop-blur-xl border-r border-white/10 flex flex-col justify-between transition-transform duration-200 ease-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
        aria-label="Sidebar navigation"
      >
        <div className="flex flex-col h-full overflow-hidden">
          {/* Sidebar top: Logo "ChefGPT" with small orb icon */}
          <div className="px-4 py-4 flex items-center justify-between">
            <button
              type="button"
              onClick={handleNewChat}
              className="flex items-center gap-2.5 text-left"
            >
              <BoloOrb size={20} animate={isMicActive || Boolean(playingMessageId)} />
              <span className="font-serif-display text-lg font-semibold tracking-wide bg-clip-text text-transparent bg-gradient-to-r from-[#5EDFFF] to-[#8B5CF6]">
                ChefGPT
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10 md:hidden"
              aria-label="Close menu"
              title="Close menu"
            >
              <X size={18} />
            </button>
          </div>

          {/* Menu Items */}
          <nav className="px-2.5 space-y-0.5">
            <button
              type="button"
              onClick={handleNewChat}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium text-white/90 hover:bg-white/10 transition-colors text-left"
            >
              <SquarePen size={16} className="text-[#5EDFFF] shrink-0" />
              <span>New chat</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSearchBar((v) => !v)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors text-left ${
                showSearchBar
                  ? 'bg-white/15 text-white'
                  : 'text-white/90 hover:bg-white/10'
              }`}
            >
              <Search size={16} className="text-[#5EDFFF] shrink-0" />
              <span>Search</span>
            </button>

            {showSearchBar && (
              <div className="px-2 py-1.5">
                <input
                  id="saved-chats-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search saved chats..."
                  aria-label="Search saved chats"
                  className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-base sm:text-xs text-white placeholder:text-white/45 outline-none focus:border-[#5EDFFF]"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setShowSearchBar(true);
                setSearchQuery('');
                window.setTimeout(() => {
                  document.getElementById('saved-chats-search')?.focus();
                }, 60);
              }}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium text-white/90 hover:bg-white/10 transition-colors text-left"
            >
              <span className="flex items-center gap-2.5">
                <Bookmark size={16} className="text-[#5EDFFF] shrink-0" />
                <span>Saved chats</span>
              </span>
              {savedChats.length > 0 && (
                <span className="text-xs text-white/55 tabular-nums">{savedChats.length}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-white/90 hover:bg-white/10 transition-colors text-left"
            >
              <Settings size={16} className="text-[#5EDFFF] shrink-0" />
              <span>Settings</span>
            </button>
          </nav>

          {/* Recent saved chats list */}
          <div className="mt-5 px-3 flex-1 min-h-0 overflow-y-auto scrollbar-thin">
            <div className="px-2 mb-1.5 text-xs font-medium text-white/45">Recent</div>
            {filteredRecent.length === 0 ? (
              <p className="px-2 py-2 text-xs text-white/40">
                {searchQuery.trim() ? 'No matching chats' : 'No saved chats yet'}
              </p>
            ) : (
              <div className="space-y-0.5 pb-4">
                {filteredRecent.map((chat) => (
                  <div
                    key={chat.id}
                    className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2.5 sm:py-2 cursor-pointer transition-colors ${
                      activeSavedChatId === chat.id
                        ? 'bg-white/15 text-white'
                        : 'text-white/60 hover:bg-white/10 hover:text-white'
                    }`}
                    onClick={() => handleOpenSavedChat(chat)}
                  >
                    <span className="text-xs truncate flex-1">{chat.title}</span>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteSavedChat(chat.id, e)}
                      className="opacity-80 md:opacity-0 md:group-hover:opacity-100 p-1.5 sm:p-1 rounded-md text-white/55 hover:text-rose-400 transition-opacity shrink-0"
                      title="Delete saved chat"
                      aria-label="Delete saved chat"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-white/10">
            <PWAInstallButton variant="sidebar" />
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 flex flex-col h-full min-h-0 min-w-0">
        {/* Mobile Top Bar */}
        <header className="md:hidden flex items-center justify-between px-3 pt-[max(0.55rem,env(safe-area-inset-top))] pb-2.5 border-b border-white/10 bg-[#0B1026]/80 backdrop-blur-md shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="w-10 h-10 flex items-center justify-center rounded-xl text-white/90 hover:bg-white/10 transition-colors"
            aria-label="Open menu"
            title="Open menu"
          >
            <Menu size={21} />
          </button>

          <span className="font-serif-display text-base font-semibold bg-clip-text text-transparent bg-gradient-to-r from-[#5EDFFF] to-[#8B5CF6]">
            ChefGPT
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="px-2 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-medium text-white/80"
              title="Change language"
              aria-label="Language settings"
            >
              {speechLang === 'hi-IN' ? 'HI' : speechLang === 'en-US' ? 'EN' : 'HI/EN'}
            </button>
            <button
              type="button"
              onClick={handleNewChat}
              className="w-10 h-10 flex items-center justify-center rounded-xl text-white/90 hover:bg-white/10 transition-colors"
              aria-label="New chat"
              title="New chat"
            >
              <SquarePen size={19} />
            </button>
          </div>
        </header>

        {/* Desktop Top-Right Language & Home App Action */}
        <div className="hidden md:flex items-center justify-end px-6 pt-4 pb-0 gap-3 shrink-0">
          <span className="text-xs text-white/55">{languageLabelMap[speechLang]}</span>
          <PWAInstallButton variant="header" />
        </div>

        {/* TOP-CENTER ANIMATED LOOPING LOGO (sbse upr bich me centre me) */}
        <div className="w-full flex flex-col items-center justify-center pt-1.5 sm:pt-3 pb-0.5 sm:pb-1 shrink-0">
          <AnimatedBoloOrb
            isListening={isMicActive}
            isGreeting={isGreetingDetected}
            isSpeaking={Boolean(playingMessageId)}
            audioLevel={audioLevel}
          />
        </div>

        {/* Main Centered Column (max-w-[720px]) */}
        <main className="flex-1 min-h-0 flex flex-col items-center overflow-hidden px-3 sm:px-6">
          {!showChatArea ? (
            /* HOME / EMPTY STATE */
            <div className="w-full max-w-[720px] flex-1 min-h-0 flex flex-col items-center justify-center px-2">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-3 text-center">
                <BoloOrb size={22} animate={isMicActive || isGreetingDetected} />
                <h1 className="font-serif-display text-2xl sm:text-3xl md:text-[38px] font-medium tracking-tight text-white leading-snug sm:leading-tight">
                  Kya poochna chahengi, {userName}?
                </h1>
              </div>

              <p className="mt-3 px-4 text-center text-xs sm:text-sm text-white/55">
                Recipe, kitchen tips ya koi bhi general sawaal poochhiye. Photo bhejiye ya nayi
                image banwaiye.
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setInputMode('chat');
                    setTypedInput('Ek beautiful sunset beach ki image banao');
                  }}
                  className="inline-flex items-center gap-2 rounded-full glass border border-white/15 px-3.5 py-2 text-xs font-medium text-white/85 hover:bg-white/15 hover:text-white transition-colors"
                >
                  <ImageIcon size={14} className="text-[#5EDFFF]" />
                  <span>Image generate karo</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInputMode('chat');
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-2 rounded-full glass border border-white/15 px-3.5 py-2 text-xs font-medium text-white/85 hover:bg-white/15 hover:text-white transition-colors"
                >
                  <Plus size={14} className="text-[#5EDFFF]" />
                  <span>Photo bhejo aur poochho</span>
                </button>
              </div>
            </div>
          ) : (
            /* ACTIVE CHAT AREA */
            <div className="w-full max-w-[720px] flex-1 min-h-0 overflow-y-auto scrollbar-thin pt-2 sm:pt-3 pb-4 sm:pb-6 space-y-5 sm:space-y-6">
              {messages.map((msg) => {
                const usedReplays = msg.replayCount ?? 0;
                const isPlayingThis = playingMessageId === msg.id;
                const canShowReplay =
                  msg.role === 'assistant' &&
                  (usedReplays < 2 || (usedReplays === 2 && isPlayingThis));

                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[86%] sm:max-w-[82%] rounded-2xl rounded-br-sm bg-gradient-to-r from-[#6C63FF] to-[#8B5CF6] px-3.5 sm:px-4 py-2.5 sm:py-3 text-[15px] text-white leading-relaxed shadow-md break-words space-y-2">
                        {msg.image && (
                          <img
                            src={`data:${msg.image.mimeType};base64,${msg.image.base64}`}
                            alt="Attached by user"
                            className="max-h-64 w-auto max-w-full rounded-xl border border-white/25 object-contain bg-black/20"
                          />
                        )}
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex items-start gap-2.5 sm:gap-3">
                    <div className="pt-1 shrink-0">
                      <BoloOrb size={20} animate={isPlayingThis} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[15px] sm:text-base text-white/95 leading-relaxed whitespace-pre-wrap break-words">
                        {msg.text}
                      </p>

                      {msg.image && (
                        <div className="mt-3">
                          <img
                            src={`data:${msg.image.mimeType};base64,${msg.image.base64}`}
                            alt={msg.imagePrompt || 'Generated image'}
                            className="max-h-[420px] w-auto max-w-full rounded-2xl border border-white/15 object-contain bg-black/20 shadow-lg"
                          />
                          <div className="mt-2 flex items-center gap-4">
                            <a
                              href={`data:${msg.image.mimeType};base64,${msg.image.base64}`}
                              download={`bolo-ai-image-${msg.id}.${(msg.image.mimeType
                                .split('/')[1] || 'png')
                                .replace('svg+xml', 'svg')
                                .replace('jpeg', 'jpg')}`}
                              className="inline-flex items-center gap-1.5 py-1 text-xs font-medium text-[#5EDFFF] hover:underline"
                              title="Download generated image"
                            >
                              <Download size={13} />
                              <span>Download image</span>
                            </a>
                          </div>
                        </div>
                      )}

                      {msg.imageError && (
                        <p className="mt-2 text-xs text-rose-300">{msg.imageError}</p>
                      )}

                      {/* Actions row under each agent reply */}
                      <div className="mt-2.5 flex items-center gap-4">
                        {canShowReplay && (
                          <button
                            type="button"
                            onClick={() => handleReplay(msg)}
                            disabled={usedReplays >= 2 || isPlayingThis}
                            title="Replay spoken answer"
                            aria-label={`Replay answer (${2 - usedReplays} remaining)`}
                            className="inline-flex items-center gap-1.5 py-1 text-xs font-medium text-white/75 hover:text-[#5EDFFF] disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            {isPlayingThis ? (
                              <>
                                <Volume2 size={14} className="text-[#5EDFFF]" />
                                <span className="text-[#5EDFFF]">Speaking...</span>
                              </>
                            ) : (
                              <>
                                <RotateCcw size={13} className="text-[#5EDFFF]" />
                                <span>Replay ({2 - usedReplays})</span>
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleCopy(msg)}
                          title="Copy reply"
                          aria-label="Copy reply"
                          className="inline-flex items-center gap-1 py-1 text-xs text-white/65 hover:text-white transition-colors cursor-pointer"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check size={13} className="text-[#5EDFFF]" />
                              <span className="text-[#5EDFFF]">Copied</span>
                            </>
                          ) : (
                            <Copy size={13} />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Thinking indicator */}
              {isThinking && (
                <div className="flex items-start gap-2.5 sm:gap-3">
                  <div className="pt-1">
                    <BoloOrb size={20} animate={true} />
                  </div>
                  <div className="flex items-center gap-1.5 py-2.5" aria-label="ChefGPT is thinking">
                    <span className="w-2 h-2 rounded-full bg-[#5EDFFF]/75 animate-bounce [animation-delay:-0.2s]" />
                    <span className="w-2 h-2 rounded-full bg-[#5EDFFF]/75 animate-bounce [animation-delay:-0.1s]" />
                    <span className="w-2 h-2 rounded-full bg-[#5EDFFF]/75 animate-bounce" />
                  </div>
                </div>
              )}

              {/* Chat Save Prompt */}
              {!isThinking &&
                messages.length > 0 &&
                messages[messages.length - 1].role === 'assistant' &&
                savePromptStatus !== 'hidden' &&
                savePromptStatus !== 'dismissed' && (
                  <div className="ml-0 sm:ml-8 pt-1">
                    {savePromptStatus === 'pending' ? (
                      <div className="inline-flex flex-wrap items-center gap-3 rounded-2xl glass-dark border border-white/15 px-3.5 sm:px-4 py-2.5 text-sm text-white/90">
                        <span>Do you want to save this chat?</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveChatDecision(true)}
                            className="px-4 py-1.5 rounded-full bg-gradient-to-r from-[#5EDFFF] to-[#6C63FF] text-white text-xs font-medium transition-opacity hover:opacity-90"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveChatDecision(false)}
                            className="px-4 py-1.5 rounded-full glass hover:bg-white/20 text-white/80 text-xs font-medium transition-colors"
                          >
                            No
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-[#5EDFFF]">
                        Chat saved to Recent.
                      </p>
                    )}
                  </div>
                )}

              {/* Real-time live spoken voice bubble in the upper chat area */}
              {(isMicActive || isTranscribing || Boolean(fullDraftText.trim())) && (
                <div className="flex justify-end">
                  <div className="max-w-[86%] sm:max-w-[82%] rounded-2xl rounded-br-sm bg-gradient-to-r from-[#6C63FF]/85 to-[#8B5CF6]/85 border border-[#5EDFFF]/50 px-3.5 sm:px-4 py-2.5 sm:py-3 text-[15px] text-white leading-relaxed shadow-[0_0_20px_rgba(94,223,255,0.18)] break-words">
                    <div className="flex items-center justify-between gap-3 mb-1">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5EDFFF]">
                        {isMicActive ? (
                          <>
                            <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
                            <span>
                              {isGreetingDetected ? 'Namaste! Listening live...' : 'Listening live...'}
                            </span>
                          </>
                        ) : isTranscribing ? (
                          <span>Processing voice...</span>
                        ) : (
                          <span>Tap ↑ to send or mic to add more</span>
                        )}
                      </span>
                      {!isMicActive && !isTranscribing && fullDraftText.trim() && (
                        <button
                          type="button"
                          onClick={resetQuery}
                          className="text-white/65 hover:text-white transition-colors p-0.5"
                          title="Clear spoken text"
                          aria-label="Clear spoken text"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap break-words">
                      {fullDraftText || (isMicActive ? 'Boliye, main sun rahi hoon...' : 'Transcribing...')}
                    </p>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}

          {/* Lower / Bottom Anchored Chatbox Input Card */}
          <div className="w-full max-w-[720px] pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-5 shrink-0">
            {renderInputCard()}
          </div>
        </main>
      </div>

      {/* Settings Modal */}
      {showSettings && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl glass-dark border border-white/20 p-5 sm:p-6 text-white shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2.5">
                <BoloOrb size={20} />
                <h2 id="settings-modal-title" className="font-serif-display text-xl font-medium">
                  Settings
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="p-2 rounded-full hover:bg-white/10 text-white/60 hover:text-white transition-colors"
                aria-label="Close settings"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="bolo-user-name" className="block text-xs font-medium text-white/65 mb-1.5">
                  Your name
                </label>
                <input
                  id="bolo-user-name"
                  type="text"
                  value={userName}
                  onChange={(e) => handleSaveName(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-base sm:text-sm text-white outline-none focus:border-[#5EDFFF]"
                />
              </div>

              <div>
                <label htmlFor="bolo-speech-lang" className="block text-xs font-medium text-white/65 mb-1.5">
                  Voice recognition language
                </label>
                <select
                  id="bolo-speech-lang"
                  value={speechLang}
                  onChange={(e) => setSpeechLang(e.target.value as 'en-IN' | 'hi-IN' | 'en-US')}
                  className="w-full rounded-xl border border-white/15 bg-[#0F1633] px-3.5 py-2.5 text-base sm:text-sm text-white outline-none focus:border-[#5EDFFF]"
                >
                  <option value="en-IN">Hindi / English (Hinglish)</option>
                  <option value="hi-IN">Hindi</option>
                  <option value="en-US">English</option>
                </select>
              </div>

              <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 text-xs text-white/70 space-y-1 leading-relaxed">
                <p>
                  <strong className="text-white">Live Voice Chat:</strong> Speak into the mic to see your words appear live in the chat above. Tap the mic to pause/resume or tap the up-arrow to send.
                </p>
                <p>
                  <strong className="text-white">Replay:</strong> Every answer plays aloud automatically and can be replayed up to 2 times.
                </p>
                <p>
                  <strong className="text-white">Any question:</strong> ChefGPT is a cooking expert,
                  but you can ask it anything — general knowledge, studies, health, tech, travel and
                  more.
                </p>
                <p>
                  <strong className="text-white">Images & files:</strong> Attach a photo, PDF, DOCX or
                  text file to ask about it, or ask ChefGPT to create or edit an image — it appears
                  right in the chat with a download button.
                </p>
                <p className="pt-1">
                  <a
                    href="/bolo-ai.html"
                    download="bolo-ai.html"
                    className="text-[#5EDFFF] hover:underline font-medium"
                  >
                    Download standalone single-file HTML
                  </a>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="mt-5 w-full py-3 rounded-full bg-gradient-to-r from-[#5EDFFF] to-[#6C63FF] text-white text-sm font-medium transition-opacity hover:opacity-90"
            >
              Done
            </button>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
