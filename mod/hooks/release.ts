// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.13"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.13/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78331490, sha256: "0ed2070124f757d3a4f3d5347d7b6e8a861e0023416f92f11946f42d65c37425" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90606450, sha256: "7444a7971c1beb573a9062270b6ca4c2428e869ba3b88144cc4234d658396818" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83610389, sha256: "b775d66713d30361b35c17f759021f42d8b0f3e9ce9cfc273a7a6e799fdb9d29" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90476820, sha256: "887ed2d1ee7857964034bc217df70ef9076e946a9fb659c5e2e7420b33e1a55e" },
}
