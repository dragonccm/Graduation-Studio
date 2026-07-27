import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { resolveUploadsRoot } from "./storage-path";

import type { StorageDriver, StoredFile } from "./storage.types";

@Injectable()
export class LocalStorageService implements StorageDriver {
  private readonly root: string;

  constructor(@Inject(ConfigService) config: ConfigService) {
    this.root = resolveUploadsRoot(config.get<string>("UPLOADS_DIR"));
  }

  async save(relativePath: string, buffer: Buffer): Promise<StoredFile> {
    const safePath = this.sanitize(relativePath);
    const absolutePath = this.absolutePath(safePath);
    await mkdir(dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, buffer);
    return {
      path: safePath.replaceAll("\\", "/"),
      size: buffer.length,
      checksum: createHash("sha256").update(buffer).digest("hex"),
    };
  }

  read(relativePath: string) {
    return readFile(this.absolutePath(relativePath));
  }

  async openReadStream(relativePath: string) {
    return createReadStream(this.absolutePath(relativePath));
  }

  async saveStream(relativePath: string, stream: Readable): Promise<StoredFile> {
    const safePath = this.sanitize(relativePath);
    const absolutePath = this.absolutePath(safePath);
    await mkdir(dirname(absolutePath), { recursive: true });
    let size = 0;
    const hash = createHash("sha256");
    const meter = new Transform({ transform(chunk: Buffer, _encoding, callback) { size += chunk.length; hash.update(chunk); callback(null, chunk); } });
    await pipeline(stream, meter, createWriteStream(absolutePath));
    return { path: safePath.replaceAll("\\", "/"), size, checksum: hash.digest("hex") };
  }

  async downloadUrl(relativePath: string) {
    return `/files/${this.sanitize(relativePath).replaceAll("\\", "/")}`;
  }

  absolutePath(relativePath: string) {
    return join(this.root, this.sanitize(relativePath));
  }

  async ensureParent(relativePath: string) {
    await mkdir(dirname(this.absolutePath(relativePath)), { recursive: true });
  }

  async removeDirectory(relativePath: string) {
    await rm(this.absolutePath(relativePath), { recursive: true, force: true });
  }

  async check() {
    await mkdir(this.root, { recursive: true });
    await access(this.root, constants.R_OK | constants.W_OK);
  }

  private sanitize(value: string) {
    const safePath = value
      .replaceAll("\\", "/")
      .split("/")
      .filter((part) => part && part !== "." && part !== "..")
      .map((part) => part.replace(/[^a-zA-Z0-9._-]/g, "_"))
      .join("/");
    const absolute = resolve(this.root, safePath);
    if (!safePath || (absolute !== this.root && !absolute.startsWith(`${this.root}${sep}`))) {
      throw new BadRequestException("Đường dẫn lưu trữ không hợp lệ.");
    }
    return safePath;
  }
}
