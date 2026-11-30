// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.5"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.5/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 77935202, sha256: "56681f881aca25eba26f1f9e51180e316fb76975aa1f013905c163b193712cdf" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90240750, sha256: "95f41aaa8e9f4cacc43ed99d2653667b13b051a9ab7e74c6ae3ea2d981086916" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83244689, sha256: "8df94a1f68a1ba1083a7b2af5a52932454e4ceff1dd7ae19b18f87aba385d4bb" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90111120, sha256: "f079f29b54752f4cd31f6d500d9fe61b752a82bbf9f12a3540a55e0bc3fc8910" },
}
