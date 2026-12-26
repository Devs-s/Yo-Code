import * as vscode from 'vscode';
import { CONFIG_SECTION } from './constants';
import { DetailLevel } from './core/description';
import { CustomLanguageEntry } from './core/languages';

export type UpdateMode = 'auto' | 'ask' | 'off';

export interface Settings {
  enabled: boolean;
  annotateOnView: boolean;
  annotateOnSave: boolean;
  scanOnStartup: boolean;
  useAI: boolean;
  modelFamily: string;
  detail: DetailLevel;
  maxHeaderLines: number;
  wrapColumn: number;
  maxSnippetChars: number;
  maxFileKb: number;
  saveAfterEdit: boolean;
  skipGenerated: boolean;
  excludeGlobs: string[];
  excludeLanguages: string[];
  customLanguages: CustomLanguageEntry[];
  respectGitignore: boolean;
  bulkConcurrency: number;
  bulkUseAI: boolean;
  autoUpdate: UpdateMode;
  updateRepository: string;
  updateCheckHours: number;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export function getSettings(): Settings {
  const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
  const detail = cfg.get<string>('detail', 'comprehensive');
  const update = cfg.get<string>('autoUpdate', 'auto');
  return {
    enabled: cfg.get<boolean>('enabled', true),
    annotateOnView: cfg.get<boolean>('annotateOnView', true),
    annotateOnSave: cfg.get<boolean>('annotateOnSave', true),
    scanOnStartup: cfg.get<boolean>('scanOnStartup', false),
    useAI: cfg.get<boolean>('useAI', true),
    modelFamily: cfg.get<string>('modelFamily', '').trim(),
    detail: detail === 'brief' || detail === 'standard' || detail === 'detailed' ? detail : 'comprehensive',
    maxHeaderLines: clamp(cfg.get<number>('maxHeaderLines', 400), 20, 5000),
    wrapColumn: clamp(cfg.get<number>('wrapColumn', 80), 40, 160),
    maxSnippetChars: clamp(cfg.get<number>('maxSnippetChars', 24000), 1000, 200000),
    maxFileKb: clamp(cfg.get<number>('maxFileKb', 512), 1, 20000),
    saveAfterEdit: cfg.get<boolean>('saveAfterEdit', true),
    skipGenerated: cfg.get<boolean>('skipGenerated', true),
    excludeGlobs: cfg.get<string[]>('excludeGlobs', []),
    excludeLanguages: cfg.get<string[]>('excludeLanguages', ['markdown']),
    customLanguages: cfg.get<CustomLanguageEntry[]>('customLanguages', []),
    respectGitignore: cfg.get<boolean>('respectGitignore', true),
    bulkConcurrency: clamp(cfg.get<number>('bulkConcurrency', 8), 1, 32),
    bulkUseAI: cfg.get<boolean>('bulkUseAI', false),
    autoUpdate: update === 'ask' || update === 'off' ? update : 'auto',
    updateRepository: cfg.get<string>('updateRepository', 'Devs-s/Yo-Code').trim(),
    updateCheckHours: clamp(cfg.get<number>('updateCheckHours', 6), 1, 168),
  };
}

export async function updateSetting(key: string, value: unknown, target: vscode.ConfigurationTarget): Promise<void> {
  await vscode.workspace.getConfiguration(CONFIG_SECTION).update(key, value, target);
}
