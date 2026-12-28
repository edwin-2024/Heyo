-- Composite indexes and unique constraint for query performance and idempotent ingestion.
-- Directory name shortened from `20261228060000_add_composite_indexes` to avoid Windows MAX_PATH limits.

CREATE INDEX IF NOT EXISTS "conversations_workspace_id_updated_at_idx"
  ON "conversations" ("workspace_id", "updated_at" DESC);

CREATE INDEX IF NOT EXISTS "messages_conversation_id_created_at_idx"
  ON "messages" ("conversation_id", "created_at");

CREATE INDEX IF NOT EXISTS "Document_workspaceId_createdAt_idx"
  ON "Document" ("workspaceId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "Document_storagePath_idx"
  ON "Document" ("storagePath");

CREATE UNIQUE INDEX IF NOT EXISTS "DocumentChunk_documentId_chunkIndex_key"
  ON "DocumentChunk" ("documentId", "chunkIndex");
