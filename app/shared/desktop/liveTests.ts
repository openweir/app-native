import { expect, open, test, type AccessibilityNode, type Platform } from "nsh/test";
import { activityWords } from "./activity/strings";
import { settings } from "../strings/settings";
import { homeStrings } from "../zh";

const launch = (platform: Platform, params: Record<string, unknown> = {}) => open("./Fixture.tsx", {
  platform, width: 1200, height: 820, locale: "zh-CN", clock: {}, colorScheme: "light", host: { params },
});
const label = (app: Awaited<ReturnType<typeof launch>>, selector: string) => app.accessibility(selector)?.label ?? "";
const nameOf = (app: Awaited<ReturnType<typeof launch>>, selector: string) => app.accessibility(selector)?.name ?? "";
const chosen = (app: Awaited<ReturnType<typeof launch>>, label: string) => {
  const found: boolean[] = [];
  const walk = (node: AccessibilityNode) => { if (node.label === label) found.push(node.selected); node.children.forEach(walk); };
  walk(app.accessibility()!);
  return found.some(Boolean);
};

export function liveTests(platform: Platform) {
  const documents = platform === "macos" ? "文稿" : "文档";
  test("live: the home connects through the business layer and 规则 lists the subscription's plan beside 默认 (D189)", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    expect(app.count("id:first-use")).toBe(0);
    await app.press("id:connect");
    await app.clock!.runFor(1200);
    expect(app.texts().some(text => text.includes("↓ 64 KB/s") && text.includes("↑ 4.0 KB/s"))).toBe(true);
    await app.press("label:规则");
    await app.clock!.runFor(600);
    expect(label(app, "id:plan-default")).toContain("当前");
    expect(label(app, "id:plan-demo-rules")).toContain("订阅");
    await app.press("id:plan-demo-rules");
    await app.clock!.runFor(300);
    expect(label(app, "id:rule-0")).toBe("example.org，域名后缀，节点选择");
    expect(label(app, "id:rule-other-row")).toBe("其他流量，以上规则都不匹配时，直连");
    expect(app.count("id:rules-add")).toBe(1);
    await app.type("id:rule-search", "www.example.org");
    await app.clock!.runFor(600);
    expect(label(app, "id:rule-result-row")).toBe("www.example.org 命中第 1 条「example.org」，节点选择");
    await app.clear("id:rule-search");
    await app.type("id:rule-search", "10.1.2.3");
    await app.clock!.runFor(600);
    expect(label(app, "id:rule-result-row")).toBe("10.1.2.3 走「其他流量」，直连");
    expect(app.count("id:rule-create-row")).toBe(0);
    await app.clear("id:rule-search");
    await app.press("label:策略组 · 1");
    await app.clock!.runFor(400);
    expect(app.count("id:group-Proxy")).toBe(1);
  });

  test("live: disconnected, the subscription's plan lists its rules all the same (D189)", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:规则");
    await app.clock!.runFor(600);
    await app.press("id:plan-demo-rules");
    await app.clock!.runFor(300);
    expect(label(app, "id:rule-0")).toBe("example.org，域名后缀，节点选择");
    await app.type("id:rule-search", "www.example.org");
    await app.clock!.runFor(600);
    expect(label(app, "id:rule-result-row")).toBe("www.example.org 命中第 1 条「example.org」，节点选择");
  });

  test("live: 组网 says what the kernel reports, and nothing while it doesn't run (D164)", async () => {
    const app = await launch(platform, { networks: true });
    await app.clock!.runFor(600);
    await app.press("label:设置 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:连接");
    expect(label(app, "id:settings-network-tailscale")).toBe("Tailscale，已停用");
    await app.press("label:首页 >> nth=0");
    await app.press("id:connect");
    await app.clock!.runFor(6000);
    await app.press("label:设置 >> nth=0");
    await app.clock!.runFor(400);
    expect(label(app, "id:settings-network-tailscale")).toBe("Tailscale，在线");
    await app.press("id:settings-network-tailscale");
    await app.waitFor("id:settings-tailscale-page");
    expect(app.shows("id:network-address >> text:100.101.102.103")).toBe(true);
  });

  test("live: a manual node of a kind 组网 already had is removed on upgrade, and 组网 says so (D205)", async () => {
    const app = await launch(platform, { droppedMesh: true });
    await app.clock!.runFor(600);
    await app.press("label:设置 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:连接");
    expect(app.texts()).toContain(homeStrings.zh.meshDropped("Tailscale", "备用"));
    expect(label(app, "id:settings-network-tailscale")).toBe("Tailscale，已停用");
  });

  test("live: a network waiting for its sign-in offers it on its page, and goes online once signed in (D164)", async () => {
    const app = await launch(platform, { networks: true, meshLogin: true, connected: true });
    await app.clock!.runFor(600);
    await app.press("label:设置 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:连接");
    await app.press("id:settings-network-tailscale");
    await app.clock!.runFor(5600);
    expect(app.shows("id:network-status >> text:等待登录")).toBe(true);
    await app.press("id:network-sign-in");
    await app.clock!.runFor(5600);
    expect(app.shows("id:network-status >> text:在线")).toBe(true);
    expect(app.count("id:network-sign-in")).toBe(0);
  });

  test("live: 活动 lists the business layer's connections and log", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:活动");
    await app.press("id:activity-recording");
    await app.clock!.runFor(600);
    await app.press(`label:${activityWords.zh.connect}`);
    await app.clock!.runFor(1200);
    await app.waitFor("text:example.org");
    expect(app.count("id:activity-table")).toBe(1);
    await app.press(`label:${activityWords.zh.logs}`);
    await app.clock!.runFor(400);
    expect(app.texts().some(text => text.includes("Connected"))).toBe(true);
    expect(app.texts()).not.toContain(activityWords.zh.offTitle);
    await app.press("id:activity-export");
    await app.waitFor(`text:日志已导出到「${documents}」文件夹`);
  });

  test("live: the log holds nothing of what happened while recording was off", async () => {
    const app = await launch(platform, { connected: true });
    await app.clock!.runFor(600);
    await app.press("label:活动");
    await app.press("id:activity-recording");
    await app.clock!.runFor(600);
    await app.press(`label:${activityWords.zh.logs}`);
    await app.waitFor("id:activity-no-logs");
  });

  if (platform === "macos") test("live: the network extension's guide opens Login Items & Extensions in System Settings", async () => {
    const app = await launch(platform, { authorize: true });
    await app.clock!.runFor(600);
    await app.press("id:connect");
    await app.waitFor("id:extension-guide");
    await app.press("label:打开系统设置");
    await app.clock!.runFor(600);
    expect(app.openedUrls()).toEqual(["x-apple.systempreferences:com.apple.LoginItems-Settings.extension"]);
  });

  const advanced = async (params: Record<string, unknown> = {}) => {
    const app = await launch(platform, params);
    await app.clock!.runFor(600);
    await app.press("label:设置");
    await app.clock!.runFor(800);
    await app.press("label:高级");
    await app.waitFor("id:settings-from-file");
    return app;
  };
  type Live = Awaited<ReturnType<typeof launch>>;
  const held = (app: Live) => JSON.parse(app.storage().held ?? "[]") as string[];
  const pick = (app: Live, name: string, size = 1) => app.onPick(() => [{ name, data: new Uint8Array(size) }]);
  const restoreFrom = async (app: Live) => {
    await app.press("id:settings-from-file");
    await app.clock!.runFor(400);
  };
  const chooseBackup = async (app: Live, name = "openweir.owbak") => {
    pick(app, name);
    await restoreFrom(app);
    await app.waitFor("id:settings-restore");
  };

  test("live: a backup exported to a file says it is in the Documents folder", async () => {
    const app = await advanced();
    await app.press("id:settings-export");
    await app.waitFor(`text:已导出到「${documents}」文件夹`);
  });

  test("live: a picked backup is kept until it is restored", async () => {
    const app = await advanced({ heldFiles: true });
    await chooseBackup(app);
    expect(app.picks().at(-1)?.maxSize).toBe(64 << 20);
    expect(held(app)).toEqual(["/tmp/picked/1/openweir.owbak"]);
    await app.press("id:dialog-submit");
    await app.waitFor(`text:${settings.restored[0]}`);
    expect(held(app)).toEqual([]);
  });

  test("live: a picked backup is let go when its dialog is cancelled and when replacing is declined", async () => {
    const app = await advanced({ heldFiles: true });
    await chooseBackup(app);
    await app.press("id:settings-restore >> label:取消");
    await app.waitUntil(() => !held(app).length);
    await chooseBackup(app);
    expect(held(app).length).toBe(1);
    await app.press("id:settings-restore >> label:替换");
    app.onDialog(() => "取消");
    await app.press("id:dialog-submit");
    await app.waitUntil(() => !held(app).length);
    expect(app.count("id:settings-restore")).toBe(0);
    expect(app.texts()).not.toContain(settings.restored[0]);
  });

  test("live: a file that is no backup, or too large for one, says so and leaves nothing behind; the next one restores", async () => {
    const app = await advanced({ heldFiles: true });
    pick(app, "broken.owbak");
    await restoreFrom(app);
    await app.waitFor("text:not a backup");
    expect(held(app)).toEqual([]);
    pick(app, "openweir.owbak", (64 << 20) + 1);
    await restoreFrom(app);
    await app.waitFor(`text:${settings.tooLarge[0]}`);
    expect(held(app)).toEqual([]);
    expect(app.count("id:settings-restore")).toBe(0);
    await chooseBackup(app);
    await app.press("id:dialog-submit");
    await app.waitFor(`text:${settings.restored[0]}`);
  });

  test("live: importing a subscription leaves the backup waiting to be restored alone", async () => {
    const app = await advanced({ heldFiles: true });
    await chooseBackup(app);
    await app.openWithUrl("openweir://install-config?url=https%3A%2F%2Fsub.example.com%2Fs%2Fqr");
    await app.waitFor("id:add-page");
    pick(app, "home.yaml");
    await app.press("id:add-file");
    await app.waitFor("text:home");
    await app.waitUntil(() => held(app).length === 1);
    expect(held(app)).toEqual(["/tmp/picked/1/openweir.owbak"]);
    await app.press("label:设置 >> nth=0");
    await app.waitFor("id:settings-restore");
    await app.press("id:dialog-submit");
    await app.waitFor(`text:${settings.restored[0]}`);
    expect(held(app)).toEqual([]);
  });

  test("live: a configuration file opened with the app is imported under the name typed, with no count of nodes it doesn't give", async () => {
    const app = await launch(platform, { heldFiles: true, file: "/Users/someone/Downloads/config.yaml", fileText: "proxies:\n  - { name: a, type: ss }" });
    await app.clock!.runFor(600);
    await app.press("label:订阅 >> nth=0");
    await app.waitFor("id:file-dialog");
    expect(app.value("id:file-name")).toBe("config");
    expect(app.shows("id:file-dialog >> text:配置文件")).toBe(true);
    await app.clear("id:file-name");
    await app.type("id:file-name", "家里");
    await app.press("id:dialog-submit");
    await app.waitFor("id:file-dialog", { state: "gone" });
    await app.waitFor("text:家里");
    await app.waitUntil(() => !held(app).length);
  });

  test("live: node links opened with the app are counted", async () => {
    const app = await launch(platform, { file: "/Users/someone/Downloads/nodes.yaml", fileText: "ss://a@192.0.2.1:1#A\nss://b@192.0.2.2:2#B" });
    await app.clock!.runFor(600);
    await app.press("label:订阅 >> nth=0");
    await app.waitFor("id:file-dialog >> text:已识别 2 个节点");
  });

  test("live: the service's actions say what they did", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:设置");
    await app.clock!.runFor(800);
    const [button, confirm, done] = platform === "macos" ? ["settings-deactivate", settings.disable[0], settings.disabled[0]]
      : ["settings-restart", settings.restart[0], settings.restarted[0]];
    app.onDialog(() => confirm);
    await app.press(`id:${button}`);
    await app.waitFor(`text:${done}`);
    if (platform !== "macos") return;
    await app.press("id:settings-system >> label:启用");
    await app.waitFor(`text:${settings.enabled[0]}`);
  });

  test("live: a crash report the core gives only once connected can then be exported", async () => {
    const app = await launch(platform, { crashedCore: true });
    await app.clock!.runFor(600);
    await app.press("label:设置");
    await app.clock!.runFor(800);
    const disabled = () => app.accessibility(`label:${settings.crashes[0]}，导出…`)?.disabled;
    expect(disabled()).toBe(true);
    await app.press("label:首页");
    await app.press("id:connect");
    await app.clock!.runFor(2500);
    await app.press("label:设置");
    await app.clock!.runFor(800);
    expect(disabled()).toBeFalsy();
  });

  test("live: a crash report says what it holds before it is exported, and is cleared", async () => {
    const app = await launch(platform, { crashed: true });
    await app.clock!.runFor(600);
    await app.press("label:设置");
    await app.clock!.runFor(800);
    app.onDialog(dialog => dialog.buttons.find(label => label !== "取消")!);
    await app.press(`label:${settings.crashes[0]}，导出…`);
    await app.waitFor(`text:已导出到「${documents}」文件夹`);
    expect(app.dialogs().at(-1)?.message).toBe(settings.crashPrivacy[0]);
    await app.clock!.runFor(2500);
    await app.press(`label:${settings.crashes[0]}，清除…`);
    await app.waitFor(`text:${settings.crashCleared[0]}`);
    expect(app.accessibility(`label:${settings.crashes[0]}，清除…`)?.disabled).toBe(true);
  });

  test("live: a subscription's node lists disconnected, keeps its edit through connecting and an update, and restores", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:订阅 >> nth=0");
    await app.waitFor("id:plan-example.org-1-nodes");
    await app.press("id:sort-latency");
    await app.press("id:plan-example.org-1-nodes");
    const row = "id:node-provider:demo-0";
    await app.waitFor(row);
    expect(app.count("id:node-provider:demo-1")).toBe(1);
    await app.press(row);
    await app.waitUntil(() => app.value("id:node-server") === "jp-1.example.net");
    await app.clear("id:node-server");
    await app.type("id:node-server", "jp-edit.example.net");
    await app.press("id:save-node");
    await app.waitUntil(() => nameOf(app, row).includes("已修改"));
    await app.press("label:首页 >> nth=0");
    await app.press("id:connect");
    await app.clock!.runFor(1200);
    await app.press("label:订阅 >> nth=0");
    await app.waitFor("id:subscriptions-page");
    await app.press("id:update-all");
    await app.clock!.runFor(1200);
    await app.press("id:plan-example.org-1-nodes");
    await app.waitFor(row);
    expect(nameOf(app, row)).toContain("已修改");
    await app.press(row);
    await app.waitUntil(() => app.value("id:node-server") === "jp-edit.example.net");
    app.onDialog(() => "还原");
    await app.press("id:restore-node");
    await app.waitFor("text:已还原为订阅中的设置");
    await app.waitUntil(() => !nameOf(app, row).includes("已修改"));
    await app.press(row);
    await app.waitUntil(() => app.value("id:node-server") === "jp-1.example.net");
  });

  test("live: a subscription's nodes that could not be read are read again when the subscriptions change", async () => {
    const app = await launch(platform, { nodesFailOnce: true });
    await app.clock!.runFor(600);
    await app.press("label:订阅 >> nth=0");
    await app.waitFor("id:plan-example.org-1-nodes");
    await app.press("id:plan-example.org-1-nodes");
    await app.clock!.runFor(300);
    expect(app.count("id:node-provider:demo-0")).toBe(0);
    await app.press("id:update-all");
    await app.clock!.runFor(1200);
    await app.waitFor("id:node-provider:demo-0");
  });

  test("live: a subscription whose nodes cannot be edited lists them without a node page to open", async () => {
    const app = await launch(platform, { nodesReadOnly: true });
    await app.clock!.runFor(600);
    await app.press("label:订阅 >> nth=0");
    await app.waitFor("id:plan-example.org-1-nodes");
    await app.press("id:plan-example.org-1-nodes");
    await app.waitFor("id:node-provider:demo-0");
    const opened = await app.press("id:node-provider:demo-0").then(() => true, () => false);
    await app.clock!.runFor(300);
    expect(opened).toBe(false);
    expect(app.count("id:node-server")).toBe(0);
    expect(app.count("id:node-provider:demo-0")).toBe(1);
  });

  test("live: an IP stack the business layer refuses goes back to the saved choice", async () => {
    const app = await launch(platform, { refuseIpv4Once: true });
    await app.clock!.runFor(600);
    await app.press("label:设置");
    await app.press("label:连接");
    await app.waitFor("id:settings-ip-stack");
    await app.press("id:settings-ip-stack");
    await app.press("仅 IPv4");
    await app.clock!.runFor(300);
    expect(app.count("id:settings-ip-stack >> text:仅 IPv4")).toBe(0);
    expect(app.count("id:settings-ip-stack >> text:自动")).toBe(1);
    await app.press("id:settings-ip-stack");
    await app.press("仅 IPv4");
    await app.waitFor("id:settings-ip-stack >> text:仅 IPv4");
  });

  test("live: a setting the business layer keeps refusing is written once per change, not again and again", async () => {
    const app = await launch(platform, { tunnelRefusals: 3 });
    await app.clock!.runFor(600);
    await app.press("label:设置");
    await app.press("label:连接");
    await app.waitFor("id:settings-ip-stack");
    for (let refused = 0; refused < 2; refused++) {
      await app.press("id:settings-ip-stack");
      await app.press("仅 IPv4");
      await app.clock!.runFor(300);
      expect(app.count("id:settings-ip-stack >> text:仅 IPv4")).toBe(0);
    }
    await app.press("id:settings-ip-stack");
    await app.press("仅 IPv4");
    await app.waitFor("id:settings-ip-stack >> text:仅 IPv4");
  });

  test("live: clearing the DNS cache and the Fake-IP records says what came of it", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:设置");
    await app.press("label:连接");
    await app.press("id:settings-dns");
    await app.waitFor("id:settings-dns-page");
    await app.press("label:清除 DNS 缓存，清除");
    await app.waitFor("text:已清除 DNS 缓存");
    await app.press("label:清除 Fake-IP 记录，清除");
    await app.waitFor("text:the core is not running");
    expect(app.shows("text:已清除 Fake-IP 记录")).toBe(false);
  });

  test("live: a provider's plan downloads again on its update, with no automatic updates of its own", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:订阅 >> nth=0");
    await app.waitFor("id:account-example.org");
    await app.press("id:account-example.org");
    await app.waitUntil(() => app.texts().some(text => /^720\ds ago$/.test(text)));
    await app.press("id:provider-update");
    await app.waitUntil(() => app.texts().some(text => /^\d{1,2}s ago$/.test(text)));
    expect(app.count("id:provider-interval")).toBe(0);
  });

  test("live: 设置 keeps the close behaviour in the business layer and says what the desktop can't do yet", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:设置");
    await app.clock!.runFor(800);
    if (platform === "macos") {
      expect(app.texts()).toContain("服务运行中");
      expect(app.texts()).toContain("fixture");
    } else expect(app.texts().some(text => text.includes("内核 fixture"))).toBe(true);
    if (platform === "linux") {
      expect(app.accessibility("id:settings-background")?.checked).toBe("true");
      await app.press("id:settings-background");
    } else {
      await app.press("id:settings-closing");
      await app.press("退出 OpenWeir");
    }
    await app.clock!.runFor(600);
    const tray = app.accessibility("id:settings-tray")?.checked;
    await app.press("id:settings-tray");
    await app.clock!.runFor(600);
    expect(app.accessibility("id:settings-tray")?.checked).toBe(tray === "true" ? "false" : "true");
    if (platform === "linux") expect(app.accessibility("id:settings-background")?.checked).toBe("false");
    else expect(app.texts()).toContain("退出 OpenWeir");
  });

  test("live: a region of one node is that node's row; a node the group holds is picked in the group itself, a region row picks its region group; a row shows chosen at once, before the core applies it", async () => {
    const app = await launch(platform, { regionGroups: true });
    await app.clock!.runFor(600);
    expect(app.texts()).toContain("2 个策略组 · 4 个节点 · 2 分钟前测速");
    for (const name of ["JP-Auto", "SG-Auto", "US-Auto"]) expect(app.count(`text:${name}`)).toBe(0);
    expect(app.count("text:1 个节点")).toBe(0);
    expect(app.count("label:展开Tokyo的节点")).toBe(0);
    expect(chosen(app, "Auto，Singapore 01，64 ms")).toBe(true);
    const singapore = "label:Singapore，2 个节点，64 ms";
    await app.press(singapore);
    await app.clock!.runFor(50);
    expect(app.accessibility(singapore)?.selected).toBe(true);
    expect(chosen(app, "Auto，Singapore 01，64 ms")).toBe(false);
    await app.clock!.runFor(2000);
    expect(app.accessibility(singapore)?.selected).toBe(true);
    await app.press("label:展开Singapore的节点");
    await app.clock!.runFor(300);
    const second = "label:Singapore 02，Trojan，88 ms";
    expect(app.accessibility("label:Singapore 01，Trojan，64 ms")?.disabled).toBe(false);
    expect(app.accessibility(second)?.disabled).toBe(false);
    expect(app.accessibility(second)?.selected).toBe(false);
    await app.press(second);
    await app.clock!.runFor(50);
    expect(app.accessibility(second)?.selected).toBe(true);
    expect(app.accessibility(singapore)?.selected).toBe(false);
    await app.clock!.runFor(2000);
    expect(app.accessibility(second)?.selected).toBe(true);
    expect(app.accessibility("label:Singapore 01，Trojan，64 ms")?.selected).toBe(false);
    await app.press(singapore);
    await app.clock!.runFor(2000);
    expect(app.accessibility(singapore)?.selected).toBe(true);
    expect(app.accessibility(second)?.selected).toBe(false);
    const states = "label:Los Angeles 01，Hysteria2，182 ms";
    expect(app.accessibility(states)?.disabled).toBe(false);
    await app.press(states);
    await app.clock!.runFor(50);
    expect(app.accessibility(states)?.selected).toBe(true);
    expect(app.accessibility(singapore)?.selected).toBe(false);
    await app.clock!.runFor(2000);
    expect(app.accessibility(states)?.selected).toBe(true);
    const tokyo = "label:Tokyo 01，Vless，147 ms";
    await app.press(tokyo);
    await app.clock!.runFor(50);
    expect(app.accessibility(tokyo)?.selected).toBe(true);
    expect(app.accessibility(states)?.selected).toBe(false);
    await app.clock!.runFor(2000);
    expect(app.accessibility(tokyo)?.selected).toBe(true);
    await app.type("label:搜索国家、城市或节点", "Los");
    await app.clock!.runFor(300);
    expect(app.count(states)).toBe(2);
    expect(app.count("text:1 个结果")).toBe(0);
  });

  test("live: a region chosen through its region group starts shut; the region of a node chosen on its own starts open", async () => {
    const app = await launch(platform, { regionGroups: true });
    await app.clock!.runFor(600);
    const singapore = "label:Singapore，2 个节点，64 ms";
    const second = "label:Singapore 02，Trojan，88 ms";
    const reopen = async () => {
      const labels: string[] = [];
      const walk = (node: AccessibilityNode) => { if (node.label?.startsWith("Proxy，")) labels.push(node.label); node.children.forEach(walk); };
      walk(app.accessibility()!);
      expect(labels.length).toBe(1);
      await app.press(`label:${labels[0]}`);
      await app.clock!.runFor(300);
      await app.press(`label:${labels[0]}`);
      await app.clock!.runFor(300);
    };
    await app.press(singapore);
    await app.clock!.runFor(2000);
    await reopen();
    expect(app.accessibility(singapore)?.selected).toBe(true);
    expect(app.count("label:展开Singapore的节点")).toBe(1);
    expect(app.count(second)).toBe(0);
    await app.press("label:展开Singapore的节点");
    await app.clock!.runFor(300);
    await app.press(second);
    await app.clock!.runFor(2000);
    await reopen();
    expect(app.count("label:收起Singapore的节点")).toBe(1);
    expect(app.accessibility(second)?.selected).toBe(true);
  });

  test("live: 全局 with the automatic group chosen shows the node it uses on the map and beside the status", async () => {
    const app = await launch(platform, { globalAuto: true });
    await app.clock!.runFor(600);
    await app.press("id:connect");
    await app.clock!.runFor(1200);
    await app.press("label:全局");
    await app.clock!.runFor(1200);
    expect(app.count(`label:${homeStrings.zh.mapRegion("Singapore 01", "64 ms")}`)).toBe(1);
    expect(app.accessibility("label:Auto，Tokyo 01，147 ms")?.selected).toBe(false);
    await app.press("label:Auto，Tokyo 01，147 ms");
    await app.clock!.runFor(600);
    expect(app.accessibility("label:Auto，Tokyo 01，147 ms")?.selected).toBe(true);
    expect(app.count(`label:${homeStrings.zh.mapRegion("Tokyo 01", "147 ms")}`)).toBe(1);
    expect(app.texts().some(text => text.endsWith(" · Tokyo 01"))).toBe(true);
  });

  test("live: 全局 on an automatic group that holds a group shows the node it ends on, never a group", async () => {
    const app = await launch(platform, { nestedAuto: true });
    await app.clock!.runFor(600);
    await app.press("id:connect");
    await app.clock!.runFor(1200);
    await app.press("label:全局");
    await app.clock!.runFor(1200);
    expect(app.texts().some(text => text.endsWith(" · Singapore 01"))).toBe(true);
    expect(app.count(`label:${homeStrings.zh.mapRegion("Singapore 01", "64 ms")}`)).toBe(1);
    expect(app.texts().some(text => / · (Auto|Pick)$/.test(text))).toBe(false);
  });

  test("live: a node never tested shows no latency, a node whose test failed shows 超时, and 全局 never takes the failed one for the fastest", async () => {
    const app = await launch(platform, { untestedAndFailed: true });
    await app.clock!.runFor(600);
    await app.press("id:connect");
    await app.clock!.runFor(1200);
    expect(app.count(`label:${homeStrings.zh.mapRegion("Tokyo 01")}`)).toBe(1);
    expect(app.count("label:Tokyo 01，Vless")).toBe(1);
    expect(app.count("label:Singapore，2 个节点，88 ms")).toBe(1);
    await app.press("label:展开Singapore的节点");
    await app.clock!.runFor(300);
    expect(app.count("label:Singapore 01，Trojan，超时")).toBe(1);
    expect(app.count("label:Singapore 02，Trojan，88 ms")).toBe(1);
    await app.press("label:全局");
    await app.clock!.runFor(1200);
    expect(app.count(`label:${homeStrings.zh.mapRegion("Singapore 02", "88 ms")}`)).toBe(1);
    expect(app.texts().some(text => text.endsWith(" · Singapore 02"))).toBe(true);
  });

  test("live: WARP stands under the nodes of a group chosen by hand, and its page leads back to the groups that use it", async () => {
    const app = await launch(platform, { warp: true, connected: true });
    await app.clock!.runFor(1200);
    const row = "label:WARP 出口，经由 自动选择，41 ms";
    expect(app.count(row)).toBeGreaterThan(0);
    await app.press(`${row} >> nth=0`);
    await app.clock!.runFor(600);
    expect(app.accessibility(`${row} >> nth=0`)?.selected).toBe(true);
    await app.press("label:设置 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:连接");
    await app.press("id:settings-exit-warp");
    await app.waitFor("id:settings-warp-page");
    expect(app.count("id:warp-used-Proxy")).toBe(1);
    expect(app.count("id:warp-used-Netflix")).toBe(1);
    await app.press("id:warp-check");
    await app.waitFor("text:203.0.113.24 · Tokyo · 96 ms");
    await app.press("id:warp-used-Netflix");
    await app.waitFor("id:group-pane");
    expect(app.shows("id:group-pane >> text:WARP 出口")).toBe(true);
    await app.press("id:page-back");
    await app.waitFor("id:rules-page");
  });

  test("live: the group WARP goes through shows it greyed with the reason; 全局 offers it below the nodes", async () => {
    const app = await launch(platform, { warp: true, connected: true });
    await app.clock!.runFor(1200);
    await app.press("label:设置 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:连接");
    await app.press("id:settings-exit-warp");
    await app.waitFor("id:settings-warp-page");
    expect(app.texts()).toContain("在策略组或全局模式里选 WARP 后显示在这里");
    await app.press("id:warp-via");
    await app.press("label:节点选择");
    await app.press("label:首页 >> nth=0");
    await app.clock!.runFor(600);
    expect(app.accessibility("label:WARP 出口，WARP 经由这个策略组连接，不能在这里选，41 ms")?.disabled).toBe(true);
    await app.press("label:全局");
    await app.clock!.runFor(1200);
    await app.press("label:WARP 出口，经由 节点选择，41 ms");
    await app.clock!.runFor(600);
    expect(app.accessibility("label:WARP 出口，经由 节点选择，41 ms")?.selected).toBe(true);
    expect(app.texts().some(text => text.endsWith(" · WARP 出口"))).toBe(true);
  });

  test("live: WARP's page says why registering again or reaching it failed", async () => {
    const app = await launch(platform, { warp: true, warpRefused: true, connected: true });
    await app.clock!.runFor(1200);
    await app.press("label:设置 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:连接");
    await app.press("id:settings-exit-warp");
    await app.waitFor("id:settings-warp-page");
    await app.press("id:warp-register");
    await app.waitUntil(() => app.texts().some(text => text.startsWith("重新注册未成功：") && text.endsWith("仍在用原来的账户。")));
    await app.press("id:warp-check");
    await app.waitUntil(() => app.texts().some(text => text.includes("warp_unreachable")));
  });

  test("live: 全局 first tests and picks the fastest node, then keeps the node chosen; the list counts its groups and nodes", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    expect(app.texts().some(text => text.startsWith("1 个策略组 · 2 个节点"))).toBe(true);
    await app.press("id:connect");
    await app.clock!.runFor(1200);
    await app.press("label:全局");
    await app.clock!.runFor(1200);
    expect(app.texts().some(text => text.startsWith("1 个策略组"))).toBe(false);
    expect(app.texts()).toContain("2 个节点 · 刚刚测速");
    expect(app.accessibility("label:Singapore，Proxy，64 ms")?.selected).toBe(true);
    await app.press("label:Tokyo，Proxy，147 ms");
    await app.clock!.runFor(600);
    await app.press("label:智能");
    await app.clock!.runFor(600);
    await app.press("label:全局");
    await app.clock!.runFor(1200);
    expect(app.accessibility("label:Tokyo，Proxy，147 ms")?.selected).toBe(true);
    await app.press("label:直连");
    await app.clock!.runFor(600);
    expect(app.texts().some(text => text.startsWith("2 个节点"))).toBe(false);
  });

  test("live: a valid link the core can't import, or can't change to, says the core's reason, not that the link is invalid", async () => {
    const invalid = "请输入有效的订阅链接，以 https:// 开头";
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:订阅");
    await app.clock!.runFor(600);
    await app.press("id:add-subscription");
    await app.waitFor("id:add-page");
    await app.clear("id:link-url");
    await app.type("id:link-url", "https://sub.example.com/s/refused");
    await app.press("id:import-link");
    await app.waitFor("text:download refused");
    expect(app.count("id:add-page")).toBe(1);
    expect(app.texts()).not.toContain(invalid);
    await app.clear("id:link-url");
    await app.type("id:link-url", "https://sub.example.com/s/7f3a");
    await app.press("id:import-link");
    await app.waitFor("id:subscriptions-page");
    await app.waitFor("text:Subscription");
    await app.rightClick("text:Subscription");
    await app.chooseMenuItem("编辑名称和地址…");
    await app.waitFor("id:edit-dialog");
    await app.waitUntil(() => app.value("id:edit-url") === "https://sub.example.com/s/7f3a");
    await app.clear("id:edit-url");
    await app.type("id:edit-url", "https://sub.example.com/s/refused");
    await app.press("id:dialog-submit");
    await app.waitFor("text:download refused");
    expect(app.count("id:edit-dialog")).toBe(1);
    expect(app.texts()).not.toContain(invalid);
  });

  for (const refused of ["port", "lan"] as const) test(`live: a reset keeps the shared proxy's login unless the proxy was closed (${refused} refused)`, async () => {
    const app = await launch(platform, { shared: refused });
    await app.clock!.runFor(600);
    await app.press("label:设置 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:高级");
    await app.press("id:settings-reset");
    await app.waitFor("id:settings-reset-page");
    app.onDialog(() => "还原");
    await app.press("id:settings-reset-settings");
    await app.clock!.runFor(600);
    if (refused === "lan") await app.press("id:settings-reset-page >> label:设置");
    await app.waitFor("id:settings-page");
    await app.press("label:连接");
    await app.waitFor("id:settings-lan");
    expect(app.accessibility("id:settings-lan")?.checked).toBe(String(refused === "lan"));
    if (refused === "lan") expect(app.value("id:settings-lan-user")).toBe("ann");
  });

  test("live: a reset waits for the shared proxy to close even when its switch is already off", async () => {
    const app = await launch(platform, { shared: "lan", lanDelay: 5000 });
    await app.clock!.runFor(600);
    await app.press("label:设置 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:连接");
    await app.waitFor("id:settings-lan");
    await app.press("id:settings-lan");
    await app.press("label:高级");
    await app.press("id:settings-reset");
    await app.waitFor("id:settings-reset-page");
    app.onDialog(() => "还原");
    await app.press("id:settings-reset-settings");
    await app.clock!.runFor(12000);
    await app.press("id:settings-reset-page >> label:设置");
    await app.waitFor("id:settings-page");
    await app.press("label:连接");
    await app.waitFor("id:settings-lan");
    expect(app.accessibility("id:settings-lan")?.checked).toBe("true");
    expect(app.value("id:settings-lan-user")).toBe("ann");
  });

  test("live: a shared password that can't be read is said, and can be cleared", async () => {
    const app = await launch(platform, { shared: "password" });
    await app.clock!.runFor(600);
    await app.press("label:设置 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:连接");
    await app.waitFor("id:settings-lan-forget");
    expect(app.texts()).toContain("读不到已保存的密码，重新填写前不共享");
    expect(app.texts()).not.toContain("用户名和密码要一起填，补全前不共享");
    await app.press("id:settings-lan-forget");
    await app.clock!.runFor(300);
    expect(app.count("id:settings-lan-forget")).toBe(0);
    expect(app.texts()).toContain("用户名和密码要一起填，补全前不共享");
  });
}
