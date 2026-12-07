// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.10"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.10/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78331490, sha256: "f96f03555eb12c8e7963ba45000b7c7cc3762ee76266d7669bc30a1532d5beb3" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90575570, sha256: "7b7293f87b3646c0777c14b80ce4e0d865bfc2f53ba8f80004f14986a60b4764" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83579509, sha256: "031c3bf8cd51d6cc1736a888e8460da663e60c2a6094c27937fab913c1ca7c05" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90445940, sha256: "ba328b272f0e3007874ab932b55557c4dbb93d2cb567f46943d64d075d6edafa" },
}
