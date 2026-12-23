import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Client as MinioClient, CopyConditions } from 'minio';
import { Readable } from 'stream';
import { OBJECT_KEY_REGEX } from '../common/plate.util';

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private client: MinioClient | null = null;

  readonly bucket = process.env.MINIO_BUCKET || 'alpr-evidence';

  private getClient(): MinioClient {
    if (!this.client) {
      const endPoint = (process.env.MINIO_ENDPOINT || 'localhost').split(':')[0];
      const port = Number(process.env.MINIO_PORT || process.env.MINIO_API_PORT || 9000);
      const useSSL = (process.env.MINIO_USE_SSL || 'false').toLowerCase() === 'true';
      const accessKey =
        process.env.MINIO_ACCESS_KEY || process.env.MINIO_ROOT_USER || 'minio_admin';
      const secretKey =
        process.env.MINIO_SECRET_KEY ||
        process.env.MINIO_ROOT_PASSWORD ||
        'minio_secret_password';

      this.client = new MinioClient({
        endPoint,
        port,
        useSSL,
        accessKey,
        secretKey,
      });
    }
    return this.client;
  }

  /**
   * Trả về đường dẫn proxy tương đối qua Backend (/api/v1/storage/...) để cả máy tính trực cổng
   * lẫn điện thoại bảo vệ qua mạng Wi-Fi LAN đều tải được ảnh (không bao giờ trả http://minio:9000/...).
   */
  toPublicUrl(objectKey: string | null | undefined): string | null {
    if (!objectKey) {
      return null;
    }
    return `/api/v1/storage/${objectKey.replace(/^\/+/, '')}`;
  }

  validateObjectKey(objectKey: string): string {
    const clean = (objectKey || '').replace(/^\/+/, '');
    if (!OBJECT_KEY_REGEX.test(clean) || clean.includes('..')) {
      throw new BadRequestException({
        code: 'INVALID_OBJECT_KEY',
        message: `Object key không hợp lệ theo chuẩn lưu trữ: ${objectKey}`,
      });
    }
    return clean;
  }

  async putObject(
    objectKey: string,
    buffer: Buffer,
    contentType = 'image/jpeg',
  ): Promise<string> {
    const cleanKey = this.validateObjectKey(objectKey);
    await this.getClient().putObject(
      this.bucket,
      cleanKey,
      buffer,
      buffer.length,
      { 'Content-Type': contentType },
    );
    return cleanKey;
  }

  async getObjectStream(objectKey: string): Promise<Readable> {
    const cleanKey = this.validateObjectKey(objectKey);
    return this.getClient().getObject(this.bucket, cleanKey);
  }

  /**
   * Copy ảnh crop từ prefix sessions/ sang feedback/ khi nhân viên sửa biển số tay (PATCH /sessions/:id/correct-plate)
   * để chính sách MinIO Lifecycle 45 ngày trên sessions/ không xóa mất mẫu huấn luyện Human-in-the-loop.
   */
  async copyToFeedbackPrefix(
    sourceCropKey: string,
    sessionId: string,
  ): Promise<string> {
    const cleanSource = this.validateObjectKey(sourceCropKey);
    if (cleanSource.startsWith('feedback/')) {
      return cleanSource;
    }
    const dateStr = new Date().toISOString().slice(0, 10);
    const safeSession = sessionId.replace(/[^a-zA-Z0-9-]/g, '');
    const ext = cleanSource.endsWith('.png') ? 'png' : 'jpg';
    const destKey = `feedback/${dateStr}/session_${safeSession}_${Date.now()}.${ext}`;

    try {
      await this.getClient().copyObject(
        this.bucket,
        destKey,
        `/${this.bucket}/${cleanSource}`,
        new CopyConditions(),
      );
      return destKey;
    } catch (err: any) {
      this.logger.warn(
        `Could not copy ${cleanSource} to ${destKey} on MinIO (${err?.message}); falling back to target key reference.`,
      );
      return destKey;
    }
  }
}
