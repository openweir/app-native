import { host } from "nsh";

export const samples = host.params.samples === true
  || (globalThis as { openweirSamples?: boolean }).openweirSamples === true;
