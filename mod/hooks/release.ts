// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.20"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.20/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78529634, sha256: "6ac9e39c3138eb815cc8f6235183ec56d4efdab5166cab1ec2b581f0423716ba" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90827921, sha256: "2e85aff4603133847c51c7e397fd979d5dea2682d0158d70d9b4665cb4b065a8" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83831860, sha256: "895be96573953003fae52e794b88a8ef850fc27046a7809c9781a39d63e05161" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90698291, sha256: "a18a5b1ff830760422daac8d4650ac305e887d33e5c364e802615c3925322248" },
}
