// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.6"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.6/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78001250, sha256: "1914a3a5377a49c9065315699e36d125293556cf921ec1c6aa2b078bffd9d44b" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90255381, sha256: "05e4ff17083d77db5590e187823f06b6fda22331155562ee0cac68e5111965e1" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83259320, sha256: "e3b33639ef0538727ad6d5af03288093d537b8dc4e9086965643f42fda79730f" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90125751, sha256: "0a2d43979ef0a7a7e9f724a35d1b720855d9bfa462a988936b8716ee1facac10" },
}
