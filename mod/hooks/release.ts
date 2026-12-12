// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.18"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.18/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78463586, sha256: "611435e1700fc736a3979efc151dc0252c69142c06d326f2653b88d8b4451ade" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90719169, sha256: "0b5e30698b11fac5ad1d639f4381617466d08477b2ad0c2c5424f166df3a8cc3" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83723108, sha256: "d6e60fa8601d98af7934e85384aef236c6e6cc1c132ba8e9834095bb17a09a9a" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90589539, sha256: "f01d5c6895f24544c7b2b1b52bde8e7939f367bcee64ec925091855f79b74d30" },
}
