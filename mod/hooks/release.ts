// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.16"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.16/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78397538, sha256: "4aad4b13ce55f35060b82c2427c897d75354172cd2cd46065f53a0134955c534" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90659311, sha256: "ad222899fd57de269f1d83da3df699c490762345074f9aa169cc68d18fb22485" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83663250, sha256: "c89a51bb64a1379db142ca688a036fe2c87cba202fa3013e4f71a231bab9d84a" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90529681, sha256: "47fb6c8aff95e563d636572ed9474b97960fe3585aa8e19534861459a358e083" },
}
