// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.21"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.21/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78859874, sha256: "a619e34b342f2e317881dd3506ddaaf80bd0878f5229a66b69f8f16f18ea2e89" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 91145256, sha256: "95981c4d83205dd81099f173186de99fbb4aea9b6dd3931d6dd75027a740214d" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 84149195, sha256: "d7f77ff2e01bf97163ff1710eb1cee8215062821c45b36cbf5bac1c432ecdae9" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 91015626, sha256: "edb19f450789fe59569f60706780c267a21c127030753169101c2e147b1af7a5" },
}
