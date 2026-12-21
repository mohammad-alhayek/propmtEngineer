// API key lives in process memory only: never written, logged or returned.
// `generation` increments on every change so idempotency entries cannot cross keys.
export class KeyStore {
  #key: string | null = null;
  #generation = 0;

  set(key: string): void {
    this.#key = key;
    this.#generation++;
  }
  clear(): void {
    this.#key = null;
    this.#generation++;
  }
  get configured(): boolean {
    return this.#key !== null;
  }
  get generation(): number {
    return this.#generation;
  }
  // Only the gateway call site reads this.
  reveal(): string | null {
    return this.#key;
  }
  toJSON(): object {
    return { configured: this.configured };
  }
}
