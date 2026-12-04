import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'sidebar' | 'header' }> = ({
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClass =
    variant === 'sidebar'
      ? 'w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-white/85 hover:bg-white/10 transition-colors text-left'
      : 'flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass hover:bg-white/15 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0';

  if (isInstallable) {
    return (
      <button
        onClick={install}
        className={buttonClass}
        title="Add ChefGPT to Home Screen"
        aria-label="Add ChefGPT to Home Screen"
      >
        <Download size={15} className="text-[#5EDFFF] shrink-0" />
        <span>Add to Home</span>
      </button>
    );
  }

  return (
    <>
      <button
        onClick={() => setShowGuide(true)}
        className={buttonClass}
        title="Add ChefGPT to Home Screen"
        aria-label="Add ChefGPT to Home Screen"
      >
        <Smartphone size={15} className="text-[#5EDFFF] shrink-0" />
        <span>Home screen app</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-modal-title"
        >
          <div className="w-full max-w-sm rounded-3xl glass-dark border border-white/20 p-6 text-white shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <img src="/icon.svg" alt="ChefGPT App Icon" className="w-10 h-10 rounded-xl border border-white/20" />
                <div>
                  <h3 id="pwa-modal-title" className="font-serif-display text-lg font-medium">
                    Add ChefGPT to Home Screen
                  </h3>
                  <p className="text-xs text-white/60">Open like a native app</p>
                </div>
              </div>
              <button
                onClick={() => setShowGuide(false)}
                className="p-2 rounded-full hover:bg-white/10 transition text-white/60 hover:text-white"
                aria-label="Close install guide"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-2 text-sm text-white/85 leading-relaxed">
                <p>1. Tap the <strong>Share</strong> button in Safari.</p>
                <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
                <p>3. Tap <strong>Add</strong> to open ChefGPT from your home screen.</p>
              </div>
            ) : (
              <div className="space-y-2 text-sm text-white/85 leading-relaxed">
                <p>1. Open your browser menu (three dots in Chrome or Edge).</p>
                <p>2. Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.</p>
                <p>3. Open ChefGPT directly from your device home screen.</p>
              </div>
            )}

            <button
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full py-2.5 rounded-full bg-gradient-to-r from-[#5EDFFF] to-[#6C63FF] text-white text-sm font-medium transition-opacity hover:opacity-90"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 rounded-xl glass-dark border border-amber-400/30 px-3.5 py-2 text-xs font-medium text-amber-200 shadow-lg">
      Offline mode — viewing saved conversations
    </div>
  );
};
