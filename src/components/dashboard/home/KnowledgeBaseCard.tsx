"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  UploadCloud,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Sparkles,
  BookOpen,
  X,
  AlertCircle,
  FileUp,
  Layers,
} from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FileTypeIcon } from "@/components/dashboard/knowledge/FileTypeIcon";
import { DocumentChunkViewerDialog } from "@/components/dashboard/knowledge/DocumentChunkViewerDialog";
import { useDashboardOptional } from "@/components/dashboard/DashboardContext";
import { toWidgetSettings } from "@/components/dashboard/home/types";
import { cn } from "@/lib/utils";
import { orpc } from "@/lib/orpc";
import { toast } from "sonner";

export type DocumentStatus = "UPLOADING" | "PROCESSING" | "READY" | "FAILED";
type PipelineStage = "uploading" | "chunking" | "embedding" | "ready" | "failed";

export interface KnowledgeDocument {
  id: string;
  workspaceId: string;
  fileName: string;
  storagePath?: string;
  fileSize: number;
  contentType: string;
  status: DocumentStatus;
  chunksCount: number;
  createdAt: string | Date;
  updatedAt: string | Date;
}

interface KnowledgeBaseCardProps {
  workspaceId: string;
}

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_EXTENSIONS = ["pdf", "md", "txt"];
const UPLOAD_CONCURRENCY = 3;
const EASE_OUT = "[transition-timing-function:cubic-bezier(0.23,1,0.32,1)]";

const PIPELINE_STEPS: Record<
  PipelineStage,
  { label: string; progress: number; stepIndex: number }
> = {
  uploading: { label: "Uploading", progress: 0.28, stepIndex: 1 },
  chunking: { label: "Chunking", progress: 0.58, stepIndex: 2 },
  embedding: { label: "Embedding 384d", progress: 0.85, stepIndex: 3 },
  ready: { label: "Ready", progress: 1, stepIndex: 4 },
  failed: { label: "Failed", progress: 1, stepIndex: 0 },
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(dateValue: string | Date | undefined): string {
  if (!dateValue) return "Just now";
  try {
    const d = new Date(dateValue);
    if (isNaN(d.getTime())) return "Just now";

    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();

    if (isToday) {
      return `Today, ${d.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })}`;
    }

    return d.toLocaleDateString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "Just now";
  }
}

function resolveContentType(file: File): string {
  if (file.type && file.type.trim().length > 0) {
    return file.type;
  }
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "application/pdf";
  if (ext === "md") return "text/markdown";
  if (ext === "txt") return "text/plain";
  return "text/plain";
}

function resolvePipelineStage(
  doc: KnowledgeDocument,
  localStage: PipelineStage | undefined
): PipelineStage {
  if (doc.status === "READY") return "ready";
  if (doc.status === "FAILED") return "failed";
  if (localStage && localStage !== "ready" && localStage !== "failed") {
    return localStage;
  }
  if (doc.status === "UPLOADING") return "uploading";
  return "embedding";
}

export function KnowledgeBaseCard({ workspaceId }: KnowledgeBaseCardProps) {
  const dashboardCtx = useDashboardOptional();
  const updateWidgetSettingsLocal = dashboardCtx?.updateWidgetSettingsLocal;
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [pipelineStages, setPipelineStages] = useState<
    Record<string, PipelineStage>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [viewerTarget, setViewerTarget] = useState<{
    id?: string;
    fileName?: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef<number>(0);
  const stageTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const deletingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timers = stageTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // 1. Fetch Documents from Neon Postgres DB
  const fetchDocuments = useCallback(
    async (showLoader = false) => {
      if (!workspaceId) return;
      if (showLoader) setIsLoading(true);

      try {
        const remoteDocs = await orpc.document.listDocuments({ workspaceId });
        if (Array.isArray(remoteDocs)) {
          const filteredRemote = remoteDocs.filter(
            (r) => !deletingIdsRef.current.has(r.id)
          );
          setDocuments((prev) => {
            // Preserve active in-flight local uploads strictly by ID
            const localPending = prev.filter(
              (p) =>
                p.status === "UPLOADING" &&
                !deletingIdsRef.current.has(p.id) &&
                !filteredRemote.some((r) => r.id === p.id)
            );
            return [...localPending, ...filteredRemote];
          });
        }
      } catch (err) {
        console.warn("Could not fetch knowledge Documents:", err);
      } finally {
        if (showLoader) setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [workspaceId]
  );

  useEffect(() => {
    void fetchDocuments(true);
  }, [fetchDocuments]);

  // 2. Poll while any Document is UPLOADING or PROCESSING
  const hasPendingDocuments = documents.some(
    (d) => d.status === "UPLOADING" || d.status === "PROCESSING"
  );

  useEffect(() => {
    if (!hasPendingDocuments || !workspaceId) return;

    const interval = setInterval(() => {
      void fetchDocuments(false);
    }, 2500);

    return () => clearInterval(interval);
  }, [hasPendingDocuments, workspaceId, fetchDocuments]);

  const setDocStage = useCallback(
    (docId: string, stage: PipelineStage, replaceId?: string) => {
      setPipelineStages((prev) => {
        const next = { ...prev };
        if (replaceId && replaceId !== docId) {
          delete next[replaceId];
        }
        next[docId] = stage;
        return next;
      });
    },
    []
  );

  // 3. Upload & Ingestion Pipeline (matched strictly by temporary/resolved ID)
  const uploadSingleFile = useCallback(
    async (file: File) => {
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      let currentId = tempId;
      let stageTimer: ReturnType<typeof setTimeout> | null = null;
      const clearStageTimer = () => {
        if (stageTimer !== null) {
          clearTimeout(stageTimer);
          stageTimersRef.current.delete(stageTimer);
          stageTimer = null;
        }
      };

      const optimisticDoc: KnowledgeDocument = {
        id: tempId,
        workspaceId,
        fileName: file.name,
        fileSize: file.size,
        contentType: resolveContentType(file),
        status: "UPLOADING",
        chunksCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setDocuments((prev) => [optimisticDoc, ...prev]);
      setDocStage(tempId, "uploading");

      let putSucceeded = false;
      try {
        const contentType = resolveContentType(file);
        const presign = await orpc.document.getUploadUrl({
          workspaceId,
          fileName: file.name,
          contentType,
          fileSize: file.size,
        });

        if (!presign?.uploadUrl || !presign?.documentId) {
          throw new Error("Failed to acquire presigned storage URL.");
        }

        const resolvedId = presign.documentId;
        currentId = resolvedId;

        setDocuments((prev) =>
          prev.map((d) =>
            d.id === tempId ? { ...d, id: resolvedId, status: "UPLOADING" } : d
          )
        );
        setDocStage(resolvedId, "uploading", tempId);

        const uploadRes = await fetch(presign.uploadUrl, {
          method: "PUT",
          body: file,
          headers: {
            "Content-Type": contentType,
          },
        });

        if (!uploadRes.ok) {
          throw new Error(
            `Upload to storage failed with status ${uploadRes.status}`
          );
        }
        putSucceeded = true;

        // Transition into Chunking -> Embedding 384d stages
        setDocuments((prev) =>
          prev.map((d) =>
            d.id === resolvedId ? { ...d, status: "PROCESSING" } : d
          )
        );
        setDocStage(resolvedId, "chunking");

        const timer = setTimeout(() => {
          stageTimersRef.current.delete(timer);
          if (stageTimer === timer) {
            stageTimer = null;
          }
          setDocStage(resolvedId, "embedding");
        }, 850);
        stageTimer = timer;
        stageTimersRef.current.add(timer);

        await orpc.document.ingest({
          workspaceId,
          documentId: resolvedId,
        });

        clearStageTimer();
        setDocStage(resolvedId, "ready");
        await fetchDocuments(false);

        if (updateWidgetSettingsLocal) {
          orpc.workspace
            .getWidgetSettings({ workspaceId })
            .then((wsSettings) => {
              if (!wsSettings) return;
              const normalized = toWidgetSettings(wsSettings, workspaceId);
              updateWidgetSettingsLocal({
                ...normalized,
                customAvatarUrl: normalized.customAvatarUrl ?? "",
                suggestedQuestions: normalized.suggestedQuestions ?? "[]",
              });
            })
            .catch(() => {});
        }
      } catch (err: unknown) {
        clearStageTimer();
        const errorMsg = err instanceof Error ? err.message : "Unknown error";
        console.error(`Failed to ingest ${file.name}:`, err);
        setErrorMessage(`Failed to upload "${file.name}": ${errorMsg}`);
        setDocStage(currentId, "failed");
        setDocuments((prev) =>
          prev.map((d) =>
            d.id === currentId ? { ...d, status: "FAILED" } : d
          )
        );
        // Clean up orphan UPLOADING DB row only if S3 PUT itself failed before ingest ran.
        if (currentId !== tempId && !putSucceeded) {
          void orpc.document
            .deleteDocument({ workspaceId, documentId: currentId })
            .catch(() => {});
        }
      }
    },
    [workspaceId, fetchDocuments, setDocStage, updateWidgetSettingsLocal]
  );

  const handleFiles = async (fileList: FileList | File[]) => {
    setErrorMessage(null);
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const validFiles: File[] = [];
    const errors: string[] = [];

    for (const file of files) {
      const ext = file.name.split(".").pop()?.toLowerCase() || "";
      if (!ALLOWED_EXTENSIONS.includes(ext)) {
        errors.push(
          `Invalid file format for "${file.name}". Only .pdf, .md, and .txt files are supported.`
        );
        continue;
      }

      if (file.size > MAX_FILE_SIZE) {
        errors.push(
          `File "${file.name}" exceeds 10MB limit (${(
            file.size /
            (1024 * 1024)
          ).toFixed(1)} MB).`
        );
        continue;
      }

      validFiles.push(file);
    }

    if (errors.length > 0) {
      setErrorMessage(errors[0]);
    }

    if (validFiles.length === 0) return;

    // Bounded concurrent upload pool (up to 3 files simultaneously)
    let cursor = 0;
    const workerCount = Math.min(UPLOAD_CONCURRENCY, validFiles.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < validFiles.length) {
        const nextIndex = cursor;
        cursor += 1;
        const file = validFiles[nextIndex];
        if (file) {
          await uploadSingleFile(file);
        }
      }
    });

    await Promise.all(workers);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void handleFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleFiles(e.dataTransfer.files);
      e.dataTransfer.clearData();
    }
  };

  // 4. Optimistic delete with targeted ID rollback (preserves concurrent uploads/updates)
  const handleDelete = async (documentId: string) => {
    setDeleteConfirmId(null);
    // Failed pre-presign uploads exist only in local state.
    if (documentId.startsWith("temp-")) {
      setDocuments((prev) => prev.filter((d) => d.id !== documentId));
      return;
    }

    const targetDoc = documents.find((d) => d.id === documentId);
    deletingIdsRef.current.add(documentId);
    setDeletingId(documentId);
    setDocuments((prev) => prev.filter((d) => d.id !== documentId));

    try {
      await orpc.document.deleteDocument({
        workspaceId,
        documentId,
      });
    } catch (err: unknown) {
      const errorMsg =
        err instanceof Error ? err.message : "Failed to delete Document";
      console.error("Failed to delete Document:", err);
      if (targetDoc) {
        setDocuments((prev) =>
          prev.some((d) => d.id === documentId) ? prev : [targetDoc, ...prev]
        );
      }
      setErrorMessage(`Failed to delete Document: ${errorMsg}`);
      toast.error(errorMsg);
    } finally {
      deletingIdsRef.current.delete(documentId);
      setDeletingId(null);
    }
  };

  const totalChunks = documents.reduce(
    (sum, d) => sum + (d.chunksCount || 0),
    0
  );
  const readyCount = documents.filter((d) => d.status === "READY").length;

  return (
    <Card className="rounded-2xl border-border bg-card/80 backdrop-blur-sm shadow-xs overflow-hidden">
      {/* Header */}
      <CardHeader className="pb-3 border-b border-border/60 bg-muted/20">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold">
                Knowledge Base & Documents
              </CardTitle>
              <CardDescription className="text-xs">
                Upload product documentation, FAQs, and guides (.pdf, .md, .txt up to 10MB). Heyo AI Agent chunks and indexes Document Chunks for grounded support answers.
              </CardDescription>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Badge
              variant="outline"
              className="text-[10px] font-mono py-0.5 px-2 bg-background border-border hidden sm:inline-flex"
            >
              vector(384)
            </Badge>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
              title="Refresh Document status"
              aria-label="Refresh Knowledge Base Documents"
              onClick={() => {
                setIsRefreshing(true);
                void fetchDocuments(false);
              }}
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  (isRefreshing || hasPendingDocuments) && "animate-spin"
                )}
              />
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {/* Error Alert Banner */}
        {errorMessage && (
          <div
            role="alert"
            className={cn(
              "flex items-start justify-between p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs transition-[opacity,transform] duration-150 starting:opacity-0 starting:-translate-y-1 motion-reduce:starting:translate-y-0 motion-reduce:transition-none",
              EASE_OUT
            )}
          >
            <div className="flex items-center gap-2 min-w-0 pr-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-destructive/70 hover:text-destructive shrink-0 cursor-pointer p-0.5"
              aria-label="Dismiss error message"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Drag & Drop File Dropzone */}
        <div
          role="button"
          tabIndex={0}
          aria-label="Drag and drop Documents or click to browse"
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={cn(
            "relative group border-2 border-dashed rounded-xl p-6 text-center cursor-pointer select-none transition-[transform,border-color,background-color,box-shadow] duration-[160ms] motion-reduce:transition-none",
            EASE_OUT,
            isDragging
              ? "border-primary bg-primary/10 ring-2 ring-primary/20 shadow-[0_0_24px_-4px_hsl(var(--primary)/0.28)] scale-[1.01]"
              : "border-border/80 hover:border-primary/50 bg-muted/20 hover:bg-muted/30"
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.md,.txt,text/plain,text/markdown,application/pdf"
            className="hidden"
            onChange={handleFileInputChange}
          />
          <div className="flex flex-col items-center justify-center space-y-2 pointer-events-none">
            <div
              className={cn(
                "h-10 w-10 rounded-xl bg-card border border-border flex items-center justify-center transition-[transform,color,border-color] duration-[160ms] shadow-xs",
                EASE_OUT,
                isDragging
                  ? "text-primary border-primary/50 scale-110"
                  : "text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:group-hover:scale-105 group-hover:text-primary"
              )}
            >
              <UploadCloud className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-foreground">
                {isDragging
                  ? "Drop Documents to upload"
                  : "Click or drag Documents to upload"}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Supports <span className="font-mono text-foreground">.pdf</span>,{" "}
                <span className="font-mono text-foreground">.md</span>,{" "}
                <span className="font-mono text-foreground">.txt</span> up to 10MB each
              </p>
            </div>
            <div className="flex items-center gap-1.5 pt-1 text-[10px] font-mono text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span>
                Auto-chunked (500 tokens) · 384d vector indexing · Up to 3 concurrent
              </span>
            </div>
          </div>
        </div>

        {/* Document List & Status Section */}
        {isLoading ? (
          <div
            className="space-y-2"
            aria-busy="true"
            aria-label="Loading indexed Documents"
          >
            <div className="flex items-center justify-between px-0.5">
              <div className="h-3.5 w-36 rounded bg-muted/70 animate-pulse" />
              <div className="h-3.5 w-28 rounded bg-muted/50 animate-pulse" />
            </div>
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="flex items-center justify-between p-2.5 rounded-xl bg-card border border-border/80 gap-3"
              >
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-muted/70 animate-pulse shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-3.5 w-44 max-w-full rounded bg-muted/70 animate-pulse" />
                    <div className="h-2.5 w-32 rounded bg-muted/50 animate-pulse" />
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="h-5 w-20 rounded-full bg-muted/60 animate-pulse" />
                  <div className="h-7 w-7 rounded-md bg-muted/50 animate-pulse" />
                  <div className="h-7 w-7 rounded-md bg-muted/50 animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        ) : documents.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-7 px-4 rounded-xl border border-dashed border-border/80 bg-muted/10 text-center space-y-2.5">
            <div className="h-10 w-10 rounded-xl bg-muted/60 text-muted-foreground flex items-center justify-center shadow-xs">
              <BookOpen className="h-5 w-5 stroke-[1.75]" />
            </div>
            <div className="space-y-1 max-w-sm">
              <h4 className="text-xs font-semibold text-foreground">
                No Documents indexed yet
              </h4>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Upload your Knowledge Base Documents to enable autonomous AI Agent support.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              className="h-7 text-xs gap-1.5 mt-1 border-primary/30 hover:border-primary/60 hover:bg-primary/5 text-primary cursor-pointer"
            >
              <FileUp className="h-3 w-3" />
              <span>Browse Documentation</span>
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-medium text-foreground px-0.5">
              <div className="flex items-center gap-1.5">
                <span>Indexed Documents</span>
                <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                  ({documents.length} active)
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono text-muted-foreground tabular-nums">
                <span>
                  {readyCount} of {documents.length} ready
                </span>
                {totalChunks > 0 && (
                  <>
                    <span>•</span>
                    <span className="text-primary font-medium">
                      {totalChunks} chunks
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              {documents.map((doc) => {
                const isConfirming = deleteConfirmId === doc.id;
                const isDeleting = deletingId === doc.id;
                const stage = resolvePipelineStage(doc, pipelineStages[doc.id]);
                const stageInfo = PIPELINE_STEPS[stage];
                const isPipelineActive =
                  stage === "uploading" ||
                  stage === "chunking" ||
                  stage === "embedding";

                return (
                  <div
                    key={doc.id}
                    className="relative overflow-hidden rounded-xl bg-card border border-border/80 hover:border-border transition-[border-color,background-color] duration-150 shadow-xs group [content-visibility:auto] [contain-intrinsic-size:auto_64px]"
                  >
                    <div className="flex items-center justify-between p-2.5 gap-3">
                      {/* Left: Distinct File Icon + Document details */}
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() =>
                            setViewerTarget({
                              id: doc.id,
                              fileName: doc.fileName,
                            })
                          }
                          disabled={doc.status === "UPLOADING"}
                          className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg transition-transform duration-150 [@media(hover:hover)_and_(pointer:fine)]:hover:scale-105 active:scale-95 disabled:cursor-default disabled:hover:scale-100"
                          title="Click to inspect Document Chunks"
                        >
                          <FileTypeIcon
                            fileName={doc.fileName}
                            contentType={doc.contentType}
                            size="md"
                          />
                        </button>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              setViewerTarget({
                                id: doc.id,
                                fileName: doc.fileName,
                              })
                            }
                            disabled={doc.status === "UPLOADING"}
                            className="font-medium text-xs text-foreground truncate hover:text-primary transition-colors text-left cursor-pointer flex items-center gap-1 group/name max-w-full disabled:cursor-default"
                            title={`Inspect Document Chunks for ${doc.fileName}`}
                          >
                            <span className="truncate group-hover/name:underline">
                              {doc.fileName}
                            </span>
                          </button>
                          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground flex-wrap font-mono tabular-nums">
                            <span>{formatBytes(doc.fileSize)}</span>
                            <span>•</span>
                            <span>{formatDate(doc.createdAt)}</span>
                            {doc.chunksCount > 0 && (
                              <>
                                <span>•</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setViewerTarget({
                                      id: doc.id,
                                      fileName: doc.fileName,
                                    })
                                  }
                                  className="text-primary font-semibold hover:underline cursor-pointer"
                                >
                                  {doc.chunksCount} chunks
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Stepped Pipeline Pill & Actions */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isPipelineActive && (
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px] py-0 px-2 flex items-center gap-1.5 font-medium tabular-nums",
                              stage === "uploading"
                                ? "text-sky-600 dark:text-sky-400 border-sky-500/30 bg-sky-500/10"
                                : stage === "chunking"
                                ? "text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/10"
                                : "text-primary border-primary/30 bg-primary/10"
                            )}
                          >
                            <Loader2 className="h-3 w-3 animate-spin" />
                            <span>{stageInfo.label}</span>
                            <span className="text-[9px] font-mono opacity-75 hidden sm:inline">
                              {stageInfo.stepIndex}/4
                            </span>
                          </Badge>
                        )}

                        {stage === "ready" && (
                          <Badge
                            variant="outline"
                            className="text-[10px] py-0 px-2 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10 flex items-center gap-1 font-medium"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Ready</span>
                          </Badge>
                        )}

                        {stage === "failed" && (
                          <Badge
                            variant="outline"
                            className="text-[10px] py-0 px-2 text-rose-600 dark:text-rose-400 border-rose-500/30 bg-rose-500/10 flex items-center gap-1 font-medium"
                          >
                            <AlertTriangle className="h-3 w-3" />
                            <span>Failed</span>
                          </Badge>
                        )}

                        {/* View Document Chunks Button */}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                              onClick={() =>
                                setViewerTarget({
                                  id: doc.id,
                                  fileName: doc.fileName,
                                })
                              }
                              disabled={doc.status === "UPLOADING"}
                              aria-label={`View Document Chunks for ${doc.fileName}`}
                            >
                              <Layers className="h-3.5 w-3.5" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">
                            View Document Chunks
                          </TooltipContent>
                        </Tooltip>

                        {/* 2-Step Inline Delete Slide */}
                        {isConfirming ? (
                          <div
                            className={cn(
                              "flex items-center gap-1 transition-[transform,opacity] duration-[180ms] starting:opacity-0 starting:translate-x-2 motion-reduce:starting:translate-x-0 motion-reduce:transition-none",
                              EASE_OUT
                            )}
                          >
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="h-6 px-2 text-[10px] font-semibold cursor-pointer"
                              onClick={() => void handleDelete(doc.id)}
                              disabled={isDeleting}
                            >
                              {isDeleting ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                "Delete?"
                              )}
                            </Button>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-6 w-6 text-muted-foreground hover:text-foreground cursor-pointer"
                                  onClick={() => setDeleteConfirmId(null)}
                                  aria-label="Cancel deletion"
                                >
                                  <X className="h-3 w-3" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent side="top">Cancel</TooltipContent>
                            </Tooltip>
                          </div>
                        ) : (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                                onClick={() => setDeleteConfirmId(doc.id)}
                                disabled={
                                  isDeleting || doc.status === "UPLOADING"
                                }
                                aria-label={`Delete ${doc.fileName}`}
                              >
                                {isDeleting ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="top">
                              Delete Document & vector chunks
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                    </div>

                    {/* GPU scaleX Pipeline Progress Bar during active ingestion */}
                    {isPipelineActive && (
                      <div
                        className="h-[2px] w-full bg-muted overflow-hidden"
                        aria-hidden="true"
                      >
                        <div
                          className={cn(
                            "h-full w-full origin-left transition-transform duration-300 motion-reduce:transition-none",
                            EASE_OUT,
                            stage === "uploading"
                              ? "bg-sky-500"
                              : stage === "chunking"
                              ? "bg-amber-500"
                              : "bg-primary"
                          )}
                          style={{
                            transform: `scaleX(${stageInfo.progress})`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>

      <DocumentChunkViewerDialog
        open={!!viewerTarget}
        onOpenChange={(open) => {
          if (!open) setViewerTarget(null);
        }}
        workspaceId={workspaceId}
        documentId={viewerTarget?.id}
        fileName={viewerTarget?.fileName}
      />
    </Card>
  );
}
