// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.14"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.14/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78397538, sha256: "22269d7edfbaeaff06a7de8b83ba41736190f5940caa7701e23facb00fdd2b0a" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90640997, sha256: "59539f1f7df61fbb826d437d3b36befcacf90be3ca556551506878a7463e75b5" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83644936, sha256: "826e29f0263e95565333373cf9b25aac235004e4421beb11c04cc8228cea7ee1" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90511367, sha256: "552bbb1a2795144aa88c73fc9a7b3d9a86d2eaf5022a4f6b8e9c5ed403332d56" },
}
