import { View } from "nsh";
import { Editor } from "nsh/base";
import { os } from "./Desktop";

// A code field for the desktops' `ui` layer (D120): text in a language (YAML for overrides) in the code editor,
// highlighted, not wrapped, with the line in error underlined and the box drawn in the error colour — macOS's
// bordered code box, Fluent's TextBox with its underline turning red, GNOME's GtkSourceView well.

export function CodeField(props: { label: string; value: string; onChange: (value: string) => void; language?: string; placeholder?: string;
  /** The 1-based line in error and what is wrong with it. */ error?: { line: number; message: string } | null; height?: number; id?: string }) {
  const invalid = () => !!props.error;
  // The box, then its edge: red all round in error (Fluent: its underline too), else the platform's hairline.
  const box = os === "windows" ? "bg-foreground/5 border border-b-2" : "bg-background border";
  const edge = () => invalid() ? "border-destructive" : os === "windows" ? "border-foreground/10 border-b-foreground/40" : "border-foreground/15";
  return <View class={`overflow-hidden ${box} ${edge()}`} style={{ height: props.height ?? 268, borderRadius: os === "linux" ? 12 : os === "windows" ? 4 : 8 }}>
    <Editor testID={props.id} accessibilityLabel={props.label} value={props.value} onChange={({ value }) => props.onChange(value)}
      language={props.language ?? "yaml"} placeholder={props.placeholder} lineNumbers={false} folding={false} indentGuides={false} activeLine={false}
      tabSize={2} hardTabs={false} scrollBeyondLastLine={false} fontSize={os === "macos" ? 12 : 13} lineHeight={os === "macos" ? 19 : 20}
      diagnostics={props.error ? [{ range: { start: { line: props.error.line - 1, column: 0 },
        end: { line: props.error.line - 1, column: (props.value.split("\n")[props.error.line - 1] ?? "").length } }, message: props.error.message }] : []}
      classes={{ content: "px-3 py-2.5", placeholder: "text-muted-foreground" }} class="flex-1" />
  </View>;
}
