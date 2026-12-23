#!/bin/sh
set -eu

MINIO_HOST_URL="http://${MINIO_ENDPOINT:-minio}:9000"
BUCKET_NAME="${MINIO_BUCKET:-alpr-evidence}"
RETENTION_DAYS="${MINIO_SESSIONS_RETENTION_DAYS:-45}"

echo "[minio-init] Connecting to MinIO at ${MINIO_HOST_URL}..."
mc alias set local "${MINIO_HOST_URL}" "${MINIO_ROOT_USER}" "${MINIO_ROOT_PASSWORD}"

echo "[minio-init] Ensuring bucket '${BUCKET_NAME}' exists..."
mc mb --ignore-existing "local/${BUCKET_NAME}"

# Khởi tạo cấu trúc thư mục prefix chuẩn (sessions/, incidents/, feedback/)
printf 'keep' | mc pipe "local/${BUCKET_NAME}/sessions/.keep" >/dev/null 2>&1 || true
printf 'keep' | mc pipe "local/${BUCKET_NAME}/incidents/.keep" >/dev/null 2>&1 || true
printf 'keep' | mc pipe "local/${BUCKET_NAME}/feedback/.keep" >/dev/null 2>&1 || true

# Thiết lập chính sách Lifecycle:
# - Tự động xóa ảnh phiên đỗ thường trong prefix sessions/ sau RETENTION_DAYS (mặc định 45 ngày)
# - Giữ nguyên ảnh bằng chứng sự cố (incidents/) và ảnh mẫu sửa tay retrain (feedback/)
cat <<EOF > /tmp/lifecycle.json
{
  "Rules": [
    {
      "ID": "expire-session-images-after-${RETENTION_DAYS}-days",
      "Status": "Enabled",
      "Filter": {
        "Prefix": "sessions/"
      },
      "Expiration": {
        "Days": ${RETENTION_DAYS}
      }
    }
  ]
}
EOF

echo "[minio-init] Importing Lifecycle policy (sessions/ -> ${RETENTION_DAYS} days)..."
mc ilm import "local/${BUCKET_NAME}" < /tmp/lifecycle.json
mc ilm rule ls "local/${BUCKET_NAME}"

echo "[minio-init] Bucket '${BUCKET_NAME}' and Lifecycle configured successfully."
