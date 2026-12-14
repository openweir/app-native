import { View, windowSize } from "nsh";
import { openBusinessLayer } from "../shared/business";
import { mountOnBusinessLayer } from "../shared/launch";
import { fold, followPosture, windowLayout } from "../shared/phone/layout";
import { PhoneShell } from "../shared/phone/Shell";
import { createHome } from "../shared/state";
import { android } from "../ui/skins/android";

// The Android app: the same phone shell as iOS (D22, D23), drawn in Material 3 by the android skin
// and the platform's own controls; bottom navigation below the pages, edge to edge, or the navigation rail
// and two panes on a larger window (D186).
const home = createHome();

// The window picks the layout (D186): the bottom bar or the rail, one pane or two, a fold the host reports.
const layout = () => windowLayout(windowSize().width, windowSize().height, fold());

function App() {
  followPosture();
  return <View class="flex-1 bg-background"><PhoneShell home={home} skin={android} adaptive={layout} /></View>;
}

// On the business layer, as iOS (D140, D153): the Gradle host links `openweir` (android/runtime) and
// opens the business layer before the page loads.
mountOnBusinessLayer(App, openBusinessLayer);
