import { bilingual } from "./feedback";

export const linkWords = bilingual({
  zh: {
    stopTitle: "断开 OpenWeir？",
    stopNote: "一个链接请求断开。断开后，流量不再经过 OpenWeir。",
    stop: "断开", keep: "保持连接",
  },
  en: {
    stopTitle: "Disconnect OpenWeir?",
    stopNote: "A link asked to disconnect. Once disconnected, traffic no longer goes through OpenWeir.",
    stop: "Disconnect", keep: "Stay Connected",
  },
});
