import { View } from "nsh";
import { openBusinessLayer } from "../shared/business";
import { mountOnBusinessLayer } from "../shared/launch";
import { PhoneShell } from "../shared/phone/Shell";
import { createHome } from "../shared/state";
import { android } from "../ui/skins/android";

// The Android app: the same phone shell as iOS (D22, D23), drawn in Material 3 by the android skin
// and the platform's own controls; bottom navigation below the pages, edge to edge.
const home = createHome();

function App() {
  return <View class="flex-1 bg-background"><PhoneShell home={home} skin={android} /></View>;
}

// On the business layer, as iOS (D140, D153): the Gradle host links `openweir` (android/runtime) and
// opens the business layer before the page loads.
mountOnBusinessLayer(App, openBusinessLayer);
