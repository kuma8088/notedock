// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.20"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.20/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78529634, sha256: "5fa38baa688511dbfe5c168f994ebefc8bbe5f06f24f9742bbaf5b83641a693f" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90818811, sha256: "57ba78b27bb3539b268d626db1dbc4f24adddea19502791575a5b6088a2f175b" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83822750, sha256: "6171b5746541e1cc59551c9df8d9c4e9ee46b5fec7538b375f51287b83183d0f" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90689181, sha256: "0a77cfe283ad000d242ea94b0e6c2386b0c2850e6ec55e0d4fe9eb0d6ae25756" },
}
