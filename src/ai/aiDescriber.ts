import * as vscode from 'vscode';
import { Settings } from '../config';
import { AI_TIMEOUT_MS, EXTENSION_NAME, MAX_AI_CONCURRENCY } from '../constants';
import { buildPrompt, parseModelResponse } from '../core/aiFormat';
import { Description } from '../core/description';
import { Prepared } from '../core/plan';
import { Semaphore } from '../core/semaphore';

const gate = new Semaphore(MAX_AI_CONCURRENCY);

/**
 * Asks the chat model to describe the file. Returns null when the answer does
 * not follow the expected format (the caller then uses offline analysis).
 * Throws on request errors so the model provider can back off.
 */
export function describeWithAi(
  model: vscode.LanguageModelChat,
  prepared: Prepared,
  relPath: string,
  settings: Settings,
  token: vscode.CancellationToken
): Promise<Description | null> {
  return gate.run(async () => {
    const limit = Math.min(settings.maxSnippetChars, Math.max(2000, (model.maxInputTokens ?? 8000) * 3 - 3000));
    const prompt = buildPrompt(prepared.facts, relPath, prepared.body, limit, settings.detail);

    const cts = new vscode.CancellationTokenSource();
    const sub = token.onCancellationRequested(() => cts.cancel());
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      cts.cancel();
    }, AI_TIMEOUT_MS);

    try {
      const response = await model.sendRequest(
        [vscode.LanguageModelChatMessage.User(prompt)],
        { justification: `${EXTENSION_NAME} writes a description comment at the top of source files.` },
        cts.token
      );
      let text = '';
      for await (const chunk of response.text) {
        text += chunk;
      }
      return parseModelResponse(text, settings.detail);
    } catch (err) {
      if (timedOut) {
        throw new Error('the model took too long to answer');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      sub.dispose();
      cts.dispose();
    }
  });
}
