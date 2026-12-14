import os
import io
import threading

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError


# Only send checksums when the API requires them (newer botocore adds them by
# default, which S3-compatible stores such as R2 may reject).
S3_CONFIG = Config(request_checksum_calculation="when_required", response_checksum_validation="when_required")


_client = None
_client_lock = threading.Lock()


def get_s3_client():
    """
    One shared client per process. Requests run in worker threads: a boto3
    client is safe to share between threads, but creating clients concurrently
    from the default session is not, so it is built once under a lock.
    """
    global _client
    if _client is None:
        with _client_lock:
            if _client is None:
                _client = boto3.session.Session().client(
                    "s3",
                    region_name=os.environ.get("S3_REGION", "auto"),
                    endpoint_url=os.environ.get("S3_ENDPOINT") or None,  # e.g. Cloudflare R2
                    config=S3_CONFIG,
                    aws_access_key_id=os.environ["S3_ACCESS_KEY_ID"],
                    aws_secret_access_key=os.environ["S3_SECRET_ACCESS_KEY"],
                )
    return _client


def download_image_bytes(s3_key: str, bucket: str | None = None) -> bytes:
    """Download an image from S3 and return its raw bytes."""
    client = get_s3_client()
    bucket = bucket or os.environ["S3_BUCKET"]
    try:
        response = client.get_object(Bucket=bucket, Key=s3_key)
        return response["Body"].read()
    except ClientError as e:
        code = e.response["Error"]["Code"]
        if code == "NoSuchKey":
            raise FileNotFoundError(f"S3 key not found: {s3_key}") from e
        raise


def upload_image_bytes(
    data: bytes,
    s3_key: str,
    content_type: str = "image/jpeg",
    bucket: str | None = None,
) -> None:
    """Upload raw bytes to S3 without writing to disk."""
    client = get_s3_client()
    bucket = bucket or os.environ["S3_BUCKET"]
    client.put_object(
        Bucket=bucket,
        Key=s3_key,
        Body=data,
        ContentType=content_type,
    )


def download_image_to_buffer(s3_key: str, bucket: str | None = None) -> io.BytesIO:
    """Download an image from S3 into an in-memory buffer."""
    data = download_image_bytes(s3_key, bucket=bucket)
    buf = io.BytesIO(data)
    buf.seek(0)
    return buf
