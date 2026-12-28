import { z } from "zod";
import { ORPCError } from "@orpc/server";
import { pub } from "@/server/orpc";
import { prisma } from "@/server/db";
import { requireWorkspaceOwner } from "@/server/auth-helpers";
import {
  getPresignedDocumentUploadUrl,
  deleteDocumentObject,
  isAllowedDocumentType,
  sanitizeStorageFileName,
} from "@/server/storage";
import { ingestDocument } from "@/server/services/ingestion";

const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024;

export const documentRouter = {
  getUploadUrl: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
        fileName: z.string().min(1).max(255),
        contentType: z.string().min(1).max(120),
        fileSize: z
          .number()
          .int()
          .positive()
          .max(MAX_DOCUMENT_SIZE_BYTES, "File size exceeds 10MB limit."),
      })
    )
    .handler(async ({ input }) => {
      const { workspaceId, fileName, contentType, fileSize } = input;
      await requireWorkspaceOwner(workspaceId);

      const safeName = sanitizeStorageFileName(fileName);
      if (!isAllowedDocumentType(safeName, contentType)) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Invalid document type. Allowed formats: .pdf, .md, .txt.",
        });
      }

      const { uploadUrl, objectKey } = await getPresignedDocumentUploadUrl({
        workspaceId,
        fileName,
        contentType,
        fileSize,
      });

      const doc = await prisma.document.create({
        data: {
          workspaceId,
          fileName,
          storagePath: objectKey,
          fileSize,
          contentType,
          status: "UPLOADING",
          chunksCount: 0,
        },
      });

      return {
        documentId: doc.id,
        uploadUrl,
        storagePath: objectKey,
      };
    }),

  ingest: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
        documentId: z.string().min(1),
      })
    )
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      const result = await ingestDocument({
        workspaceId: input.workspaceId,
        documentId: input.documentId,
      });

      return {
        success: result.success,
        chunksCount: result.chunksCount,
      };
    }),

  listDocuments: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
      })
    )
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      return prisma.document.findMany({
        where: { workspaceId: input.workspaceId },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: {
          id: true,
          workspaceId: true,
          fileName: true,
          fileSize: true,
          contentType: true,
          status: true,
          chunksCount: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    }),

  deleteDocument: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
        documentId: z.string().min(1),
      })
    )
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      const doc = await prisma.document.findUnique({
        where: { id: input.documentId },
      });

      if (!doc || doc.workspaceId !== input.workspaceId) {
        throw new ORPCError("NOT_FOUND", { message: "Document not found" });
      }

      try {
        await deleteDocumentObject(doc.storagePath);
      } catch (error) {
        console.warn(`Failed to delete storage object for ${doc.storagePath}:`, error);
      }

      await prisma.document.delete({
        where: { id: input.documentId },
      });

      return { success: true };
    }),

  getDocumentChunks: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
        documentId: z.string().min(1).optional(),
        fileName: z.string().min(1).optional(),
      })
    )
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      let doc = null;
      if (input.documentId) {
        doc = await prisma.document.findUnique({
          where: { id: input.documentId },
        });
      } else if (input.fileName) {
        doc = await prisma.document.findFirst({
          where: { workspaceId: input.workspaceId, fileName: input.fileName },
          orderBy: { createdAt: "desc" },
        });
      }

      if (!doc || doc.workspaceId !== input.workspaceId) {
        throw new ORPCError("NOT_FOUND", { message: "Document not found" });
      }

      const chunks = await prisma.documentChunk.findMany({
        where: {
          workspaceId: input.workspaceId,
          documentId: doc.id,
        },
        select: {
          id: true,
          chunkIndex: true,
          content: true,
          tokenCount: true,
          createdAt: true,
        },
        orderBy: {
          chunkIndex: "asc",
        },
      });

      return {
        document: {
          id: doc.id,
          fileName: doc.fileName,
          fileSize: doc.fileSize,
          contentType: doc.contentType,
          status: doc.status,
          chunksCount: doc.chunksCount,
          createdAt: doc.createdAt,
        },
        chunks,
      };
    }),
};
