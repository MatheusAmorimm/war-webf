export type ChildNode = Node | string | number | null | undefined | false;

export interface ElementOptions<K extends keyof HTMLElementTagNameMap> {
  readonly className?: string;
  readonly text?: string;
  readonly title?: string;
  readonly id?: string;
  readonly type?: string;
  readonly value?: string;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly maxLength?: number;
  readonly min?: string;
  readonly max?: string;
  readonly step?: string;
  readonly checked?: boolean;
  readonly style?: Partial<CSSStyleDeclaration>;
  readonly dataset?: Readonly<Record<string, string>>;
  readonly attrs?: Readonly<Record<string, string>>;
  readonly on?: {
    readonly [E in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[E]) => void;
  };
  readonly ref?: (element: HTMLElementTagNameMap[K]) => void;
}

// SEC-02: Safe DOM builder that never uses innerHTML for user/network text.
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: ElementOptions<K>,
  ...children: ChildNode[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);

  if (options) {
    if (options.className) node.className = options.className;
    if (options.id) node.id = options.id;
    if (options.title) node.title = options.title;
    if (options.text !== undefined) node.textContent = options.text;
    if (options.style) Object.assign(node.style, options.style);
    if (options.dataset) {
      for (const [k, v] of Object.entries(options.dataset)) {
        node.dataset[k] = v;
      }
    }
    if (options.attrs) {
      for (const [k, v] of Object.entries(options.attrs)) {
        node.setAttribute(k, v);
      }
    }
    if (options.type !== undefined && 'type' in node) {
      (node as HTMLInputElement | HTMLButtonElement).type = options.type;
    }
    if (options.placeholder !== undefined && 'placeholder' in node) {
      (node as HTMLInputElement).placeholder = options.placeholder;
    }
    if (options.disabled !== undefined && 'disabled' in node) {
      (node as HTMLButtonElement | HTMLInputElement | HTMLSelectElement).disabled = options.disabled;
    }
    if (options.maxLength !== undefined && 'maxLength' in node) {
      (node as HTMLInputElement).maxLength = options.maxLength;
    }
    if (options.min !== undefined && 'min' in node) {
      (node as HTMLInputElement).min = options.min;
    }
    if (options.max !== undefined && 'max' in node) {
      (node as HTMLInputElement).max = options.max;
    }
    if (options.step !== undefined && 'step' in node) {
      (node as HTMLInputElement).step = options.step;
    }
    if (options.checked !== undefined && 'checked' in node) {
      (node as HTMLInputElement).checked = options.checked;
    }
    if (options.on) {
      for (const [eventName, handler] of Object.entries(options.on)) {
        if (handler) {
          node.addEventListener(eventName, handler as EventListener);
        }
      }
    }
  }

  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }

  // Apply value & ref AFTER appending children so <select> elements honor their initial value
  // once <option> elements exist in the DOM.
  if (options) {
    if (options.value !== undefined && 'value' in node) {
      (node as HTMLInputElement | HTMLSelectElement).value = options.value;
    }
    if (options.ref) {
      options.ref(node);
    }
  }

  return node;
}

export function clearChildren(container: HTMLElement): void {
  container.textContent = '';
}

// BUG-12 fix: Modern Clipboard API with safe graceful failure.
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below if permission denied.
  }
  return false;
}

export function generateRoomCode(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += chars[(buf[i] ?? 0) % chars.length] ?? 'A';
  }
  return code;
}

