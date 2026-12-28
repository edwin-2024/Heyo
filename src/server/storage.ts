import path from "node:path";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const S3_ENDPOINT = (
  process.env.AWS_ENDPOINT_URL_S3 ||
  process.env.NEXT_PUBLIC_AWS_ENDPOINT_URL_S3 ||
  ""
).replace(/\/+$/, "");

const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";

if (
  !S3_ENDPOINT &&
  process.env.NODE_ENV === "production" &&
  !isBuildPhase
) {
  console.warn("[Storage] AWS_ENDPOINT_URL_S3 is not configured.");
}

export const s3 = new S3Client({
  endpoint: S3_ENDPOINT || undefined,
  region: process.env.AWS_REGION || "ap-southeast-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
  },
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});

function assertStorageConfigured(): string {
  if (!S3_ENDPOINT) {
    throw new Error("Object storage endpoint is not configured (AWS_ENDPOINT_URL_S3).");
  }
  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
    throw new Error("Object storage credentials are not configured.");
  }
  return S3_ENDPOINT;
}

const AVATAR_EXTENSION_MAP: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};
const MAX_AVATAR_FILE_SIZE = 2 * 1024 * 1024; // 2MB

export async function getPresignedAvatarUploadUrl({
  workspaceId,
  contentType,
  fileSize,
}: {
  workspaceId: string;
  contentType: string;
  fileSize: number;
}) {
  const endpoint = assertStorageConfigured();
  const extension = AVATAR_EXTENSION_MAP[contentType];
  if (!extension) {
    throw new Error(
      `Invalid content type. Allowed types are: ${Object.keys(AVATAR_EXTENSION_MAP).join(", ")}`
    );
  }

  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_AVATAR_FILE_SIZE) {
    throw new Error("File size must be between 1 byte and 2MB.");
  }

  const safeWorkspaceId = workspaceId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const objectKey = `avatars/${safeWorkspaceId}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
  const bucketName = "user-profile-images";

  const putCommand = new PutObjectCommand({
    Bucket: bucketName,
    Key: objectKey,
    ContentType: contentType,
    ContentLength: fileSize,
  });

  const uploadUrl = await getSignedUrl(s3, putCommand, { expiresIn: 300 });
  const publicUrl = `${endpoint}/${bucketName}/${objectKey}`;

  return { uploadUrl, publicUrl, objectKey };
}

const ALLOWED_DOCUMENT_EXTENSIONS = [".pdf", ".md", ".txt"];
const ALLOWED_DOCUMENT_MIME_BY_EXT: Record<string, readonly string[]> = {
  ".pdf": ["application/pdf"],
  ".md": ["text/markdown", "text/x-markdown", "text/plain"],
  ".txt": ["text/plain"],
};
const MAX_DOCUMENT_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export function sanitizeStorageFileName(fileName: string): string {
  const baseName = path.basename(fileName);
  const sanitized = baseName.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  return sanitized || "document";
}

export function isAllowedDocumentType(fileName: string, contentType: string): boolean {
  const safeFileName = sanitizeStorageFileName(fileName);
  const lastDot = safeFileName.lastIndexOf(".");
  const ext = lastDot >= 0 ? safeFileName.slice(lastDot).toLowerCase() : "";
  if (!Object.hasOwn(ALLOWED_DOCUMENT_MIME_BY_EXT, ext)) {
    return false;
  }
  return ALLOWED_DOCUMENT_MIME_BY_EXT[ext].includes(contentType);
}

export async function getPresignedDocumentUploadUrl({
  workspaceId,
  fileName,
  contentType,
  fileSize,
}: {
  workspaceId: string;
  fileName: string;
  contentType: string;
  fileSize: number;
}) {
  assertStorageConfigured();

  const safeFileName = sanitizeStorageFileName(fileName);
  if (!isAllowedDocumentType(safeFileName, contentType)) {
    throw new Error(
      `Invalid document type. Allowed extensions: ${ALLOWED_DOCUMENT_EXTENSIONS.join(", ")}`
    );
  }

  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_DOCUMENT_FILE_SIZE) {
    throw new Error("File size must be between 1 byte and 10MB.");
  }

  const safeWorkspaceId = workspaceId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const objectKey = `documents/${safeWorkspaceId}/${Date.now()}-${crypto.randomUUID()}-${safeFileName}`;
  const bucketName = "uploads";

  const putCommand = new PutObjectCommand({
    Bucket: bucketName,
    Key: objectKey,
    ContentType: contentType,
    ContentLength: fileSize,
  });

  const uploadUrl = await getSignedUrl(s3, putCommand, { expiresIn: 300 });

  return { uploadUrl, objectKey };
}

export async function getDocumentBuffer(objectKey: string): Promise<Buffer> {
  assertStorageConfigured();

  const getCommand = new GetObjectCommand({
    Bucket: "uploads",
    Key: objectKey,
  });

  const response = await s3.send(getCommand);
  if (!response.Body) {
    throw new Error(`Object body is empty for key: ${objectKey}`);
  }

  const byteArray = await response.Body.transformToByteArray();
  return Buffer.from(byteArray);
}

export async function deleteDocumentObject(objectKey: string): Promise<void> {
  assertStorageConfigured();

  const deleteCommand = new DeleteObjectCommand({
    Bucket: "uploads",
    Key: objectKey,
  });

  await s3.send(deleteCommand);
}
