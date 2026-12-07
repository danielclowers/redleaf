import type { Connection } from './connection';

export class AccountView {
  private dialog: HTMLDialogElement;
  private button: HTMLButtonElement;
  private saving = false;
  constructor(private game: Connection) {
    document.querySelector('.header-tools')!.insertAdjacentHTML('afterbegin', '<button class="quiet" id="account-button" hidden>Account</button>');
    this.button = document.querySelector<HTMLButtonElement>('#account-button')!;
    document.querySelector('#app')!.insertAdjacentHTML('beforeend', `<dialog id="account-dialog"><div class="dialog-heading"><h2>Your Redleaf account</h2><button id="close-account" type="button">Close</button></div><p id="account-intro" class="small muted"></p><form id="account-form"><label for="account-name">Player name</label><input id="account-name" name="username" autocomplete="username" maxlength="32" required><div id="current-password-field"><label for="current-password">Current password</label><input id="current-password" type="password" autocomplete="current-password" maxlength="128"></div><label for="new-password">New password</label><input id="new-password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required><label for="confirm-password">Confirm new password</label><input id="confirm-password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required><p class="small muted">Use 12–128 characters, such as a few unrelated words. Names must be unique. Updating these details preserves your settlement and signs out your other authentication sessions.</p><button class="primary wide" type="submit">Save sign-in details</button></form><p id="account-status" role="status" class="small"></p></dialog>`);
    this.dialog = document.querySelector<HTMLDialogElement>('#account-dialog')!;
    this.button.addEventListener('click', () => void this.open());
    this.el<HTMLButtonElement>('#close-account').addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('close', () => this.clearPasswords());
    this.el<HTMLFormElement>('#account-form').addEventListener('submit', event => { event.preventDefault(); void this.save(); });
    game.addEventListener('change', () => {
      this.button.hidden = !game.token;
      if (!game.token) { this.dialog.close(); this.clearPasswords(); }
    });
  }
  private el<T = HTMLElement>(s: string): T { return this.dialog.querySelector(s) as T; }
  private clearPasswords(): void { for (const input of this.dialog.querySelectorAll<HTMLInputElement>('input[type=password]')) input.value = ''; }
  private async open(): Promise<void> {
    if (this.saving) return;
    this.clearPasswords();
    this.el('#account-status').textContent = 'Loading account…';
    this.dialog.showModal();
    const token = this.game.token;
    try {
      const account = await this.game.accountRequest<{ name: string; hasPassword: boolean }>();
      if (this.game.token !== token || !this.dialog.open) return;
      this.el<HTMLInputElement>('#account-name').value = account.name;
      this.el('#current-password-field').hidden = !account.hasPassword;
      this.el<HTMLInputElement>('#current-password').required = account.hasPassword;
      this.el('#account-intro').textContent = account.hasPassword ? 'Update your name and password here. If you forget your password, ask the administrator for a recovery code.' : 'Choose a password for this existing settlement. You can then sign in directly to Redleaf without GitHub.';
      this.el('#account-status').textContent = '';
    } catch (error) { this.el('#account-status').textContent = error instanceof Error ? error.message : 'Could not load your account.'; }
  }
  private async save(): Promise<void> {
    if (this.saving) return;
    const password = this.el<HTMLInputElement>('#new-password').value;
    if (password !== this.el<HTMLInputElement>('#confirm-password').value) { this.el('#account-status').textContent = 'The new passwords do not match.'; return; }
    this.saving = true;
    const button = this.el<HTMLButtonElement>('button[type=submit]'); button.disabled = true;
    try {
      await this.game.saveAccount({ name: this.el<HTMLInputElement>('#account-name').value, password, currentPassword: this.el<HTMLInputElement>('#current-password').value });
      this.clearPasswords();
      this.el('#current-password-field').hidden = false;
      this.el<HTMLInputElement>('#current-password').required = true;
      this.el('#account-status').textContent = 'Saved. Use this name and password next time. Your settlement and permissions are preserved.';
    } catch (error) { this.el('#account-status').textContent = error instanceof Error ? error.message : 'Account details could not be saved.'; }
    finally { this.saving = false; button.disabled = false; }
  }
}
