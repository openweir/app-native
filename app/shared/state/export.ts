import { host, platform } from "nsh";
import type * as Api from "../api/types";
import { business, call } from "../live";

export type Exported = "shared" | "documents";

export const exportDestination = (): Exported => platform.os === "ios" || platform.os === "android" ? "shared" : "documents";
export const exportStamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");

export async function exportFile(api: Api.OpenWeir, name: string, write: (path: string) => Promise<void>): Promise<Exported> {
  const path = await call(() => api.Files.exportPath(name));
  await call(() => write(path));
  const destination = exportDestination();
  if (destination === "shared") await host.call("share-file", { path }, { timeout: 0 });
  return destination;
}

/** Removes the exports, picked files and crash reports still kept. */
export function clearFiles() {
  const api = business();
  if (!api) return;
  for (const cleared of [api.Files.clear(), api.About.clearCrashReports()]) void cleared.catch(error => console.error(String(error)));
}

/** Keeps a file for the business layer, which reads paths. */
export const keepFile = (api: Api.OpenWeir, name: string, bytes: ArrayBuffer) => call(() => api.Files.keep(name, Buffer.from(bytes).toString("base64")));
