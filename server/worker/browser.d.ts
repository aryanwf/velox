// Types from src/core are used here, and two of the files behind them speak of the browser. None of that code is bundled.
interface ImportMeta {
  readonly env: { readonly DEV: boolean };
}
declare const localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void };
