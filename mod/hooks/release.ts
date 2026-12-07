// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.8"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.8/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78265442, sha256: "6033c8e96e36e5d84b6e2d5424898b6027aedf7e7c8771ab62ed22d8683cdfb8" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90555257, sha256: "b63379c314b9075ab85dfe3eb82a3f7edb097a39cadb6cdd6509162dbda8172b" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83559196, sha256: "7d4c77b83355578045b80f38a32b11c171c02fed6a702642c11fed3bb75ba60c" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90425627, sha256: "b9fd245e961849e328722476d13437217f1e8eedd643fc0448e69c54ae73ebb3" },
}
