import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const r2 = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
  },
});

// contentLength is signed into the URL (X-Amz-SignedHeaders includes
// content-length), so R2 rejects a PUT whose body differs from it. A
// presigned PUT has no size range, and R2 doesn't support presigned POST
// with content-length-range, so the exact size is the only lever: callers
// must pass the byte length of the body they will actually send.
export async function getUploadUrl(
  key: string,
  contentType: string,
  contentLength: number
): Promise<{ signedUrl: string; publicUrl: string }> {
  if (!process.env.R2_ACCOUNT_ID || !process.env.R2_BUCKET_NAME || !process.env.R2_PUBLIC_URL) {
    throw new Error("R2 environment variables are not configured");
  }

  const command = new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME!,
    Key: key,
    ContentType: contentType,
    ContentLength: contentLength,
  });

  const signedUrl = await getSignedUrl(r2, command, { expiresIn: 300 });
  const publicUrl = `${process.env.R2_PUBLIC_URL}/${key}`;

  return { signedUrl, publicUrl };
}
