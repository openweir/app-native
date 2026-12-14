import { host } from "nsh";
import { createDesktopFixture } from "./fixture";
import { useOpener } from "./start";

// Imported first by the desktops' `Fixture.tsx`: the app that follows opens the fixture business layer
// (fixture.ts) instead of the `openweir` module, with the launch parameters as its scenario.
useOpener(() => createDesktopFixture(host.params));
