const pictograph = (code: number) =>
  (code >= 0x1f000 && code <= 0x1faff) || (code >= 0x2600 && code <= 0x27bf) || (code >= 0x2300 && code <= 0x23ff) ||
  (code >= 0x2b00 && code <= 0x2bff) || (code >= 0xe0020 && code <= 0xe007f) ||
  code === 0xfe0e || code === 0xfe0f || code === 0x200d || code === 0x20e3;

/** A node or group name as shown: flags and other emoji removed. Selections keep the kernel's name. */
export function nodeLabel(name: string) {
  let text = "";
  for (const char of name) if (!pictograph(char.codePointAt(0)!)) text += char;
  return text.split(/\s+/).filter(Boolean).join(" ") || name;
}
