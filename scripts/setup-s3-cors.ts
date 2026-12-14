/**
 * Applies the required CORS policy to the S3 bucket so browsers can
 * PUT files directly via presigned URLs.
 *
 * Usage:
 *   npx tsx scripts/setup-s3-cors.ts
 */

import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

import {
  PutBucketCorsCommand,
  GetBucketCorsCommand,
} from "@aws-sdk/client-s3";
import { createS3Client } from "../src/lib/storage-client";

const bucket = process.env.S3_BUCKET;
const region = process.env.S3_REGION;

if (!bucket || !region) {
  console.error("❌  S3_BUCKET and S3_REGION must be set in .env.local (Cloudflare R2: S3_REGION=auto)");
  process.exit(1);
}

const s3 = createS3Client();

const corsConfig = {
  CORSRules: [
    {
      // Allow direct browser uploads from any origin in dev; restrict in prod
      // by replacing "*" with your production domain.
      AllowedOrigins: [
        "http://localhost:3000",
        "http://localhost:3001",
        ...(process.env.NEXTAUTH_URL ? [new URL(process.env.NEXTAUTH_URL).origin] : []),
        "*",
      ],
      AllowedMethods: ["PUT", "GET", "HEAD"],
      AllowedHeaders: ["*"],
      ExposeHeaders: ["ETag"],
      MaxAgeSeconds: 3600,
    },
  ],
};

async function main() {
  console.log(`Applying CORS policy to bucket: ${bucket} (${region})`);

  await s3.send(
    new PutBucketCorsCommand({
      Bucket: bucket,
      CORSConfiguration: corsConfig,
    })
  );

  console.log("✅  CORS policy applied successfully.");

  // Verify
  const { CORSRules } = await s3.send(
    new GetBucketCorsCommand({ Bucket: bucket })
  );
  console.log("\nCurrent CORS rules:");
  console.log(JSON.stringify(CORSRules, null, 2));
}

main().catch((err) => {
  console.error("❌  Failed to apply CORS:", err.message);
  process.exit(1);
});
