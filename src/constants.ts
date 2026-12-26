/** Names shared by the VS Code layer. */
export const EXTENSION_NAME = 'yo code';
export const CONFIG_SECTION = 'yoCode';

export const COMMANDS = {
  annotateCurrentFile: 'yoCode.annotateCurrentFile',
  annotateWorkspace: 'yoCode.annotateWorkspace',
  annotateFolder: 'yoCode.annotateFolder',
  removeCurrentFile: 'yoCode.removeCurrentFile',
  removeWorkspace: 'yoCode.removeWorkspace',
  selectModel: 'yoCode.selectModel',
  toggle: 'yoCode.toggle',
  showMenu: 'yoCode.showMenu',
  showLog: 'yoCode.showLog',
  checkForUpdates: 'yoCode.checkForUpdates',
} as const;

/** How long a tab must stay in front before we summarize it, so quick tab flips cost nothing. */
export const VIEW_DELAY_MS = 1200;
export const SAVE_DEBOUNCE_MS = 800;
export const STARTUP_DELAY_MS = 2500;
export const AI_TIMEOUT_MS = 90_000;
export const MAX_AI_CONCURRENCY = 2;
export const MAX_CONSECUTIVE_FAILURES = 3;
export const OPT_OUT_KEY = 'yoCode.optedOutFiles';
export const WELCOME_KEY = 'yoCode.welcomeShown';
export const LAST_UPDATE_CHECK_KEY = 'yoCode.lastUpdateCheck';
export const PENDING_UPDATE_KEY = 'yoCode.pendingUpdateVersion';
export const SKIPPED_UPDATE_KEY = 'yoCode.skippedUpdateVersion';
