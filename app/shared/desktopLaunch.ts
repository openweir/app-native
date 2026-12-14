import { cleanup, UrlScheme } from "nsh";
import { Application, currentWindow } from "nsh/desktop";
import fixture from "./api";
import { business } from "./live";

/** The business layer the app opened (D160), else the fixture that stands in for it in tests. */
const api = () => business() ?? fixture;

/** What brings the desktop app forward (D75, D121): a reopen (the Dock, a later launch), a link the
 * system hands over, a second launch on Windows and Linux (its arguments, untrusted, may be links or
 * `--quit`). The business layer hears each link; `follow` lets the window act on it (open 订阅 with the
 * link filled in, connect, disconnect). */
export function listenForDesktopLaunches(follow?: (url: string) => void, open?: (paths: string[]) => void) {
  const main = currentWindow();
  const show = () => { main.show(); main.focus(); };
  cleanup(Application.on("reopen", show));
  cleanup(UrlScheme.on("open", ({ url }) => { api().App.handleLink(url); follow?.(url); }));
  // Files of the types the app declares (nsh.json fileTypes: a backup, a configuration), opened with it.
  cleanup(Application.on("openFiles", ({ paths }) => { show(); open?.(paths); }));
  cleanup(Application.on("secondInstance", async ({ args }) => {
    if (args.length === 1 && args[0] === "--quit" && await api().App.quit("user") === "quit") {
      Application.quit();
      return;
    }
    show();
    for (const arg of args) if (/^[a-z][a-z0-9+.-]*:\/\//i.test(arg)) { api().App.handleLink(arg); follow?.(arg); }
  }));
}
