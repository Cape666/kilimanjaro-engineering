
import { LogLevel, WorkerMailer } from "worker-mailer";

const MAILBOX = "info@kilimanjaroengineering.com";
const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

const enquiryTypes = new Set([
  "Electrical",
  "Mechanical",
  "Equipment",
  "Spare Parts",
  "Maintenance",
  "Technical Sales",
  "Manufacturer Partnership",
  "Other",
]);

const attachmentMimeTypes: Record<string, ReadonlySet<string>> = {
  pdf: new Set(["application/pdf"]),
  jpg: new Set(["image/jpeg"]),
  jpeg: new Set(["image/jpeg"]),
  png: new Set(["image/png"]),
  doc: new Set(["application/msword"]),
  docx: new Set(["application/vnd.openxmlformats-officedocument.wordprocessingml.document"]),
  xls: new Set(["application/vnd.ms-excel"]),
  xlsx: new Set(["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]),
  csv: new Set(["text/csv", "application/csv", "application/vnd.ms-excel", "text/plain"]),
};

const allowedAttachmentExtensions = Object.keys(attachmentMimeTypes).join(", ").toUpperCase();

class RequestBodyTooLargeError extends Error {}

type RequestQuoteFields = {
  name: string;
  company: string;
  country: string;
  email: string;
  phone: string;
  enquiryType: string;
  message: string;
};

type WorkerEnvironment = {
  SPACEMAIL_PASSWORD?: unknown;
};

type AttachmentValidation = { valid: true; bytes: Uint8Array } | { valid: false; error: string };

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

async function parseBoundedFormData(request: Request): Promise<FormData> {
  if (!request.body) throw new Error("Request body is empty.");

  const reader = request.body.getReader();
  let bytesRead = 0;
  let exceededLimit = false;

  const boundedBody = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          reader.releaseLock();
          controller.close();
          return;
        }

        bytesRead += value.byteLength;
        if (bytesRead > MAX_REQUEST_BYTES) {
          exceededLimit = true;
          await reader.cancel().catch(() => undefined);
          controller.error(new RequestBodyTooLargeError());
          return;
        }

        controller.enqueue(value);
      } catch (error) {
        controller.error(error);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });

  try {
    return await new Response(boundedBody, {
      headers: { "content-type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch (error) {
    if (exceededLimit) throw new RequestBodyTooLargeError();
    throw error;
  }
}

function readField(form: FormData, name: keyof RequestQuoteFields): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }

  return btoa(binary);
}

function hasPrefix(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

function hasZipEntries(bytes: Uint8Array, requiredEntries: string[]): boolean {
  if (bytes.length < 22 || !hasPrefix(bytes, [0x50, 0x4b, 0x03, 0x04])) return false;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minimumEndRecordOffset = Math.max(0, bytes.length - 65_557);
  let endRecordOffset = -1;

  for (let offset = bytes.length - 22; offset >= minimumEndRecordOffset; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      endRecordOffset = offset;
      break;
    }
  }

  if (endRecordOffset < 0) return false;

  const entryCount = view.getUint16(endRecordOffset + 10, true);
  const directoryOffset = view.getUint32(endRecordOffset + 16, true);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const foundEntries = new Set<string>();
  let offset = directoryOffset;

  try {
    for (let index = 0; index < entryCount; index += 1) {
      if (offset + 46 > endRecordOffset || view.getUint32(offset, true) !== 0x02014b50) {
        return false;
      }

      const nameLength = view.getUint16(offset + 28, true);
      const extraLength = view.getUint16(offset + 30, true);
      const commentLength = view.getUint16(offset + 32, true);
      const nameStart = offset + 46;
      const nameEnd = nameStart + nameLength;
      const nextEntryOffset = nameEnd + extraLength + commentLength;

      if (nextEntryOffset > endRecordOffset) return false;
      foundEntries.add(decoder.decode(bytes.subarray(nameStart, nameEnd)));
      offset = nextEntryOffset;
    }
  } catch {
    return false;
  }

  return requiredEntries.every((entry) => foundEntries.has(entry));
}

function isTextAttachment(bytes: Uint8Array): boolean {
  let text: string;

  try {
    if (hasPrefix(bytes, [0xff, 0xfe])) {
      text = new TextDecoder("utf-16le", { fatal: true }).decode(bytes.subarray(2));
    } else if (hasPrefix(bytes, [0xfe, 0xff])) {
      text = new TextDecoder("utf-16be", { fatal: true }).decode(bytes.subarray(2));
    } else {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    }
  } catch {
    return false;
  }

  return [...text].every((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return (
      codePoint === 0x09 ||
      codePoint === 0x0a ||
      codePoint === 0x0d ||
      (codePoint >= 0x20 && (codePoint < 0x7f || codePoint > 0x9f))
    );
  });
}

async function validateAttachment(file: File): Promise<AttachmentValidation> {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const allowedMimeTypes = attachmentMimeTypes[extension];

  if (!allowedMimeTypes) {
    return {
      valid: false,
      error: `Unsupported attachment type. Allowed formats: ${allowedAttachmentExtensions}.`,
    };
  }

  if (!allowedMimeTypes.has(file.type.trim().toLowerCase())) {
    return { valid: false, error: "The attachment MIME type does not match its file extension." };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  let signatureMatches = false;

  switch (extension) {
    case "pdf":
      signatureMatches = hasPrefix(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]);
      break;
    case "jpg":
    case "jpeg":
      signatureMatches = hasPrefix(bytes, [0xff, 0xd8, 0xff]);
      break;
    case "png":
      signatureMatches = hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      break;
    case "doc":
    case "xls":
      signatureMatches = hasPrefix(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      break;
    case "docx":
      signatureMatches = hasZipEntries(bytes, ["[Content_Types].xml", "word/document.xml"]);
      break;
    case "xlsx":
      signatureMatches = hasZipEntries(bytes, ["[Content_Types].xml", "xl/workbook.xml"]);
      break;
    case "csv":
      signatureMatches = isTextAttachment(bytes);
      break;
  }

  return signatureMatches
    ? { valid: true, bytes }
    : { valid: false, error: "The attachment contents do not match its file type." };
}

function validateFields(fields: RequestQuoteFields): string | null {
  if (
    !fields.name ||
    !fields.company ||
    !fields.country ||
    !fields.email ||
    !fields.phone ||
    !fields.enquiryType ||
    !fields.message
  ) {
    return "Complete all required fields.";
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) {
    return "Enter a valid email address.";
  }
  if (!enquiryTypes.has(fields.enquiryType)) return "Select a valid enquiry type.";

  return null;
}

function classifySmtpFailure(
  error: unknown,
): "timeout" | "authentication" | "connection" | "rejected" | "unknown" {
  const message = error instanceof Error ? error.message.toLowerCase() : "";

  if (message.includes("timeout")) return "timeout";
  if (/auth|login|535/.test(message)) return "authentication";
  if (/connect|socket|tls/.test(message)) return "connection";
  if (/reject|invalid|failed to send|5\d\d/.test(message)) return "rejected";
  return "unknown";
}

function smtpFailureResponse(error: unknown): Response {
  const failure = classifySmtpFailure(error);
  console.error(`Request a Quote SMTP submission failed (${failure}).`);

  const errors = {
    timeout: "The email service timed out. Please try again later.",
    authentication: "The email service could not authenticate. Please try again later.",
    connection: "Could not connect to the email service. Please try again later.",
    rejected: "The email server did not accept your enquiry. Please try again later.",
    unknown: "We could not send your enquiry. Please try again later.",
  };

  return jsonResponse(
    { accepted: false, error: errors[failure] },
    failure === "timeout" ? 504 : 502,
  );
}

export async function handleRequestAQuote(
  request: Request,
  rawEnvironment: unknown,
): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ accepted: false, error: "Method not allowed." }, 405);
  }

  const requestUrl = new URL(request.url);
  const origin = request.headers.get("origin");
  if (!origin || origin !== requestUrl.origin) {
    return jsonResponse({ accepted: false, error: "Request origin is not allowed." }, 403);
  }

  if (!request.headers.get("content-type")?.toLowerCase().includes("multipart/form-data")) {
    return jsonResponse({ accepted: false, error: "Expected a multipart form submission." }, 415);
  }

  const contentLengthHeader = request.headers.get("content-length");
  const contentLength = contentLengthHeader === null ? null : Number(contentLengthHeader);
  if (
    contentLength !== null &&
    Number.isFinite(contentLength) &&
    contentLength > MAX_REQUEST_BYTES
  ) {
    return jsonResponse({ accepted: false, error: "Requests must be 8 MB or smaller." }, 413);
  }

  const environment = rawEnvironment as WorkerEnvironment | null;
  const password = environment?.SPACEMAIL_PASSWORD;
  if (typeof password !== "string" || password.length === 0) {
    console.error("Request a Quote SMTP secret is not configured.");
    return jsonResponse({ accepted: false, error: "Email service is not configured." }, 503);
  }

  let form: FormData;
  try {
    form = await parseBoundedFormData(request);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return jsonResponse({ accepted: false, error: "Requests must be 8 MB or smaller." }, 413);
    }
    return jsonResponse({ accepted: false, error: "Could not read the submitted form." }, 400);
  }

  const fields: RequestQuoteFields = {
    name: readField(form, "name"),
    company: readField(form, "company"),
    country: readField(form, "country"),
    email: readField(form, "email"),
    phone: readField(form, "phone"),
    enquiryType: readField(form, "enquiryType"),
    message: readField(form, "message"),
  };

  const validationError = validateFields(fields);
  if (validationError) return jsonResponse({ accepted: false, error: validationError }, 400);

  const attachmentValue = form.get("attachment");
  if (typeof attachmentValue === "string" && attachmentValue.trim()) {
    return jsonResponse({ accepted: false, error: "The attachment is invalid." }, 400);
  }

  let attachment: { file: File; bytes: Uint8Array } | undefined;
  if (attachmentValue && typeof attachmentValue !== "string" && attachmentValue.size > 0) {
    if (attachmentValue.size > MAX_ATTACHMENT_BYTES) {
      return jsonResponse({ accepted: false, error: "Attachments must be 8 MB or smaller." }, 413);
    }

    const validation = await validateAttachment(attachmentValue);
    if (!validation.valid) {
      return jsonResponse({ accepted: false, error: validation.error }, 400);
    }
    attachment = { file: attachmentValue, bytes: validation.bytes };
  }

  const safeFilename = attachment?.file.name.replace(/[\\/\r\n"]/g, "_").slice(0, 160) || "";

  const text = [
    "========================================",
    "       CONTACT / REQUEST A QUOTE",
    "       KILIMANJARO ENGINEERING",
    "========================================",
    "",
    `Name: ${fields.name}`,
    `Company: ${fields.company}`,
    `Country: ${fields.country}`,
    `Email: ${fields.email}`,
    `Phone / WhatsApp: ${fields.phone}`,
    `Enquiry type: ${fields.enquiryType}`,
    `Message: ${fields.message}`,
    `Attachment: ${safeFilename || "None"}`,
  ].join("\n");

  let mailer: WorkerMailer | undefined;
  try {
    mailer = await WorkerMailer.connect({
      host: "mail.spacemail.com",
      port: 465,
      secure: true,
      startTls: false,
      authType: ["plain", "login"],
      logLevel: LogLevel.NONE,
      credentials: { username: MAILBOX, password },
    });
    await mailer.send({
      from: MAILBOX,
      to: MAILBOX,
      reply: fields.email,
      subject: "New Request for Quote – Kilimanjaro Engineering",
      text,
      ...(attachment
        ? {
            attachments: [
              {
                filename: safeFilename || "attachment",
                content: encodeBase64(attachment.bytes),
                mimeType: attachment.file.type.trim().toLowerCase(),
              },
            ],
          }
        : {}),
    });
  } catch (error) {
    return smtpFailureResponse(error);
  } finally {
    if (mailer) {
      await mailer.close().catch(() => {
        console.error("Request a Quote SMTP connection close failed.");
      });
    }
  }

  return jsonResponse({ accepted: true });
}
