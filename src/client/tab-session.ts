const KEY = 'redleaf:tab-session';
const UUID = /^[a-f0-9-]{36}$/;

/** A concurrency identifier, never an authentication credential or progression save. */
export class TabSession {
  id: string;
  private instance = crypto.randomUUID();
  private channel: BroadcastChannel | null = null;

  constructor() {
    let saved: string | null = null;
    try { saved = sessionStorage.getItem(KEY); } catch { /* Storage is optional. */ }
    this.id = saved && UUID.test(saved) ? saved : crypto.randomUUID();
    this.store();
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('redleaf:tabs');
      this.channel.addEventListener('message', event => {
        if (event.data?.type === 'probe' && event.data.id === this.id && event.data.instance !== this.instance) {
          this.channel!.postMessage({ type: 'present', probe: event.data.probe });
        }
      });
    } else if ((performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type !== 'reload') {
      // Without cross-tab discovery, only a real reload may reuse a stored identifier.
      this.reset();
    }
  }

  reset(): void { this.id = crypto.randomUUID(); this.store(); }

  private store(): void {
    try { sessionStorage.setItem(KEY, this.id); } catch { /* Server fencing still protects the save. */ }
  }

  /** Duplicated tabs can inherit sessionStorage; an existing page makes the copy distinct. */
  async distinguish(): Promise<void> {
    const channel = this.channel;
    if (!channel) return;
    const probe = crypto.randomUUID();
    await new Promise<void>(resolve => {
      let timer: ReturnType<typeof setTimeout>;
      const finish = () => { clearTimeout(timer); channel.removeEventListener('message', listener); resolve(); };
      const listener = (event: MessageEvent) => {
        if (event.data?.type === 'present' && event.data.probe === probe) { this.reset(); finish(); }
      };
      channel.addEventListener('message', listener);
      timer = setTimeout(finish, 250);
      channel.postMessage({ type: 'probe', id: this.id, instance: this.instance, probe });
    });
  }
}
