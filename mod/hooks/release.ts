// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.7"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.7/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78001250, sha256: "354401fad46d386baeec11d3e7ee6e8a0f27b86b72c866a4e1a7d51288759b60" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90280794, sha256: "b91e58a8f1b8c22814a558fbb6360c116a5b06b80516e22717c42f0076b6683d" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83284733, sha256: "d0bd99b457f216821df009ace10ba230d9f4724a3b88f87a31ecb0421ac034b1" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90151164, sha256: "390b558fe8c8e330ca86226f74359d2e3516fd0e0e5b3a6cbed806d9b0e05c56" },
}
