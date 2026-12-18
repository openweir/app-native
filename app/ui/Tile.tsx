import { token, View } from "nsh";
import { Glyph } from "./Controls";

export type TileColor = "tile-blue" | "tile-green" | "tile-orange" | "tile-red" | "tile-gray" | "tile-indigo" | "tile-cyan" | "tile-pink" | "tile-purple";

export function ColorTile(props: { path: string; tint: TileColor; size?: number }) {
  const size = () => props.size ?? 20;
  return <View class="items-center justify-center shrink-0" style={{ width: size(), height: size(), borderRadius: Math.round(size() * 0.24),
    borderCurve: "continuous", backgroundColor: token(props.tint) }}>
    <Glyph path={props.path} size={Math.round(size() * 0.62)} weight={2.2} color={token("primary-foreground")} />
  </View>;
}
