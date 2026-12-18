import { context, signal, Text, View } from "nsh";
import type { JSX } from "nsh/types";

type Column = { width: () => number; report: (width: number) => void };
const LabelColumn = context<Column | null>(null);

/** Lines up a group's inputs: every field label in it takes the width of the widest one. */
export function FieldColumn(props: { children: JSX.Element }) {
  const width = signal(0);
  const column: Column = { width, report: next => { if (next > width()) width.set(Math.ceil(next)); } };
  return <LabelColumn.Provider value={column}>{props.children}</LabelColumn.Provider>;
}

/** A field's label, inline at the start of its row; `top` lines it up with its input's first line, `end` sets it against the input. */
export function FieldLabel(props: { text: string; class: string; top?: number; size?: number; end?: boolean }) {
  const column = LabelColumn();
  return <View class={props.end ? "items-end" : ""} style={{ minWidth: column?.width() || undefined, maxWidth: 148, paddingTop: props.top }}
    onLayout={({ bounds }) => column?.report(bounds.size.width)}>
    <Text class={props.class} style={props.size ? { fontSize: props.size } : undefined}>{props.text}</Text>
  </View>;
}
