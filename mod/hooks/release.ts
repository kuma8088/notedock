// このファイルは scripts/write-release.mjs が作る。手で直さない。
import type { Target } from './target'
export const VERSION = "0.1.10"
export const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v0.1.10/"
export const ASSETS: Partial<Record<Target, { file: string; size: number; sha256: string }>> = {
  "aarch64-apple-darwin": { file: "notedock-server-aarch64-apple-darwin", size: 78331490, sha256: "12f7fc8e4345e382f0b56efb4522e2f776f706f38417bc36fd7ab8407072d8b7" },
  "x86_64-apple-darwin": { file: "notedock-server-x86_64-apple-darwin", size: 90575781, sha256: "cf08fdba82b6872900333fd1616718d9b2c8ebc19789fb119542dc34b37e6fce" },
  "aarch64-pc-windows-msvc": { file: "notedock-server-aarch64-pc-windows-msvc.exe", size: 83579720, sha256: "7849f0c82efdca551a84fe29388fa5b9f5a046d32d2e6fda2dff25eb80818d41" },
  "x86_64-pc-windows-msvc": { file: "notedock-server-x86_64-pc-windows-msvc.exe", size: 90446151, sha256: "15f5071a30a973fcd71d1d786617c43872788630559b1c6312c8e36e07072ccd" },
}
