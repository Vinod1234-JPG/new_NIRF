export interface EvidenceDocument {
  id: string;
  submissionId: string;
  recordId?: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  storagePath: string;
  uploadedBy: string;
  uploadedAt: string;
  verified: boolean;
}

export class EvidenceService {
  private static readonly MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
  private static readonly ALLOWED_MIME_TYPES = [
    "application/pdf",
    "application/zip",
    "application/x-zip-compressed",
    "image/jpeg",
    "image/png",
  ];

  static validateEvidenceFile(fileName: string, sizeBytes: number, mimeType: string): {
    isValid: boolean;
    error?: string;
  } {
    if (sizeBytes <= 0) {
      return { isValid: false, error: "File cannot be empty." };
    }

    if (sizeBytes > this.MAX_FILE_SIZE) {
      return { isValid: false, error: "File exceeds maximum size limit of 50MB." };
    }

    if (!this.ALLOWED_MIME_TYPES.includes(mimeType)) {
      return {
        isValid: false,
        error: "Invalid file type. Only PDF, ZIP, PNG, and JPEG documents are accepted as supporting evidence.",
      };
    }

    return { isValid: true };
  }

  static createStoragePath(cycleId: string, departmentCode: string, fileName: string): string {
    const timestamp = Date.now();
    const sanitizedName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    return `${cycleId}/${departmentCode}/${timestamp}_${sanitizedName}`;
  }
}
