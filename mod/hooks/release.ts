// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.18"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.18/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78397538, sha256: "2ff386d56def7bb24ac6925fdd1d3b22100bd24b760aa8ac213fc2c7fbbbf600" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90661897, sha256: "bd7c460c49041a45a08b45bf92da8c4e609dbbb21945e337642ceed22c22cf7e" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83665836, sha256: "091e1094670ca88c652202c01f57ee069ff22524fe1c7a21485f9e5ab18a6a6e" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90532267, sha256: "84508d18be81131f8a320786750266a3e28e28c728179c5e50813656a05a8ce3" },
}
