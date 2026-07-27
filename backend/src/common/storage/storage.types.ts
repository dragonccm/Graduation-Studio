import type { Readable } from "node:stream";

export type StoredFile = {
  path: string;
  size: number;
  checksum: string;
};

export interface StorageDriver {
  save(relativePath: string, buffer: Buffer): Promise<StoredFile>;
  saveStream(relativePath: string, stream: Readable): Promise<StoredFile>;
  read(relativePath: string): Promise<Buffer>;
  openReadStream(relativePath: string): Promise<Readable>;
  downloadUrl(relativePath: string): Promise<string>;
  removeDirectory(relativePath: string): Promise<void>;
  check(): Promise<void>;
}
