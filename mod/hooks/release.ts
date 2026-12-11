// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.16"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.16/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78397538, sha256: "dd8f8112fca5e0cdb82164b01e94ae4fba4c8d6043ae981090eba8dc724ed570" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90657833, sha256: "acddff39aa3721148060fa237a6de41dc15fc906919cff0c47f2ad7276138890" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83661772, sha256: "0e99d80ea0ecc6a6fce8e539f3a6c74f9e904c169d7139eb8aa77d7fa230a9eb" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90528203, sha256: "58df115272f92f0c6be4f3397393b6372f4b05cb6a82454fbe562ed836d7784e" },
}
