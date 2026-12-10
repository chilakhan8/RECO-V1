import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  ImagePlus,
  Loader2,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  fetchAdminCustomChangesApi,
  processAdminCustomChangesApi,
  resetAdminCustomChangesApi,
  saveAdminCustomChangesApi,
} from '../lib/api';
import type {
  CustomUiChatMessage,
  CustomUiConfig,
  MaintenanceState,
} from '../types';

interface CustomChangesStudioProps {
  open: boolean;
  maintenance: MaintenanceState;
  onClose: () => void;
  onDeployed: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const EXAMPLE_PROMPTS = [
  'Add a 🔥 Party Hits button in the header that searches Bollywood Party songs and add a gold welcome banner',
  'Add a live emoji reaction bar with ❤️ 🔥 🎵 ✨ 🙌 on the home screen',
  'Set accent color to #8B5CF6 and add a ✨ Festival Mode floating button',
];

async function compressStudioImage(file: File): Promise<string> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Please upload a JPG, PNG, or WebP image.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Image must be under 12 MB.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });

    const maxSide = 480;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(32, Math.round((img.naturalWidth || 256) * scale));
    const h = Math.max(32, Math.round((img.naturalHeight || 256) * scale));

    const render = (targetW: number, targetH: number, quality: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Image processing unavailable in this browser.');
      ctx.drawImage(img, 0, 0, targetW, targetH);
      return canvas.toDataURL('image/jpeg', quality);
    };

    let out = render(w, h, 0.84);
    if (out.length > 230_000) {
      out = render(Math.round(w * 0.75), Math.round(h * 0.75), 0.72);
    }
    if (out.length > 230_000) {
      out = render(Math.round(w * 0.55), Math.round(h * 0.55), 0.65);
    }
    return out;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function CustomChangesStudio({
  open,
  maintenance,
  onClose,
  onDeployed,
  onNotify,
}: CustomChangesStudioProps) {
  const [loading, setLoading] = useState(false);
  const [liveConfig, setLiveConfig] = useState<CustomUiConfig | null>(null);
  const [draftConfig, setDraftConfig] = useState<CustomUiConfig | null>(null);
  const [history, setHistory] = useState<CustomUiChatMessage[]>([]);

  const [instruction, setInstruction] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | undefined>(undefined);
  const [imageBusy, setImageBusy] = useState(false);

  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [disableMaintOnSave, setDisableMaintOnSave] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    setSavedBanner(null);
    fetchAdminCustomChangesApi()
      .then((res) => {
        if (!active) return;
        setLiveConfig(res.live);
        setDraftConfig(res.draft);
        setHistory(res.history || []);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Could not load Custom Changes studio.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [history.length, sending]);

  if (!open) return null;

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageBusy(true);
    setErrorMsg(null);
    try {
      const dataUrl = await compressStudioImage(file);
      setAttachedImage(dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not process uploaded image.');
    } finally {
      setImageBusy(false);
    }
  };

  const handleSendChanges = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = instruction.trim();
    if ((!trimmed && !attachedImage) || sending) return;
    setSending(true);
    setErrorMsg(null);
    setSavedBanner(null);
    try {
      const res = await processAdminCustomChangesApi({
        instruction: trimmed,
        imageDataUrl: attachedImage,
      });
      setDraftConfig(res.draft);
      setLiveConfig(res.live);
      setHistory(res.history);
      setInstruction('');
      setAttachedImage(undefined);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not process UI changes.');
    } finally {
      setSending(false);
    }
  };

  const handleSaveChanges = async () => {
    if (!draftConfig || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await saveAdminCustomChangesApi({
        draft: draftConfig,
        disableMaintenance: disableMaintOnSave,
      });
      setLiveConfig(res.live);
      setDraftConfig(res.draft);
      await onDeployed();
      setSavedBanner(
        disableMaintOnSave
          ? `Deployed live (v${res.live.version}) across all user apps and turned off Maintenance Mode.`
          : `Deployed live (v${res.live.version}) across all user apps.`
      );
      onNotify(`Custom Changes saved & deployed live (v${res.live.version}) — all user data preserved`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not deploy changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    if (resetting) return;
    setResetting(true);
    setErrorMsg(null);
    try {
      const res = await resetAdminCustomChangesApi();
      setLiveConfig(res.live);
      setDraftConfig(res.draft);
      await onDeployed();
      setSavedBanner('Restored default RECO Pro interface across all connected apps.');
      onNotify('Custom UI restored to default');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not reset custom UI.');
    } finally {
      setResetting(false);
    }
  };

  const handleRemoveDraftButton = (id: string) => {
    if (!draftConfig) return;
    setDraftConfig({
      ...draftConfig,
      buttons: draftConfig.buttons.filter((b) => b.id !== id),
    });
  };

  const hasStagedElements = Boolean(
    draftConfig &&
      (draftConfig.accentColor ||
        draftConfig.brandLabel ||
        draftConfig.brandEmoji ||
        draftConfig.banner.enabled ||
        draftConfig.buttons.length > 0 ||
        draftConfig.reactionEmojis.length > 0 ||
        draftConfig.sticker?.enabled ||
        (draftConfig.navLabels && Object.keys(draftConfig.navLabels).length > 0))
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Custom Changes AI Studio"
      className="fixed inset-0 z-[88] bg-black/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
    >
      <div className="w-full max-w-6xl h-[92dvh] rounded-2xl bg-[#F6F6F8] dark:bg-[#0B0B0F] border border-black/[0.1] dark:border-white/[0.12] shadow-2xl flex flex-col overflow-hidden">
        {/* Top Studio Header */}
        <header className="px-4 sm:px-6 py-3.5 bg-white dark:bg-[#14141A] border-b border-black/[0.08] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FF3B5C] to-[#7C3AED] text-white flex items-center justify-center shadow-lg shrink-0">
              <Wand2 className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#111114] dark:text-white truncate">
                  Custom Changes · AI Studio
                </h2>
                <span
                  className={`text-[11px] font-semibold ${
                    maintenance.enabled
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {maintenance.enabled ? '· Maintenance Mode Active' : '· Live'}
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Describe UI changes or upload images, click Send Changes, then Save Changes to deploy live to every user.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={resetting || saving}
              onClick={() => void handleResetToDefault()}
              className="min-h-[40px] px-3 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-xs font-semibold text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
            >
              {resetting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>Reset Default</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Custom Changes Studio"
              className="w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-[#FF3B5C] hover:text-white text-zinc-600 dark:text-zinc-300 flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Main Studio Split Layout */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left Column: AI Chat Interface */}
          <div className="lg:col-span-7 flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-black/[0.08] dark:border-white/[0.08]">
            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
              {loading ? (
                <div className="h-full flex items-center justify-center text-sm text-zinc-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#FF3B5C]" />
                  <span>Loading Custom Changes AI Studio...</span>
                </div>
              ) : (
                <>
                  {/* Welcome Guide */}
                  <div className="rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.07] dark:border-white/[0.08] p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      <span className="w-8 h-8 rounded-xl bg-[#FF3B5C]/15 text-[#FF3B5C] flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-[#111114] dark:text-white">
                          AI Studio Live UI Designer
                        </p>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                          Type natural language commands or upload an image to add buttons, emojis, announcement banners, stickers, accent colors, or tab labels. All user profiles, friend lists, and active sessions stay intact.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {EXAMPLE_PROMPTS.map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          onClick={() => setInstruction(sample)}
                          className="text-left text-[11px] px-3 py-1.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] hover:bg-[#FF3B5C]/12 hover:text-[#FF3B5C] text-zinc-600 dark:text-zinc-300 transition-colors"
                        >
                          {sample}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Conversation History */}
                  {history.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.role === 'admin' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-4 py-3 text-xs sm:text-sm space-y-2 ${
                          msg.role === 'admin'
                            ? 'bg-[#FF3B5C] text-white'
                            : 'bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.09] text-[#111114] dark:text-zinc-100'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold opacity-80">
                          {msg.role === 'ai' ? (
                            <>
                              <Bot className="w-3.5 h-3.5 text-[#FF3B5C]" />
                              <span>AI Studio</span>
                            </>
                          ) : (
                            <span>Owner Admin</span>
                          )}
                        </div>
                        {msg.imageDataUrl && (
                          <img
                            src={msg.imageDataUrl}
                            alt="Uploaded customization reference"
                            className="max-h-40 rounded-xl object-cover border border-white/20"
                          />
                        )}
                        <p className="leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                        {msg.appliedSummary && (
                          <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>Staged: {msg.appliedSummary}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  ))}

                  {sending && (
                    <div className="flex justify-start">
                      <div className="rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.09] px-4 py-3 text-xs text-zinc-600 dark:text-zinc-300 flex items-center gap-2.5">
                        <Loader2 className="w-4 h-4 animate-spin text-[#FF3B5C]" />
                        <span>Processing your UI changes in the background...</span>
                      </div>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </>
              )}
            </div>

            {/* Error / Success Feedback */}
            {errorMsg && (
              <div
                role="alert"
                className="mx-4 mb-2 px-3.5 py-2.5 rounded-xl bg-[#FF3B5C]/12 border border-[#FF3B5C]/30 text-xs font-medium text-[#FF3B5C] flex items-center justify-between gap-2"
              >
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  aria-label="Dismiss error"
                  className="p-1 hover:opacity-75"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Chat Input & "Send Changes" Bar */}
            <form
              onSubmit={handleSendChanges}
              className="p-3.5 sm:p-4 bg-white dark:bg-[#14141A] border-t border-black/[0.08] dark:border-white/[0.08] space-y-2.5 shrink-0"
            >
              {attachedImage && (
                <div className="flex items-center gap-3 p-2 rounded-xl bg-black/[0.04] dark:bg-white/[0.06]">
                  <img
                    src={attachedImage}
                    alt="Attached UI reference"
                    className="w-12 h-12 rounded-lg object-cover shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-[#111114] dark:text-white">
                      Image attached
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      AI Studio will inspect or embed this image based on your instructions.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachedImage(undefined)}
                    aria-label="Remove attached image"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-[#FF3B5C]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="flex items-end gap-2">
                <button
                  type="button"
                  disabled={imageBusy || sending}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Upload image for UI customization"
                  title="Upload image"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-zinc-700 dark:text-zinc-200 flex items-center justify-center shrink-0 transition-colors"
                >
                  {imageBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ImagePlus className="w-4 h-4" />
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleUploadImage}
                  className="hidden"
                />

                <textarea
                  rows={2}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendChanges();
                    }
                  }}
                  placeholder="Describe UI changes (buttons, emojis, banner, colors, or how to use your image)..."
                  className="flex-1 min-h-[44px] max-h-28 px-3.5 py-2.5 rounded-xl bg-[#F6F6F8] dark:bg-[#0D0D11] border border-black/[0.1] dark:border-white/[0.12] text-sm text-[#111114] dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#FF3B5C] resize-none"
                />

                <button
                  type="submit"
                  disabled={sending || (!instruction.trim() && !attachedImage)}
                  className="min-h-[44px] px-4 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] hover:opacity-90 disabled:opacity-45 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shrink-0 transition-opacity"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>Send Changes</span>
                </button>
              </div>
            </form>
          </div>

          {/* Right Column: Live Staged Preview & "Save Changes" Deployment Panel */}
          <aside className="lg:col-span-5 flex flex-col min-h-0 bg-white/60 dark:bg-[#101016]">
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#111114] dark:text-white">
                    Staged UI Preview
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {liveConfig
                      ? `Currently live: v${liveConfig.version}`
                      : 'Ready to deploy'}
                  </p>
                </div>
                {draftConfig?.accentColor && (
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-600 dark:text-zinc-300">
                    <span
                      className="w-4 h-4 rounded-full border border-black/20 dark:border-white/20"
                      style={{ backgroundColor: draftConfig.accentColor }}
                    />
                    <span>{draftConfig.accentColor}</span>
                  </div>
                )}
              </div>

              {savedBanner && (
                <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{savedBanner}</span>
                </div>
              )}

              {!draftConfig || !hasStagedElements ? (
                <div className="rounded-2xl border border-dashed border-black/15 dark:border-white/15 p-5 text-center space-y-1.5">
                  <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    No custom UI elements staged yet
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Send a text command or upload an image on the left to preview live buttons, banners, stickers, or emojis here.
                  </p>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {/* Brand Customization Preview */}
                  {(draftConfig.brandLabel || draftConfig.brandEmoji) && (
                    <div className="rounded-xl bg-white dark:bg-[#171720] border border-black/[0.08] dark:border-white/[0.08] p-3">
                      <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                        Header Brand Accent
                      </p>
                      <p className="text-sm font-bold text-[#111114] dark:text-white">
                        {draftConfig.brandEmoji ? `${draftConfig.brandEmoji} ` : ''}
                        RECO Pro{draftConfig.brandLabel ? ` · ${draftConfig.brandLabel}` : ''}
                      </p>
                    </div>
                  )}

                  {/* Banner Preview */}
                  {draftConfig.banner.enabled && draftConfig.banner.text && (
                    <div className="rounded-xl bg-white dark:bg-[#171720] border border-black/[0.08] dark:border-white/[0.08] p-3 space-y-1.5">
                      <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        Live Announcement Banner ({draftConfig.banner.tone})
                      </p>
                      <div className="rounded-xl px-3 py-2 bg-[#FF3B5C]/15 text-xs font-semibold text-[#111114] dark:text-white flex items-center gap-2">
                        {draftConfig.banner.imageDataUrl && (
                          <img
                            src={draftConfig.banner.imageDataUrl}
                            alt="Banner preview"
                            className="w-7 h-7 rounded-lg object-cover shrink-0"
                          />
                        )}
                        {draftConfig.banner.emoji && <span>{draftConfig.banner.emoji}</span>}
                        <span className="flex-1">{draftConfig.banner.text}</span>
                      </div>
                    </div>
                  )}

                  {/* Custom Buttons Preview */}
                  {draftConfig.buttons.length > 0 && (
                    <div className="rounded-xl bg-white dark:bg-[#171720] border border-black/[0.08] dark:border-white/[0.08] p-3 space-y-2">
                      <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        Custom Buttons ({draftConfig.buttons.length})
                      </p>
                      <div className="space-y-1.5">
                        {draftConfig.buttons.map((btn) => (
                          <div
                            key={btn.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-black/[0.04] dark:bg-white/[0.05]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {btn.iconImageDataUrl && (
                                <img
                                  src={btn.iconImageDataUrl}
                                  alt=""
                                  className="w-6 h-6 rounded-md object-cover shrink-0"
                                />
                              )}
                              {btn.emoji && <span className="text-sm">{btn.emoji}</span>}
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                                  {btn.label}
                                </p>
                                <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                                  {btn.placement} · {btn.style} · {btn.actionType}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveDraftButton(btn.id)}
                              aria-label={`Remove button ${btn.label}`}
                              className="p-1.5 rounded-lg text-zinc-400 hover:text-[#FF3B5C] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Quick Reaction Emojis Preview */}
                  {draftConfig.reactionEmojis.length > 0 && (
                    <div className="rounded-xl bg-white dark:bg-[#171720] border border-black/[0.08] dark:border-white/[0.08] p-3 space-y-2">
                      <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        Live Emoji Reactions ({draftConfig.reactionEmojis.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {draftConfig.reactionEmojis.map((item, idx) => (
                          <span
                            key={`${item.emoji}-${idx}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] text-xs font-medium text-[#111114] dark:text-white"
                          >
                            <span>{item.emoji}</span>
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {item.label}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Custom Uploaded Sticker Preview */}
                  {draftConfig.sticker?.enabled && draftConfig.sticker.imageDataUrl && (
                    <div className="rounded-xl bg-white dark:bg-[#171720] border border-black/[0.08] dark:border-white/[0.08] p-3 flex items-center gap-3">
                      <img
                        src={draftConfig.sticker.imageDataUrl}
                        alt={draftConfig.sticker.caption || 'Custom sticker'}
                        className="w-12 h-12 rounded-xl object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                          Custom Image Element ({draftConfig.sticker.placement})
                        </p>
                        <p className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                          {draftConfig.sticker.caption || 'Visible live on user screens'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Finalization Bar: Data Preservation Note + "Save Changes" Button */}
            <div className="p-4 bg-white dark:bg-[#14141A] border-t border-black/[0.08] dark:border-white/[0.08] space-y-3 shrink-0">
              <div className="flex items-start gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  User profiles, friend lists, chat logs, and active sessions remain 100% preserved during live deployment.
                </span>
              </div>

              <label className="flex items-center gap-2.5 text-xs font-medium text-[#111114] dark:text-zinc-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={disableMaintOnSave}
                  onChange={(e) => setDisableMaintOnSave(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#FF3B5C]"
                />
                <span>End Maintenance Mode automatically after saving</span>
              </label>

              <button
                type="button"
                disabled={saving || loading || !draftConfig}
                onClick={() => void handleSaveChanges()}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#FF3B5C] hover:bg-[#e53250] disabled:opacity-50 text-white text-sm font-bold shadow-lg shadow-[#FF3B5C]/25 inline-flex items-center justify-center gap-2 transition-colors"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Save Changes</span>
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
