import { S3Client } from "@aws-sdk/client-s3";
import { createHash, createHmac } from "crypto";

/**
 * Object storage settings. Works with AWS S3 and any S3-compatible store
 * (Cloudflare R2, MinIO, Garage, …).
 *
 *   S3_ENDPOINT           e.g. https://<account-id>.r2.cloudflarestorage.com (unset = AWS S3)
 *   S3_FORCE_PATH_STYLE   "true" → https://endpoint/bucket/key instead of https://bucket.endpoint/key
 *   AWS_REGION            "auto" for R2
 *   AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_S3_BUCKET_NAME
 */
function storageConfig() {
  return {
    region: process.env.AWS_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
    accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "",
    bucket: process.env.AWS_S3_BUCKET_NAME ?? "",
  };
}

/** The one place the app builds an S3 client. */
export function createS3Client(): S3Client {
  const c = storageConfig();
  return new S3Client({
    region: c.region,
    endpoint: c.endpoint,
    forcePathStyle: c.forcePathStyle,
    credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
    // SDK >= 3.729 adds CRC32 checksums by default. In presigned PUT/UploadPart URLs that
    // checksum is of an *empty* body, so browser uploads fail; R2 also rejects some of them.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

/** RFC 3986 encoding as SigV4 expects (encodeURIComponent leaves !'()* alone). */
function rfc3986(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

/**
 * Presigned GET URL (AWS SigV4, query-string auth), computed synchronously so it
 * can stand in for CloudFront signing without changing callers. Returns null
 * when storage credentials or the bucket are not configured.
 */
export function presignGetUrlSync(key: string, expiresSeconds = 3600, now = new Date()): string | null {
  const c = storageConfig();
  if (!c.accessKeyId || !c.secretAccessKey || !c.bucket) return null;

  const encodedKey = key.split("/").map(rfc3986).join("/");
  let protocol = "https:";
  let host: string;
  let path: string;
  if (c.endpoint) {
    const ep = new URL(c.endpoint);
    protocol = ep.protocol;
    if (c.forcePathStyle) {
      host = ep.host;
      path = `/${c.bucket}/${encodedKey}`;
    } else {
      host = `${c.bucket}.${ep.host}`;
      path = `/${encodedKey}`;
    }
  } else {
    host = `${c.bucket}.s3.${c.region}.amazonaws.com`;
    path = `/${encodedKey}`;
  }

  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); // YYYYMMDDTHHMMSSZ
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${c.region}/s3/aws4_request`;

  const params: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${c.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": "host",
  };
  const query = Object.keys(params)
    .sort()
    .map((k) => `${rfc3986(k)}=${rfc3986(params[k])}`)
    .join("&");

  const canonicalRequest = ["GET", path, query, `host:${host}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    createHash("sha256").update(canonicalRequest, "utf8").digest("hex"),
  ].join("\n");

  const kDate = hmac(`AWS4${c.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, c.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  return `${protocol}//${host}${path}?${query}&X-Amz-Signature=${signature}`;
}
