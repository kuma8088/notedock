// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.11"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.11/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78331490, sha256: "5a257d2bfcbd8d2d8c3e7bab2fc93537f12b38dc5f0021074bf03d8c5e040edb" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90606604, sha256: "196df6fb312f71d522f046105ad1d26b3304442ddedfbc20e4329b338268f91a" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83610543, sha256: "25102aaefe048497cd0c90bbf3a22aa037fea37e6b5f38e4a731dd110d0c804c" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90476974, sha256: "1341f66cd771d70fe11972b3cd6880b6a8cb5ad5cf00b5023a03f8cfef7058dd" },
}
