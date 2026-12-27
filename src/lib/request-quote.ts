
import { LogLevel, WorkerMailer } from "worker-mailer";

const MAILBOX = "info@kilimanjaroengineering.com";
const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

const industries = new Set([
  "Mining",
  "Manufacturing",
  "Water & Wastewater",
  "Agriculture",
  "Energy",
  "Food & Beverage",
  "Marine",
  "Industrial Infrastructure",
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

type QuoteFields = {
  name: string;
  company: string;
  country: string;
  email: string;
  phone: string;
  quantity: string;
  deliveryLocation: string;
  requiredDate: string;
  industry: string;
  equipment: string;
  preferredBrand: string;
  details: string;
};

type WorkerEnvironment = {
  SPACEMAIL_PASSWORD?: unknown;
};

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

function readField(form: FormData, name: keyof QuoteFields): string {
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

async function validateAttachment(file: File): Promise<string | null> {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const allowedMimeTypes = attachmentMimeTypes[extension];

  if (!allowedMimeTypes) {
    return `Unsupported attachment type. Allowed formats: ${allowedAttachmentExtensions}.`;
  }

  if (!allowedMimeTypes.has(file.type.trim().toLowerCase())) {
    return "The attachment MIME type does not match its file extension.";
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

  return signatureMatches ? null : "The attachment contents do not match its file type.";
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

function validateFields(fields: QuoteFields): string | null {
  const required = [
    fields.name,
    fields.company,
    fields.country,
    fields.email,
    fields.phone,
    fields.deliveryLocation,
    fields.industry,
    fields.equipment,
  ];

  if (required.some((value) => !value)) return "Complete all required fields.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) {
    return "Enter a valid email address.";
  }
  if (!industries.has(fields.industry)) return "Select a valid industry.";
  if (fields.requiredDate && !/^\d{4}-\d{2}-\d{2}$/.test(fields.requiredDate)) {
    return "Enter a valid required date.";
  }

  const limits: Record<keyof QuoteFields, number> = {
    name: 120,
    company: 200,
    country: 120,
    email: 254,
    phone: 80,
    quantity: 120,
    deliveryLocation: 240,
    requiredDate: 10,
    industry: 80,
    equipment: 300,
    preferredBrand: 200,
    details: 5000,
  };

  if (
    Object.entries(fields).some(([name, value]) => value.length > limits[name as keyof QuoteFields])
  ) {
    return "One or more fields exceed the allowed length.";
  }

  return null;
}

export async function handleRequestQuote(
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
    console.error("Request quote SMTP secret is not configured.");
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

  const fields: QuoteFields = {
    name: readField(form, "name"),
    company: readField(form, "company"),
    country: readField(form, "country"),
    email: readField(form, "email"),
    phone: readField(form, "phone"),
    quantity: readField(form, "quantity"),
    deliveryLocation: readField(form, "deliveryLocation"),
    requiredDate: readField(form, "requiredDate"),
    industry: readField(form, "industry"),
    equipment: readField(form, "equipment"),
    preferredBrand: readField(form, "preferredBrand"),
    details: readField(form, "details"),
  };

  const validationError = validateFields(fields);
  if (validationError) {
    return jsonResponse({ accepted: false, error: validationError }, 400);
  }

  const attachmentValue = form.get("attachment");
  if (typeof attachmentValue === "string" && attachmentValue.trim()) {
    return jsonResponse({ accepted: false, error: "The attachment is invalid." }, 400);
  }

  let attachment: File | undefined;
  if (attachmentValue && typeof attachmentValue !== "string" && attachmentValue.size > 0) {
    if (attachmentValue.size > MAX_ATTACHMENT_BYTES) {
      return jsonResponse({ accepted: false, error: "Attachments must be 8 MB or smaller." }, 413);
    }
    attachment = attachmentValue;
  }

  if (attachment) {
    const attachmentError = await validateAttachment(attachment);
    if (attachmentError) return jsonResponse({ accepted: false, error: attachmentError }, 400);
  }

  const text = [
    "========================================",
    "       EQUIPMENT & SOURCING REQUEST",
    "       KILIMANJARO ENGINEERING",
    "========================================",
    "",
    `Name: ${fields.name}`,
    `Company: ${fields.company}`,
    `Country: ${fields.country}`,
    `Email: ${fields.email}`,
    `Phone / WhatsApp: ${fields.phone}`,
    `Quantity: ${fields.quantity || "Not provided"}`,
    `Delivery location: ${fields.deliveryLocation}`,
    `Required date: ${fields.requiredDate || "Not provided"}`,
    `Industry: ${fields.industry}`,
    `Equipment / Service Required: ${fields.equipment}`,
    `Preferred manufacturer / brand: ${fields.preferredBrand || "Not provided"}`,
    `Specification / details: ${fields.details || "Not provided"}`,
    `Attachment: ${attachment ? attachment.name : "None"}`,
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
      subject: "New Equipment & Technical Enquiry – Kilimanjaro Engineering",
      text,
      ...(attachment
        ? {
            attachments: [
              {
                filename: attachment.name.replace(/[\\/\r\n"]/g, "_").slice(0, 160) || "attachment",
                content: encodeBase64(new Uint8Array(await attachment.arrayBuffer())),
                mimeType: /^[\w.+-]+\/[\w.+-]+$/.test(attachment.type)
                  ? attachment.type
                  : "application/octet-stream",
              },
            ],
          }
        : {}),
    });
  } catch (error) {
    const failure = classifySmtpFailure(error);
    console.error(`Request quote SMTP submission failed (${failure}).`);
    return jsonResponse(
      {
        accepted: false,
        error: "Spacemail could not accept your request. Please try again later.",
      },
      failure === "timeout" ? 504 : 502,
    );
  } finally {
    if (mailer) {
      await mailer.close().catch(() => {
        console.error("Request quote SMTP connection close failed.");
      });
    }
  }

  return jsonResponse({ accepted: true });
}
