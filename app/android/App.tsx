import { mount, View } from "nsh";
import { PhoneShell } from "../shared/phone/Shell";
import { createHome } from "../shared/state";
import { android } from "../ui/skins/android";

// The Android app: the same phone shell as iOS (D22, D23), drawn in Material 3 by the android skin
// and the platform's own controls; bottom navigation below the pages, edge to edge.
const home = createHome();

function App() {
  return <View class="flex-1 bg-background"><PhoneShell home={home} skin={android} /></View>;
}

mount(App);
