import { View, windowSize } from "nsh";
import type { OpenWeir } from "../shared/api/types";
import { mountOnBusinessLayer } from "../shared/launch";
import { fold, followPosture, windowLayout } from "../shared/phone/layout";
import { PhoneShell } from "../shared/phone/Shell";
import { createHome } from "../shared/state";
import { android } from "../ui/skins/android";

const home = createHome();

const layout = () => windowLayout(windowSize().width, windowSize().height, fold());

function App() {
  followPosture();
  return <View class="flex-1 bg-background"><PhoneShell home={home} skin={android} adaptive={layout} /></View>;
}

export const start = (open: () => Promise<OpenWeir>) => mountOnBusinessLayer(App, open);
