import { host, mount } from "nsh";
import type { Scenario } from "../../shared/fixtures/activity";
import { Activity } from "../../shared/pages/Activity";

mount(() => <Activity platform="macos" scenario={host.params.scenario as Scenario} />);
