import { createHash } from "node:crypto";
import { Readable, Transform } from "node:stream";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { StorageDriver, StoredFile } from "./storage.types";

@Injectable()
export class S3StorageService implements StorageDriver {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly prefix: string;

  constructor(@Inject(ConfigService) config: ConfigService) {
    this.bucket = config.get<string>("S3_BUCKET", "");
    this.prefix = config.get<string>("S3_PREFIX", "graduation-banners").replace(/^\/+|\/+$/g, "");
    const endpoint = config.get<string>("S3_ENDPOINT");
    const accessKeyId = config.get<string>("S3_ACCESS_KEY_ID");
    const secretAccessKey = config.get<string>("S3_SECRET_ACCESS_KEY");
    this.client = new S3Client({
      region: config.get<string>("S3_REGION", "auto"),
      ...(endpoint ? { endpoint, forcePathStyle: config.get<string>("S3_FORCE_PATH_STYLE", "true") === "true" } : {}),
      ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
    });
  }

  async save(relativePath: string, buffer: Buffer): Promise<StoredFile> {
    const path = this.safePath(relativePath);
    await this.client.send(new PutObjectCommand({ Bucket: this.requireBucket(), Key: this.key(path), Body: buffer }));
    return { path, size: buffer.length, checksum: createHash("sha256").update(buffer).digest("hex") };
  }

  async saveStream(relativePath: string, stream: Readable): Promise<StoredFile> {
    const path = this.safePath(relativePath);
    let size = 0;
    const hash = createHash("sha256");
    const meter = new Transform({ transform(chunk: Buffer, _encoding, callback) { size += chunk.length; hash.update(chunk); callback(null, chunk); } });
    stream.pipe(meter);
    const upload = new Upload({
      client: this.client,
      params: { Bucket: this.requireBucket(), Key: this.key(path), Body: meter },
      queueSize: 2,
      partSize: 5 * 1024 * 1024,
      leavePartsOnError: false,
    });
    await upload.done();
    return { path, size, checksum: hash.digest("hex") };
  }

  async read(relativePath: string) {
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.requireBucket(), Key: this.key(this.safePath(relativePath)) }));
    if (!response.Body) throw new BadRequestException("Không đọc được file trong S3.");
    return Buffer.from(await response.Body.transformToByteArray());
  }

  async openReadStream(relativePath: string): Promise<Readable> {
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.requireBucket(), Key: this.key(this.safePath(relativePath)) }));
    if (!response.Body) throw new BadRequestException("Không đọc được file trong S3.");
    return response.Body as Readable;
  }

  downloadUrl(relativePath: string) {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.requireBucket(), Key: this.key(this.safePath(relativePath)) }),
      { expiresIn: 60 * 60 },
    );
  }

  async removeDirectory(relativePath: string) {
    const prefix = `${this.key(this.safePath(relativePath)).replace(/\/+$/g, "")}/`;
    let continuationToken: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.requireBucket(), Prefix: prefix, ContinuationToken: continuationToken }));
      const objects = (page.Contents ?? []).flatMap((item) => item.Key ? [{ Key: item.Key }] : []);
      if (objects.length) await this.client.send(new DeleteObjectsCommand({ Bucket: this.requireBucket(), Delete: { Objects: objects, Quiet: true } }));
      continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (continuationToken);
  }

  async check() {
    await this.client.send(new HeadBucketCommand({ Bucket: this.requireBucket() }));
  }

  private requireBucket() {
    if (!this.bucket) throw new BadRequestException("Thiếu S3_BUCKET khi STORAGE_DRIVER=s3.");
    return this.bucket;
  }

  private key(path: string) {
    return this.prefix ? `${this.prefix}/${path}` : path;
  }

  private safePath(value: string) {
    const path = value.replaceAll("\\", "/").split("/").filter((part) => part && part !== "." && part !== "..").map((part) => part.replace(/[^a-zA-Z0-9._-]/g, "_")).join("/");
    if (!path) throw new BadRequestException("Đường dẫn lưu trữ không hợp lệ.");
    return path;
  }
}
