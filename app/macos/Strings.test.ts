import { expect, test } from "nsh/test";
import { langOf } from "../shared/strings/feedback";
import { localize } from "../shared/strings/locales";
import de from "../shared/strings/locales/de-DE";
import es from "../shared/strings/locales/es-ES";
import fr from "../shared/strings/locales/fr-FR";
import it from "../shared/strings/locales/it-IT";
import ja from "../shared/strings/locales/ja-JP";
import ko from "../shared/strings/locales/ko-KR";
import pt from "../shared/strings/locales/pt-BR";
import zhTW from "../shared/strings/locales/zh-TW";

test("strings: a system language picks the app's language, else English", () => {
  expect(langOf("zh-Hans-CN")).toBe("zh-CN");
  expect(langOf("zh-Hant-HK")).toBe("zh-TW");
  expect(langOf("zh_TW")).toBe("zh-TW");
  expect(langOf("zh-Hans-TW")).toBe("zh-CN");
  expect(langOf("zh-Hans-HK")).toBe("zh-CN");
  expect(langOf("pt-PT")).toBe("pt-BR");
  expect(langOf("ja")).toBe("ja-JP");
  expect(langOf("de-AT")).toBe("de-DE");
  expect(langOf("ru-RU")).toBe("en-US");
});

test("strings: English text becomes another language, templates and the parts they hold too", () => {
  expect(localize("ja-JP", "Routing Plans")).toBe(ja["Routing Plans"]);
  expect(localize("ja-JP", "Drag to reorder: 香港 01")).toBe(ja["Drag to reorder: {name}"].replace("{name}", "香港 01"));
  const closing = "{0} will be closed and transfers in progress will stop. The proxy stays connected.";
  expect(localize("ja-JP", closing.replace("{0}", "3 connections")))
    .toBe(ja[closing].replace("{0}", ja["{count} connections"].replace("{count}", "3")));
  expect(localize("de-DE", "Text the app never shows")).toBe("Text the app never shows");
  expect(localize("en-US", "Routing Plans")).toBe("Routing Plans");
});

test("strings: an address stays as it is, and is never read as a number", () => {
  expect(localize("ja-JP", "Local IP 198.51.100.23 · China Telecom, Shanghai"))
    .toBe(ja["Local IP {ip}"].replace("{ip}", "198.51.100.23 · China Telecom, Shanghai"));
  expect(localize("ja-JP", "3 connections")).toBe(ja["{count} connections"].replace("{count}", "3"));
  expect(localize("ja-JP", "1,234 connections")).toBe(ja["{count} connections"].replace("{count}", "1,234"));
});

test("strings: a name inside a template stays as it is, separators and all", () => {
  expect(localize("ja-JP", "Drag to reorder: Hong Kong 01")).toBe(ja["Drag to reorder: {name}"].replace("{name}", "Hong Kong 01"));
  expect(localize("ja-JP", "Drag to reorder: Proxy · Auto")).toBe(ja["Drag to reorder: {name}"].replace("{name}", "Proxy · Auto"));
});

test("strings: two phrases a template joins both translate, or the whole stays English", () => {
  expect(localize("ja-JP", "Tailscale · 100.101.12.4 · 4 devices"))
    .toBe(`Tailscale · 100.101.12.4 · ${ja["{devices} devices"].replace("{devices}", "4")}`);
  expect(localize("ja-JP", "3 exits")).toBe(ja["{count} {1}"].replace("{count}", "3").replace("{1}", ja.exits));
  expect(localize("ja-JP", "3 attempts left")).toBe("3 attempts left");
});

test("strings: every language translates the same English, keeping its placeholders", () => {
  const holes = (text: string) => (text.match(/\{[^{}]+\}/g) ?? []).sort().join(",");
  const keys = Object.keys(ja).sort();
  expect(keys.filter(key => key.includes("}{"))).toEqual([]);
  for (const catalog of [zhTW, ko, de, fr, es, it, pt, ja] as Record<string, string>[]) {
    expect(Object.keys(catalog).sort()).toEqual(keys);
    for (const [english, text] of Object.entries(catalog)) {
      expect(text.trim()).not.toBe("");
      expect(holes(text)).toBe(holes(english));
    }
  }
});
