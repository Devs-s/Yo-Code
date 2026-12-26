import * as vscode from 'vscode';
import { getSettings } from '../config';
import { EXTENSION_NAME, LAST_UPDATE_CHECK_KEY, PENDING_UPDATE_KEY, SKIPPED_UPDATE_KEY } from '../constants';
import { checkForUpdate, downloadUpdate, HttpClient, LatestRelease, NodeHttpClient, REPO_PATTERN } from '../core/update';
import { Logger } from '../ui/logger';

const FIRST_CHECK_DELAY_MS = 20_000;
const POLL_MS = 30 * 60_000;

/**
 * Keeps the extension current from the GitHub releases of the configured
 * repository. All the risky work (download, checksum, identity check) lives in
 * core/update.ts; this class only decides when to run it and talks to the user.
 */
export class Updater implements vscode.Disposable {
  private timers: Array<ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>> = [];
  private running = false;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly log: Logger,
    private readonly client: HttpClient = new NodeHttpClient(false)
  ) {}

  private get current(): { name: string; publisher: string; version: string } {
    const json = this.context.extension.packageJSON as { name: string; publisher: string; version: string };
    return { name: json.name, publisher: json.publisher, version: json.version };
  }

  start(): void {
    // Never replace the copy you are developing with F5.
    if (this.context.extensionMode !== vscode.ExtensionMode.Production) {
      return;
    }
    const first = setTimeout(() => void this.check(false), FIRST_CHECK_DELAY_MS);
    const poll = setInterval(() => void this.check(false), POLL_MS);
    first.unref?.();
    poll.unref?.();
    this.timers.push(first, poll);
  }

  private isDue(): boolean {
    const last = this.context.globalState.get<number>(LAST_UPDATE_CHECK_KEY, 0);
    return Date.now() - last >= getSettings().updateCheckHours * 3_600_000;
  }

  /** @param manual true when the user asked: always check and always answer. */
  async check(manual: boolean): Promise<void> {
    const settings = getSettings();
    if (this.running || (!manual && (settings.autoUpdate === 'off' || !this.isDue()))) {
      return;
    }
    if (!REPO_PATTERN.test(settings.updateRepository)) {
      if (manual) {
        void vscode.window.showWarningMessage(`${EXTENSION_NAME}: "${settings.updateRepository}" is not a valid GitHub repository (use owner/name).`);
      }
      return;
    }
    this.running = true;
    const source = { baseUrl: 'https://github.com', repo: settings.updateRepository };
    try {
      await this.context.globalState.update(LAST_UPDATE_CHECK_KEY, Date.now());
      const result = await checkForUpdate(this.client, source, this.current.version);
      if (result.state === 'none') {
        this.log.info(`Update check: ${settings.updateRepository} has no releases yet.`);
        if (manual) {
          void vscode.window.showInformationMessage(`${EXTENSION_NAME}: no releases are published at github.com/${settings.updateRepository} yet.`);
        }
        return;
      }
      if (result.state === 'current') {
        this.log.info(`Update check: up to date (${this.current.version}).`);
        if (manual) {
          void vscode.window.showInformationMessage(`${EXTENSION_NAME} is up to date (version ${this.current.version}).`);
        }
        return;
      }

      const { latest } = result;
      if (this.context.globalState.get<string>(PENDING_UPDATE_KEY) === latest.version) {
        if (manual) {
          void this.offerReload(latest.version);
        }
        return; // already installed, waiting for a reload
      }
      if (!manual && this.context.globalState.get<string>(SKIPPED_UPDATE_KEY) === latest.version) {
        return;
      }
      this.log.info(`Update available: ${this.current.version} -> ${latest.version}`);

      if (settings.autoUpdate === 'ask' || (manual && settings.autoUpdate === 'off')) {
        const choice = await vscode.window.showInformationMessage(
          `${EXTENSION_NAME} ${latest.version} is available (you have ${this.current.version}).`,
          'Install',
          'Skip this version',
          'Release notes'
        );
        if (choice === 'Release notes') {
          void vscode.env.openExternal(vscode.Uri.parse(`${source.baseUrl}/${source.repo}/releases/tag/${latest.tag}`));
          return;
        }
        if (choice === 'Skip this version') {
          await this.context.globalState.update(SKIPPED_UPDATE_KEY, latest.version);
          return;
        }
        if (choice !== 'Install') {
          return;
        }
      }
      await this.install(source, latest);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log.info(`Update check failed: ${message}`);
      if (manual) {
        void vscode.window.showWarningMessage(`${EXTENSION_NAME}: could not check for updates (${message}).`);
      }
    } finally {
      this.running = false;
    }
  }

  private async install(source: { baseUrl: string; repo: string }, latest: LatestRelease): Promise<void> {
    const dir = vscode.Uri.joinPath(this.context.globalStorageUri, 'updates').fsPath;
    const { name, publisher } = this.current;
    const downloaded = await downloadUpdate(this.client, source, latest, { name, publisher }, dir);
    this.log.info(`Downloaded ${downloaded.version} (sha256 ${downloaded.sha256.slice(0, 12)}..., checksum ${downloaded.checksumVerified ? 'verified' : 'not published'}).`);
    await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(downloaded.path));
    await this.context.globalState.update(PENDING_UPDATE_KEY, downloaded.version);
    this.log.info(`Installed ${downloaded.version}; waiting for a reload.`);
    await this.offerReload(downloaded.version);
  }

  private async offerReload(version: string): Promise<void> {
    const choice = await vscode.window.showInformationMessage(
      `${EXTENSION_NAME} was updated to ${version}. Reload to start using it.`,
      'Reload now',
      'Later'
    );
    if (choice === 'Reload now') {
      await vscode.commands.executeCommand('workbench.action.reloadWindow');
    }
  }

  dispose(): void {
    this.timers.forEach((timer) => {
      clearTimeout(timer as ReturnType<typeof setTimeout>);
      clearInterval(timer as ReturnType<typeof setInterval>);
    });
    this.timers = [];
  }
}
