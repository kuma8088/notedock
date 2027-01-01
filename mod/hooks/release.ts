// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.23"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.23/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78925922, sha256: "05705a71d0a92bff89cbd520b176ac982485269cf0abe176df75a8b2408b98e7" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 91214696, sha256: "fd1b5a29f13739211d7407849d7a6a277bc752d0b24cb8ac679666634b788d89" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 84218635, sha256: "05ca423a39600de616e1fcd1c31f38c8f8d3691de1b47b46f13f9bd6c46869f6" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 91085066, sha256: "a986c7acef84e9c31448c919d56568c37a2437d648a0540b6c28a0d3e7aa34cd" },
}
