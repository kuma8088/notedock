// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.13"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.13/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78331490, sha256: "a29a1646fbd4f6d8e00ff20dfd37165388cc3e196390dcda624d6005b4c59c78" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90623594, sha256: "87e9290182a74fa9b116e2c3f6b337bb2733e5e04b29e3cb7340216a3c3eff28" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83627533, sha256: "767dbf0776e68238e23c7eca2a3e04acd3d661a9df92c3f92aa67e81414d0e12" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90493964, sha256: "2d5a6d9f80ebe4be78d690a4efc8acd4e553b3f87091c66184984c5876b16e59" },
}
