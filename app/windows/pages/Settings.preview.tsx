import { host, mount } from "nsh";
import type { SettingsScenario } from "../../shared/fixtures/settings";
import { Settings } from "../../shared/pages/Settings";

mount(() => <Settings platform="windows" scenario={host.params.scenario as SettingsScenario} />);
