import { computed, Text, View, type JSX } from "nsh";
import { Button as Pressable, DataTable, type DataTableColumn } from "nsh/base";
import { Icon, os } from "./Desktop";
import type { IconName } from "./icons";

// The desktops' data table (D120's `ui` layer), on nsh/base's virtualised `DataTable`: macOS's Table
// (single-line rows on alternating stripes, the selection in the accent), Windows' ListView with
// clickable column headers (rows of two lines, the selection a wash with the accent bar), GNOME's
// GtkColumnView in a boxed card. Rows are named by a key of the app's, so the selection follows the
// row, not its place, as the rows change, re-sort or filter.

export interface TableColumn<Row> {
  /** Who it is: what sorting and events name it by. */ key: string;
  title: string;
  /** Its width in points; with `grow`, its share of the width left over too. */ width: number;
  grow?: number;
  align?: "start" | "end";
  /** Its title sorts the rows (the app sorts them: `onSort`). */ sortable?: boolean;
  /** The cell's text: what it shows, what copying and screen readers read. */ text: (row: Row) => string;
  /** A second, muted line under it (Windows' and GNOME's 主机 · 规则). */ detail?: (row: Row) => string;
  /** The text in the secondary color (a number beside the one that matters). */ muted?: boolean;
  /** Figures of equal width (rates, sizes, times), to compare down the column. */ numeric?: boolean;
  /** Left out for now (a narrow table): its width and place are kept for when it shows again. */ hidden?: boolean;
}

export interface TableSort { key: string; descending: boolean }

/** Each desktop's rows and type, from its board (MacActivityDark, WinActivityDark, LinuxActivityDark). */
const look = {
  macos: { row: 32, double: 38, header: 28, text: 13, detail: 11, title: 11, pad: 10, lead: 14, radius: 10 },
  windows: { row: 36, double: 44, header: 32, text: 14, detail: 12, title: 12, pad: 10, lead: 12, radius: 8 },
  linux: { row: 40, double: 46, header: 34, text: 14, detail: 12, title: 13, pad: 10, lead: 12, radius: 12 },
}[os];

/** A table of rows the user compares, sorts, selects with the pointer or the keyboard (arrows, Home,
 * End, Page Up / Down; Return activates; Escape clears) and asks a context menu of. `action` is a button
 * at each row's end that shows on the row under the pointer and on the selected one. */
export function Table<Row>(props: {
  label: string; columns: TableColumn<Row>[]; rows: Row[]; rowKey: (row: Row) => string | number;
  selected: string | number | null; onSelect: (key: string | number | null) => void;
  sort?: TableSort | null; onSort?: (key: string) => void;
  /** Return on the selected row, or a press of a row (`press`: by the pointer). */ onActivate?: (row: Row, by: "key" | "press") => void;
  onContextMenu?: (row: Row, at: { x: number; y: number }) => void;
  action?: { icon: IconName; label: (row: Row) => string; onPress: (row: Row) => void };
  /** What shows in place of the rows when there are none (no match for a search). */ empty?: JSX.Element;
  id?: string;
}) {
  const double = () => props.columns.some(column => !!column.detail);
  // Titles sort with a press (the app's own arrow beside the title, as each board draws it), so the
  // table's own sort button stays off.
  const columns = computed<DataTableColumn[]>(() => [
    ...props.columns.map((column): DataTableColumn => ({
      key: column.key, title: column.title, width: column.width, grow: column.grow, align: column.align ?? "start",
      minWidth: 40, resizable: true, movable: false, hidden: !!column.hidden,
    })),
    ...(props.action ? [{ key: "__action", title: "", width: os === "windows" ? 36 : 32, fixed: "right" as const, selectable: false, resizable: false, movable: false }] : []),
  ]);
  // The cells are all drawn here (`renderCell`), so the table is handed rows with no text of its own: in
  // NSH 0.9 it also draws a row's text under the drawn cell, which shows as a second, bolder copy.
  const data = computed(() => props.rows.map(() => ({})));
  const index = computed(() => props.selected === null ? -1 : props.rows.findIndex(row => props.rowKey(row) === props.selected));
  const at = (row: number) => props.rows[row] as Row | undefined;
  const isSelected = (row: number) => { const item = at(row); return item !== undefined && props.rowKey(item) === props.selected; };
  const fill = os === "macos" ? "bg-primary" : os === "windows" ? "bg-foreground/5" : "bg-foreground/10";

  return <DataTable testID={props.id} accessibilityLabel={props.label} columns={columns()} data={data()} rowHeight={double() ? look.double : look.row}
    headerHeight={look.header} fontSize={look.text} stripe={os === "macos"} columnSelectable={false} movableColumns={false} loopSelection={false}
    selection={index() >= 0 ? { row: index() } : null}
    onSelectionChange={({ selection }) => {
      const item = selection?.row === undefined || selection?.row === null ? undefined : at(selection.row);
      props.onSelect(item === undefined ? null : props.rowKey(item));
    }}
    onRowPress={({ row, clicks }) => { const item = at(row); if (item !== undefined && clicks === 1) props.onActivate?.(item, "press"); }}
    onRowActivate={({ row }) => { const item = at(row); if (item !== undefined) props.onActivate?.(item, "key"); }}
    onColumnPress={({ column }) => { const def = props.columns[column]; if (def?.sortable) props.onSort?.(def.key); }}
    onContextMenu={({ row, x, y }) => {
      const item = row === undefined || row === null ? undefined : at(row);
      if (item === undefined) return;
      props.onSelect(props.rowKey(item));
      props.onContextMenu?.(item, { x, y });
    }}
    class="flex-1 overflow-hidden bg-card border border-foreground/10" style={{ borderRadius: look.radius }}
    classes={{
      header: os === "macos" ? "border-b border-foreground/10" : "border-b border-foreground/10 bg-foreground/3",
      headerCell: "hover:bg-foreground/5",
      resizeHandle: "bg-transparent hover:bg-foreground/20",
      row: `group ${os === "macos" ? "" : "border-b border-foreground/5"}`,
      rowOdd: "bg-foreground/3", rowHover: "bg-foreground/5", rowSelected: fill, rowActive: "ring-2 ring-inset ring-ring",
      empty: "items-center justify-center",
    }}
    renderHeaderCell={header => {
      const column = props.columns[header.column];
      const sorted = () => props.sort?.key === header.key;
      return <View class="flex-1 flex-row items-center min-w-0 gap-1" classList={{ "justify-end": column?.align === "end" }}
        style={{ paddingLeft: header.column === 0 ? look.lead : look.pad, paddingRight: look.pad }}>
        <Text class={sorted() ? "text-foreground font-semibold" : os === "linux" ? "text-muted-foreground font-semibold" : "text-muted-foreground font-medium"}
          style={{ fontSize: look.title, numberOfLines: 1 }}>{header.title}</Text>
        <If when={sorted()}><Icon name={props.sort?.descending ? "arrowDown" : "arrowUp"} size={11} weight={2.2} /></If>
      </View>;
    }}
    renderCell={cell => {
      if (cell.key === "__action") {
        const action = props.action!;
        const item = () => at(cell.row);
        return <View class="flex-1 items-center justify-center">
          <Pressable accessibilityLabel={item() ? action.label(item()!) : ""} onPress={() => { const row = item(); if (row !== undefined) action.onPress(row); }}
            class="items-center justify-center rounded opacity-0 group-hover:opacity-100 hover:bg-foreground/10 active:bg-foreground/15 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
            classList={{ "opacity-100": isSelected(cell.row) }} style={{ width: 24, height: 24 }}>
            <Icon name={action.icon} size={13} tone={isSelected(cell.row) && os === "macos" ? "inverse" : "muted"} />
          </Pressable>
        </View>;
      }
      const column = props.columns[cell.column];
      const item = () => at(cell.row);
      const inverse = () => os === "macos" && isSelected(cell.row);
      const tone = (muted?: boolean) => inverse() ? "text-primary-foreground" : muted ? "text-muted-foreground" : "text-foreground";
      return <View class="flex-1 justify-center min-w-0" style={{ alignItems: column.align === "end" ? "flex-end" : "flex-start", gap: 1,
        paddingLeft: cell.column === 0 ? look.lead : look.pad, paddingRight: look.pad }}>
        {/* Windows' selected row carries the accent bar at its start. */}
        <If when={os === "windows" && cell.column === 0 && isSelected(cell.row)}>
          <View class="absolute left-0 rounded-full bg-accent-foreground" style={{ width: 3, height: 16 }} />
        </If>
        <Text class={`${tone(column.muted)} ${column.numeric ? "tabular-nums" : ""}`} style={{ fontSize: column.numeric && os !== "macos" ? look.text - 1 : look.text, numberOfLines: 1 }}>
          {item() ? column.text(item()!) : ""}
        </Text>
        <If when={column.detail}>
          <Text class={tone(true)} style={{ fontSize: look.detail, numberOfLines: 1 }}>{item() ? column.detail!(item()!) : ""}</Text>
        </If>
      </View>;
    }}
    empty={props.empty} />;
}

/** Rows standing in for a table while it loads (no shimmer: the States board's skeleton is still). */
export function TableSkeleton(props: { label: string; rows?: number }) {
  return <View accessibilityLabel={props.label} class="flex-1 overflow-hidden bg-card border border-foreground/10"
    style={{ borderRadius: look.radius, paddingHorizontal: look.pad, paddingTop: look.header / 2 }}>
    <Each of={Array.from({ length: props.rows ?? 8 }, (_, index) => index)}>{row =>
      <View class="flex-row items-center gap-4" style={{ height: look.row }}>
        <View class="rounded bg-foreground/10" style={{ height: 10, width: 120 + (row() * 37) % 90 }} />
        <View class="flex-1" />
        <View class="rounded bg-foreground/10" style={{ height: 10, width: 64 }} />
        <View class="rounded bg-foreground/10" style={{ height: 10, width: 48 }} />
      </View>
    }</Each>
  </View>;
}
