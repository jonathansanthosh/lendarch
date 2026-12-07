/**
 * File types the desk accepts and the mime type each is sent with. Safe to use in the browser.
 * Reading always happens in docintel (Python); no model reads any of these.
 */
export const DOCUMENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  tif: "image/tiff",
  tiff: "image/tiff",
  heic: "image/heic",
  heif: "image/heif",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  zip: "application/zip",
};

/** For file pickers. */
export const ACCEPT = ".pdf,.jpg,.jpeg,.png,.tif,.tiff,.heic,.heif,.docx,.zip";

export function mimeFor(fileName: string): string {
  return DOCUMENT_TYPES[(fileName.split(".").pop() ?? "").toLowerCase()] ?? "application/octet-stream";
}
