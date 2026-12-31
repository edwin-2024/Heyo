"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  Copy,
  Check,
  Palette,
  Shield,
  Sliders,
  Code2,
  Globe,
  Sparkles,
  Loader2,
  ExternalLink,
  Plus,
  X,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { WidgetSettings } from "./types";
import { cn } from "@/lib/utils";
import { orpc } from "@/lib/orpc";

interface WidgetConfigPanelProps {
  settings: WidgetSettings;
  onChange: (next: WidgetSettings) => void;
  saveStatus?: "idle" | "saving" | "saved";
}

const PRESET_COLORS = [
  { name: "Sky", value: "#0284c7" },
  { name: "Indigo", value: "#4f46e5" },
  { name: "Violet", value: "#7c3aed" },
  { name: "Emerald", value: "#059669" },
  { name: "Rose", value: "#e11d48" },
  { name: "Amber", value: "#d97706" },
  { name: "Slate", value: "#0f172a" },
];

const EASE_OUT = "[transition-timing-function:cubic-bezier(0.23,1,0.32,1)]";

export function WidgetConfigPanel({
  settings,
  onChange,
  saveStatus = "idle",
}: WidgetConfigPanelProps) {
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarUploadError, setAvatarUploadError] = useState<string | null>(null);
  const [newQuestionInput, setNewQuestionInput] = useState("");
  const [isAdvancedGuardrailsOpen, setIsAdvancedGuardrailsOpen] = useState(false);

  const suggestedQuestionsList: string[] = useMemo(() => {
    try {
      if (!settings.suggestedQuestions) return [];
      const parsed = JSON.parse(settings.suggestedQuestions);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [settings.suggestedQuestions]);

  const handleAddQuestion = (q?: string) => {
    const text = (q || newQuestionInput).trim();
    if (!text) return;
    if (suggestedQuestionsList.includes(text)) return;
    const updated = [...suggestedQuestionsList, text];
    onChange({
      ...settings,
      suggestedQuestions: JSON.stringify(updated),
    });
    if (!q) setNewQuestionInput("");
  };

  const handleRemoveQuestion = (indexToRemove: number) => {
    const updated = suggestedQuestionsList.filter(
      (_, idx) => idx !== indexToRemove
    );
    onChange({
      ...settings,
      suggestedQuestions: JSON.stringify(updated),
    });
  };

  const handleResetDefaultQuestions = () => {
    const defaults = [
      "How do I request a refund?",
      "What are your subscription pricing plans?",
      "What are the API rate limits?",
    ];
    onChange({
      ...settings,
      suggestedQuestions: JSON.stringify(defaults),
    });
  };

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:3000";
  const snippetCode = `<script\n  src="${origin}/widget.js"\n  data-workspace="${settings.workspaceId}"\n  data-position="${settings.position}"\n  async\n></script>`;

  const snippetCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (snippetCopyTimerRef.current !== null) {
        clearTimeout(snippetCopyTimerRef.current);
      }
    };
  }, []);

  const handleCopySnippet = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      return;
    }
    navigator.clipboard
      .writeText(snippetCode)
      .then(() => {
        if (!isMountedRef.current) return;
        setCopiedSnippet(true);
        if (snippetCopyTimerRef.current !== null) {
          clearTimeout(snippetCopyTimerRef.current);
        }
        snippetCopyTimerRef.current = setTimeout(() => {
          snippetCopyTimerRef.current = null;
          setCopiedSnippet(false);
        }, 2000);
      })
      .catch(() => {});
  };

  const handleAvatarFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setAvatarUploadError(null);

    const MAX_SIZE = 2 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setAvatarUploadError(
        "File size exceeds 2MB limit. Please choose a smaller image."
      );
      return;
    }

    const ALLOWED_TYPES = [
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/gif",
    ];
    if (!ALLOWED_TYPES.includes(file.type)) {
      setAvatarUploadError(
        "Invalid file type. Only PNG, JPEG, WEBP, and GIF are supported."
      );
      return;
    }

    try {
      setIsUploadingAvatar(true);

      const presign = await orpc.workspace.presignAvatarUpload({
        workspaceId: settings.workspaceId,
        contentType: file.type,
        fileSize: file.size,
      });

      const uploadRes = await fetch(presign.uploadUrl, {
        method: "PUT",
        body: file,
        headers: {
          "Content-Type": file.type,
        },
      });

      if (!uploadRes.ok) {
        throw new Error(
          `Neon Storage upload failed with status ${uploadRes.status}`
        );
      }

      onChange({
        ...settings,
        botAvatarType: "custom",
        customAvatarUrl: presign.publicUrl,
      });
    } catch (err: unknown) {
      console.error("Avatar upload failed:", err);
      setAvatarUploadError(
        err instanceof Error
          ? err.message
          : "Failed to upload avatar to Neon Object Storage."
      );
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Brand Customization */}
      <Card className="rounded-2xl border-border bg-card/80 backdrop-blur-sm shadow-xs">
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Palette className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold">
                  Brand Customization
                </CardTitle>
                <CardDescription className="text-xs">
                  Control the visual identity and styling of your embedded chat widget.
                </CardDescription>
              </div>
            </div>

            {/* Subtle inline Saved / Saving indicator */}
            <div
              aria-live="polite"
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-[opacity,transform] duration-200 shrink-0",
                EASE_OUT,
                saveStatus === "idle"
                  ? "opacity-0 -translate-y-0.5 pointer-events-none"
                  : "opacity-100 translate-y-0",
                saveStatus === "saving"
                  ? "text-muted-foreground bg-muted/60"
                  : "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10"
              )}
            >
              {saveStatus === "saving" ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Saving</span>
                </>
              ) : (
                <>
                  <Check className="h-3 w-3" />
                  <span>Saved</span>
                </>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label
                htmlFor="brandTitle"
                className="text-xs font-medium text-foreground"
              >
                Widget Brand Title
              </Label>
              <Input
                id="brandTitle"
                value={settings.brandTitle}
                onChange={(e) =>
                  onChange({ ...settings, brandTitle: e.target.value })
                }
                placeholder="e.g. Heyo Support"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="botDisplayName"
                className="text-xs font-medium text-foreground"
              >
                AI Agent Display Name
              </Label>
              <Input
                id="botDisplayName"
                value={settings.botDisplayName}
                onChange={(e) =>
                  onChange({ ...settings, botDisplayName: e.target.value })
                }
                placeholder="e.g. Heyo AI Agent"
                className="h-9 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="welcomeMessage"
              className="text-xs font-medium text-foreground"
            >
              Welcome Greeting Message
            </Label>
            <Input
              id="welcomeMessage"
              value={settings.welcomeMessage}
              onChange={(e) =>
                onChange({ ...settings, welcomeMessage: e.target.value })
              }
              placeholder="e.g. Hey there! 👋 How can our team or AI Agent help you today?"
              className="h-9 text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              The initial greeting displayed to Visitors when they first open the chat widget.
            </p>
          </div>

          {/* AI Agent Avatar Selector & Custom Upload */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-foreground">
                AI Agent Avatar Style
              </Label>
              <span className="text-[11px] font-mono text-muted-foreground capitalize">
                {settings.botAvatarType === "glass"
                  ? "3D Liquid Glass"
                  : settings.botAvatarType === "bot"
                  ? "Classic Agent"
                  : settings.botAvatarType === "sparkle"
                  ? "AI Sparkle"
                  : "Custom Avatar"}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => onChange({ ...settings, botAvatarType: "glass" })}
                className={cn(
                  "p-2.5 rounded-xl border text-xs flex flex-col items-center gap-1.5 transition-[border-color,background-color,box-shadow,transform] duration-150 cursor-pointer active:scale-[0.98]",
                  EASE_OUT,
                  settings.botAvatarType === "glass"
                    ? "border-primary bg-primary/10 shadow-xs font-semibold text-foreground ring-1 ring-primary/30"
                    : "border-border bg-card/60 hover:bg-muted/50 text-muted-foreground"
                )}
              >
                <div
                  className="h-8 w-8 rounded-full shrink-0 shadow-sm relative overflow-hidden"
                  style={{
                    background:
                      "radial-gradient(circle at 35% 25%, #60a5fa 0%, #2563eb 45%, #1e3a8a 80%, #0f172a 100%)",
                  }}
                >
                  <div className="absolute top-0.5 left-1 w-3/5 h-2/5 rounded-full bg-gradient-to-b from-white/70 to-transparent" />
                </div>
                <span className="text-[11px]">3D Liquid Glass</span>
              </button>

              <button
                type="button"
                onClick={() => onChange({ ...settings, botAvatarType: "bot" })}
                className={cn(
                  "p-2.5 rounded-xl border text-xs flex flex-col items-center gap-1.5 transition-[border-color,background-color,box-shadow,transform] duration-150 cursor-pointer active:scale-[0.98]",
                  EASE_OUT,
                  settings.botAvatarType === "bot"
                    ? "border-primary bg-primary/10 shadow-xs font-semibold text-foreground ring-1 ring-primary/30"
                    : "border-border bg-card/60 hover:bg-muted/50 text-muted-foreground"
                )}
              >
                <div className="h-8 w-8 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold">
                  <span className="text-sm">🤖</span>
                </div>
                <span className="text-[11px]">Classic Agent</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onChange({ ...settings, botAvatarType: "sparkle" })
                }
                className={cn(
                  "p-2.5 rounded-xl border text-xs flex flex-col items-center gap-1.5 transition-[border-color,background-color,box-shadow,transform] duration-150 cursor-pointer active:scale-[0.98]",
                  EASE_OUT,
                  settings.botAvatarType === "sparkle"
                    ? "border-primary bg-primary/10 shadow-xs font-semibold text-foreground ring-1 ring-primary/30"
                    : "border-border bg-card/60 hover:bg-muted/50 text-muted-foreground"
                )}
              >
                <div className="h-8 w-8 rounded-full bg-amber-500/20 text-amber-500 flex items-center justify-center font-bold">
                  <span className="text-sm">✨</span>
                </div>
                <span className="text-[11px]">AI Sparkle</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onChange({ ...settings, botAvatarType: "custom" })
                }
                className={cn(
                  "p-2.5 rounded-xl border text-xs flex flex-col items-center gap-1.5 transition-[border-color,background-color,box-shadow,transform] duration-150 cursor-pointer active:scale-[0.98]",
                  EASE_OUT,
                  settings.botAvatarType === "custom"
                    ? "border-primary bg-primary/10 shadow-xs font-semibold text-foreground ring-1 ring-primary/30"
                    : "border-border bg-card/60 hover:bg-muted/50 text-muted-foreground"
                )}
              >
                <div className="h-8 w-8 rounded-full bg-muted border border-border flex items-center justify-center overflow-hidden">
                  {settings.customAvatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={settings.customAvatarUrl}
                      alt="Custom avatar"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-xs">🎨</span>
                  )}
                </div>
                <span className="text-[11px]">Custom Avatar</span>
              </button>
            </div>

            {/* Custom Avatar Configuration Panel */}
            {settings.botAvatarType === "custom" && (
              <div
                className={cn(
                  "p-3.5 rounded-xl bg-muted/40 border border-border/80 space-y-3 transition-[opacity,transform] duration-150 starting:opacity-0 starting:-translate-y-1 motion-reduce:starting:translate-y-0",
                  EASE_OUT
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-foreground">
                    Custom Avatar Source
                  </span>
                  {settings.customAvatarUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        onChange({ ...settings, customAvatarUrl: "" })
                      }
                      className="text-[10px] text-destructive hover:underline cursor-pointer"
                    >
                      Remove Avatar
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-dashed border-border bg-background hover:bg-muted/60 text-xs text-foreground cursor-pointer transition-colors duration-150">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      disabled={isUploadingAvatar}
                      onChange={handleAvatarFileChange}
                    />
                    {isUploadingAvatar ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                        <span>Uploading to S3...</span>
                      </>
                    ) : (
                      <span>📁 Upload Image File (Max 2MB)</span>
                    )}
                  </label>

                  <div className="flex items-center gap-1.5">
                    <Input
                      type="url"
                      placeholder="Paste image URL..."
                      value={settings.customAvatarUrl || ""}
                      onChange={(e) =>
                        onChange({
                          ...settings,
                          botAvatarType: "custom",
                          customAvatarUrl: e.target.value,
                        })
                      }
                      className="h-8 text-xs bg-background"
                    />
                  </div>
                </div>

                {avatarUploadError && (
                  <p className="text-[11px] text-destructive font-medium">
                    {avatarUploadError}
                  </p>
                )}

                {/* Preset Avatars */}
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[10px] text-muted-foreground shrink-0">
                    Presets:
                  </span>
                  {[
                    "https://api.dicebear.com/7.x/bottts/svg?seed=HeyoAI&backgroundColor=0284c7",
                    "https://api.dicebear.com/7.x/bottts/svg?seed=Spark&backgroundColor=7c3aed",
                    "https://api.dicebear.com/7.x/bottts/svg?seed=Nexus&backgroundColor=10b981",
                    "https://api.dicebear.com/7.x/adventurer/svg?seed=AgentNova&backgroundColor=f59e0b",
                  ].map((url, i) => (
                    <button
                      key={url}
                      type="button"
                      onClick={() =>
                        onChange({
                          ...settings,
                          botAvatarType: "custom",
                          customAvatarUrl: url,
                        })
                      }
                      className={cn(
                        "h-7 w-7 rounded-full overflow-hidden border border-border transition-[transform,box-shadow,border-color] duration-150 cursor-pointer active:scale-[0.96] [@media(hover:hover)_and_(pointer:fine)]:hover:scale-105",
                        EASE_OUT,
                        settings.customAvatarUrl === url &&
                          "ring-2 ring-primary ring-offset-1 ring-offset-card border-primary"
                      )}
                      title={`Preset ${i + 1}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={url}
                        alt={`Preset ${i + 1}`}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Accent Color Palette */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-foreground">
                Primary Accent Color
              </Label>
              <span className="text-[11px] font-mono text-muted-foreground uppercase">
                {settings.primaryColor}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {PRESET_COLORS.map((color) => {
                const isSelected =
                  settings.primaryColor.toLowerCase() ===
                  color.value.toLowerCase();
                return (
                  <button
                    key={color.value}
                    type="button"
                    onClick={() =>
                      onChange({ ...settings, primaryColor: color.value })
                    }
                    title={color.name}
                    aria-label={`Select ${color.name} accent color`}
                    className={cn(
                      "h-7 w-7 rounded-full transition-[transform,box-shadow,border-color] duration-150 flex items-center justify-center cursor-pointer border active:scale-95",
                      EASE_OUT,
                      isSelected
                        ? "ring-2 ring-ring ring-offset-2 ring-offset-card scale-110 border-white dark:border-black"
                        : "border-transparent [@media(hover:hover)_and_(pointer:fine)]:hover:scale-105"
                    )}
                    style={{ backgroundColor: color.value }}
                  >
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 text-white stroke-[3]" />
                    )}
                  </button>
                );
              })}

              {/* Custom Color Input */}
              <div className="relative flex items-center ml-1">
                <input
                  type="color"
                  value={settings.primaryColor}
                  onChange={(e) =>
                    onChange({ ...settings, primaryColor: e.target.value })
                  }
                  className="h-7 w-7 rounded-full border border-border cursor-pointer p-0 overflow-hidden bg-transparent"
                  title="Pick custom hex color"
                  aria-label="Pick custom accent color"
                />
              </div>
            </div>
          </div>

          {/* Theme Mode Selector */}
          <div className="space-y-2 pt-1">
            <Label className="text-xs font-medium text-foreground">
              Widget Theme Mode
            </Label>
            <div className="grid grid-cols-3 gap-2">
              {(["system", "light", "dark"] as const).map((mode) => {
                const isSelected = settings.themeMode === mode;
                return (
                  <Button
                    key={mode}
                    type="button"
                    variant={isSelected ? "default" : "outline"}
                    size="sm"
                    onClick={() => onChange({ ...settings, themeMode: mode })}
                    className="capitalize"
                  >
                    {mode}
                  </Button>
                );
              })}
            </div>
          </div>

          {/* Launcher Screen Position Selector */}
          <div className="space-y-2 pt-1">
            <Label className="text-xs font-medium text-foreground">
              Widget Screen Position
            </Label>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={settings.position !== "left" ? "default" : "outline"}
                size="sm"
                onClick={() => onChange({ ...settings, position: "right" })}
                className="gap-1.5"
              >
                <span>Bottom Right</span>
                <span className="text-[10px] opacity-70 font-mono">
                  (Default)
                </span>
              </Button>
              <Button
                type="button"
                variant={settings.position === "left" ? "default" : "outline"}
                size="sm"
                onClick={() => onChange({ ...settings, position: "left" })}
                className="gap-1.5"
              >
                <span>Bottom Left</span>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Suggested Questions & Quick Prompts */}
      <Card className="rounded-2xl border-border bg-card/80 backdrop-blur-sm shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold">
                  Suggested Questions & Quick Prompts
                </CardTitle>
                <CardDescription className="text-xs">
                  Prompt chips displayed to Visitors on new Conversations to guide common inquiries.
                </CardDescription>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleResetDefaultQuestions}
              className="h-7 text-[11px] font-medium text-muted-foreground hover:text-foreground active:scale-[0.97] transition-transform cursor-pointer shrink-0"
            >
              Reset Defaults
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3.5 pt-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAddQuestion();
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Input
                placeholder="Type a suggested question (e.g. What is your refund policy?)"
                value={newQuestionInput}
                onChange={(e) => setNewQuestionInput(e.target.value)}
                className="h-9 text-xs pr-8"
              />
            </div>
            <Button
              type="submit"
              size="sm"
              disabled={!newQuestionInput.trim()}
              className="h-9 px-3 text-xs gap-1 cursor-pointer active:scale-[0.97] transition-transform"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </Button>
          </form>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider font-mono tabular-nums">
                Active Prompts ({suggestedQuestionsList.length})
              </span>
              {suggestedQuestionsList.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onChange({ ...settings, suggestedQuestions: "[]" })
                  }
                  className="text-[11px] text-muted-foreground hover:text-destructive cursor-pointer transition-colors"
                >
                  Clear all
                </button>
              )}
            </div>

            {suggestedQuestionsList.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground space-y-1">
                <p>No suggested questions configured yet.</p>
                <p className="text-[11px]">
                  Visitors will see only the open text box. Click &ldquo;Reset Defaults&rdquo; above to load sample questions.
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {suggestedQuestionsList.map((q, idx) => (
                  <div
                    key={`${idx}-${q}`}
                    className="group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-muted/40 hover:bg-muted/70 text-xs font-normal text-foreground transition-[background-color,border-color] duration-150 shadow-2xs"
                  >
                    <span className="leading-snug">{q}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveQuestion(idx)}
                      className="text-muted-foreground hover:text-destructive rounded-full p-0.5 hover:bg-background/80 transition-colors cursor-pointer active:scale-90"
                      aria-label={`Remove suggested question ${q}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 3. Handoff & Guardrails */}
      <Card className="rounded-2xl border-border bg-card/80 backdrop-blur-sm shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Shield className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold">
                Handoff & Guardrails
              </CardTitle>
              <CardDescription className="text-xs">
                Configure human Operator Handoff rules and autonomous boundaries.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3.5 pt-0">
          {/* Toggles */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border/80">
              <div className="space-y-0.5 pr-2">
                <span className="text-xs font-semibold text-foreground block">
                  Allow Visitor to request human Handoff
                </span>
                <span className="text-[11px] text-muted-foreground block">
                  Displays permanent &ldquo;Talk to a human&rdquo; button inside the widget chat footer.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.allowHumanEscalation}
                aria-label="Allow Visitor to request human Handoff"
                onClick={() =>
                  onChange({
                    ...settings,
                    allowHumanEscalation: !settings.allowHumanEscalation,
                  })
                }
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                  EASE_OUT,
                  settings.allowHumanEscalation ? "bg-primary" : "bg-muted"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow-lg ring-0 transition-transform duration-200",
                    EASE_OUT,
                    settings.allowHumanEscalation
                      ? "translate-x-4"
                      : "translate-x-0"
                  )}
                />
              </button>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border/80">
              <div className="space-y-0.5 pr-2">
                <span className="text-xs font-semibold text-foreground block">
                  Offline email capture
                </span>
                <span className="text-[11px] text-muted-foreground block">
                  Prompts Visitor for an email address if no human Operators are online during Handoff.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.offlineEmailCapture}
                aria-label="Offline email capture"
                onClick={() =>
                  onChange({
                    ...settings,
                    offlineEmailCapture: !settings.offlineEmailCapture,
                  })
                }
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                  EASE_OUT,
                  settings.offlineEmailCapture ? "bg-primary" : "bg-muted"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow-lg ring-0 transition-transform duration-200",
                    EASE_OUT,
                    settings.offlineEmailCapture
                      ? "translate-x-4"
                      : "translate-x-0"
                  )}
                />
              </button>
            </div>
          </div>

          {/* Collapsible Advanced AI Guardrail Tuning */}
          <div className="rounded-xl border border-border/80 overflow-hidden bg-muted/20 transition-colors duration-150">
            <button
              type="button"
              onClick={() =>
                setIsAdvancedGuardrailsOpen(!isAdvancedGuardrailsOpen)
              }
              aria-expanded={isAdvancedGuardrailsOpen}
              className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-medium text-foreground hover:bg-muted/40 transition-colors duration-150 cursor-pointer select-none"
            >
              <div className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
                <Sliders className="h-3.5 w-3.5 text-primary" />
                <span className="font-semibold text-foreground">
                  Advanced AI Guardrail Tuning
                </span>
                <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
                  (Threshold: {settings.handoffThreshold.toFixed(2)})
                </span>
              </div>
              <div className="flex items-center gap-1 text-muted-foreground">
                <span className="text-[11px]">
                  {isAdvancedGuardrailsOpen ? "Hide" : "Customize"}
                </span>
                {isAdvancedGuardrailsOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </div>
            </button>

            <div
              className={cn(
                "grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none",
                EASE_OUT,
                isAdvancedGuardrailsOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
              )}
            >
              <div className="overflow-hidden">
                <div className="p-3.5 border-t border-border/80 space-y-2.5 bg-background/50">
                  <div className="flex items-center justify-between">
                    <Label
                      htmlFor="threshold"
                      className="text-xs font-semibold text-foreground"
                    >
                      Auto-Handoff Similarity Threshold
                    </Label>
                    <span className="text-xs font-mono font-bold text-primary tabular-nums">
                      {settings.handoffThreshold.toFixed(2)}
                    </span>
                  </div>
                  <input
                    id="threshold"
                    type="range"
                    min="0.40"
                    max="0.90"
                    step="0.01"
                    value={settings.handoffThreshold}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        handoffThreshold: parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-primary cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground tabular-nums">
                    <span>0.40 (Permissive)</span>
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      0.55 (Recommended)
                    </span>
                    <span>0.90 (Strict)</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed pt-1">
                    When top vector similarity drops below{" "}
                    <strong className="text-foreground tabular-nums">
                      {settings.handoffThreshold.toFixed(2)}
                    </strong>
                    , the AI Agent gracefully connects the Visitor to a human Operator (
                    <code className="text-primary font-mono text-[10px]">
                      WAITING_HUMAN
                    </code>
                    ) to prevent ungrounded answers.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 4. Embed Code & Allowed Domains */}
      <Card className="rounded-2xl border-border bg-card/80 backdrop-blur-sm shadow-xs overflow-hidden">
        <CardHeader className="pb-3 border-b border-border/60 bg-muted/20">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Code2 className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold">
                Embed Code & Domains
              </CardTitle>
              <CardDescription className="text-xs">
                Install the isolated iframe widget script on your website (ADR-0006 & ADR-0008).
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-foreground">
                HTML Embed Snippet
              </Label>
              <span className="text-[10px] text-muted-foreground font-mono">
                &lt; 6KB iframe script
              </span>
            </div>

            <div className="rounded-xl border border-neutral-700/60 dark:border-neutral-800 bg-neutral-950 text-neutral-100 overflow-hidden shadow-md">
              <div className="flex items-center justify-between px-3.5 py-2 border-b border-neutral-800/80 bg-neutral-900/70 text-xs">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80 inline-block" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500/80 inline-block" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80 inline-block" />
                  </div>
                  <span className="font-mono text-[11px] text-neutral-400 ml-2">
                    index.html
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {process.env.NODE_ENV === "development" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      asChild
                      className="h-6 px-2 text-[11px] font-medium text-sky-400 hover:text-sky-300 hover:bg-neutral-800/80 cursor-pointer gap-1"
                    >
                      <a
                        href={`http://localhost:5000?workspaceId=${settings.workspaceId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open external customer test website on port 5000"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Open External Test Site</span>
                      </a>
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleCopySnippet}
                    className="h-6 px-2 text-[11px] font-medium text-neutral-300 hover:text-white hover:bg-neutral-800/80 cursor-pointer"
                  >
                    {copiedSnippet ? (
                      <>
                        <Check className="h-3 w-3 mr-1 text-emerald-400" />
                        <span className="text-emerald-400 font-semibold">
                          Copied
                        </span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3 mr-1 text-neutral-400" />
                        <span>Copy snippet</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <div className="p-4 overflow-x-auto text-[12px] font-mono leading-relaxed select-all">
                <div className="text-neutral-500 italic pb-1">
                  &lt;!-- Place this snippet before closing &lt;/body&gt; tag --&gt;
                </div>
                <div>
                  <span className="text-rose-400">&lt;script</span>
                </div>
                <div className="pl-4">
                  <span className="text-amber-300">src</span>
                  <span className="text-neutral-400">=</span>
                  <span className="text-emerald-300">
                    &quot;{origin}/widget.js&quot;
                  </span>
                </div>
                <div className="pl-4">
                  <span className="text-amber-300">data-workspace</span>
                  <span className="text-neutral-400">=</span>
                  <span className="text-emerald-300">
                    &quot;{settings.workspaceId}&quot;
                  </span>
                </div>
                <div className="pl-4">
                  <span className="text-amber-300">data-position</span>
                  <span className="text-neutral-400">=</span>
                  <span className="text-emerald-300">
                    &quot;{settings.position}&quot;
                  </span>
                </div>
                <div className="pl-4">
                  <span className="text-sky-300">async</span>
                </div>
                <div>
                  <span className="text-rose-400">&gt;&lt;/script&gt;</span>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between">
              <Label
                htmlFor="allowedDomains"
                className="text-xs font-medium text-foreground flex items-center gap-1.5"
              >
                <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                Allowed Domains (CORS & CSP)
              </Label>
              <Badge
                variant="outline"
                className="text-[10px] py-0 px-1 font-mono"
              >
                ADR-0006 Security
              </Badge>
            </div>
            <Input
              id="allowedDomains"
              value={settings.allowedDomains}
              onChange={(e) =>
                onChange({ ...settings, allowedDomains: e.target.value })
              }
              placeholder="http://localhost:3000, http://localhost:4000, https://example.com"
              className="h-9 text-xs font-mono"
            />
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-[10px] text-muted-foreground font-mono">
                Quick add:
              </span>
              {["localhost:3000", "localhost:4000", "localhost:5000"].map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      const current = settings.allowedDomains
                        .split(",")
                        .map((d) => d.trim())
                        .filter(Boolean);
                      if (!current.includes(preset)) {
                        onChange({
                          ...settings,
                          allowedDomains:
                            current.length > 0
                              ? `${settings.allowedDomains}, ${preset}`
                              : preset,
                        });
                      }
                    }}
                    className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-muted/80 hover:bg-muted border border-border text-foreground transition-colors cursor-pointer"
                  >
                    + {preset}
                  </button>
                )
              )}
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Comma-separated origins permitted to embed and run this Workspace&apos;s widget. Localhost ports are enabled for development; add your live domain before deploying.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
