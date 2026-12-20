import * as vscode from 'vscode';
import { CONFIG_SECTION } from './constants';
import { DetailLevel } from './core/description';

export interface Settings {
  enabled: boolean;
  annotateOnView: boolean;
  annotateOnSave: boolean;
  scanOnStartup: boolean;
  useAI: boolean;
  modelFamily: string;
  detail: DetailLevel;
  wrapColumn: number;
  maxSnippetChars: number;
  maxFileKb: number;
  saveAfterEdit: boolean;
  excludeGlobs: string[];
  excludeLanguages: string[];
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export function getSettings(): Settings {
  const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
  const detail = cfg.get<string>('detail', 'standard');
  return {
    enabled: cfg.get<boolean>('enabled', true),
    annotateOnView: cfg.get<boolean>('annotateOnView', true),
    annotateOnSave: cfg.get<boolean>('annotateOnSave', true),
    scanOnStartup: cfg.get<boolean>('scanOnStartup', false),
    useAI: cfg.get<boolean>('useAI', true),
    modelFamily: cfg.get<string>('modelFamily', '').trim(),
    detail: detail === 'brief' || detail === 'detailed' ? detail : 'standard',
    wrapColumn: clamp(cfg.get<number>('wrapColumn', 80), 40, 160),
    maxSnippetChars: clamp(cfg.get<number>('maxSnippetChars', 12000), 1000, 200000),
    maxFileKb: clamp(cfg.get<number>('maxFileKb', 512), 1, 20000),
    saveAfterEdit: cfg.get<boolean>('saveAfterEdit', true),
    excludeGlobs: cfg.get<string[]>('excludeGlobs', []),
    excludeLanguages: cfg.get<string[]>('excludeLanguages', ['markdown']),
  };
}

export async function updateSetting(key: string, value: unknown, target: vscode.ConfigurationTarget): Promise<void> {
  await vscode.workspace.getConfiguration(CONFIG_SECTION).update(key, value, target);
}
