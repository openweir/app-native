import { Image, Text, View, signal } from "nsh";

const images = signal<Record<string, string>>({});
const asked = new Set<string>();
let source: ((code: string) => Promise<string | null>) | undefined;

/** Where flags come from: the app's flag cache, which downloads each one once. */
export function flagsFrom(resolve: (code: string) => Promise<string | null>) {
  source = resolve;
  asked.clear();
}

function imageOf(code: string) {
  const known = images()[code];
  if (known || !source || asked.has(code) || !/^[A-Z]{2}$/.test(code) || code === "ZZ") return known;
  asked.add(code);
  source(code).then(image => {
    if (image) images.update(map => ({ ...map, [code]: image }));
  }, () => {});
  return undefined;
}

export function Flag(props: { code: string; size: number; ring?: string }) {
  const image = () => imageOf(props.code);
  return <View class="rounded-full overflow-hidden" style={{ width: props.size, height: props.size }}>
    <If when={image()} else={<View class="flex-1 items-center justify-center bg-field">
      <Text class="text-muted-foreground font-semibold" style={{ fontSize: Math.round(props.size * 0.38) }}>{props.code === "ZZ" ? "🌐" : props.code}</Text>
    </View>}>
      <Image src={image()!} style={{ width: props.size, height: props.size, objectFit: "cover" }} />
    </If>
    <View class="absolute inset-0 rounded-full border" style={{ borderColor: props.ring ?? "#80808052" }} />
  </View>;
}
