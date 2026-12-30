/** Creates an element. All text goes in as textContent, so it is never read as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** A file input that hands over the picked file. The same file can be picked again. */
export function filePicker(
  name: string,
  accept: string,
  onFile: (file: File) => void,
): HTMLInputElement {
  const input = el('input', { type: 'file', name, accept });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) onFile(file);
  });
  return input;
}

export function download(fileName: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  el('a', { href: url, download: fileName }).click();
  // Revoked later: some browsers start reading the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
