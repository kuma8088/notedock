// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.23"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.23/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78925922, sha256: "9be7d114fa50177cb0797e889cd6f4cf6b95246b5582ecffc6bcef89d6b7a9c1" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 91227888, sha256: "919df09ce84bb6270e5060ac65a2ce43c5bab56f4cfb12d7abbf83d93bfd50a5" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 84231827, sha256: "178cd6f2377bf25a538ec0dfc5a134980a9f2cb0b756d361e5b0209426e03da7" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 91098258, sha256: "17c2af89755bc85553f2e45a1ac4af03b2299d5316edb17092bee273059c50db" },
}
