import { bilingual } from "./feedback";

export const updateWords = bilingual({
  zh: {
    title: "发现新版本",
    intro: (version: string, current: string) => `OpenWeir ${version} 已发布，你现在用的是 ${current}。`,
    whatsNew: "更新内容", noNotes: "这个版本没有写更新说明。",
    later: "稍后", remind: "稍后提醒", skip: "跳过这个版本", cancel: "取消", retry: "重试",
    install: "安装更新", download: "下载更新", androidInstall: "下载并安装", store: "前往 App Store",
    downloading: (percent: number) => `正在下载… ${percent}%`, downloadingStart: "正在下载…",
    ready: "下载完成。安装时 OpenWeir 会重新启动，正在进行的连接会中断。", relaunch: "安装并重新启动",
    installing: "正在安装…", confirmInstall: "请在系统的安装界面确认。",
    permission: "请允许 OpenWeir 安装应用，打开后会继续安装。",
    failed: "更新没有完成，请稍后再试。", latest: "已是最新版本", checkFailed: "暂时无法检查更新",
    newer: (version: string) => `新版本 ${version}`,
  },
  en: {
    title: "New Version Available",
    intro: (version: string, current: string) => `OpenWeir ${version} is available. You have ${current}.`,
    whatsNew: "What's New", noNotes: "No notes for this version.",
    later: "Later", remind: "Remind Me Later", skip: "Skip This Version", cancel: "Cancel", retry: "Try Again",
    install: "Install Update", download: "Download Update", androidInstall: "Download and Install", store: "Open App Store",
    downloading: (percent: number) => `Downloading… ${percent}%`, downloadingStart: "Downloading…",
    ready: "Downloaded. OpenWeir restarts to install it, and active connections will stop.", relaunch: "Install and Relaunch",
    installing: "Installing…", confirmInstall: "Confirm in the system installer.",
    permission: "Allow OpenWeir to install apps; the install continues once you do.",
    failed: "The update didn't finish. Try again later.", latest: "Up to date", checkFailed: "Couldn't check for updates",
    newer: (version: string) => `Version ${version} Available`,
  },
});
