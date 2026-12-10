import { expect, type Page } from '@playwright/test'
import { files, FILE_A, FILE_B, FILE_C } from './fixtures'
import type { DicomFileContent } from '../../src/types/dicom'

export async function openMockFiles(
  page: Page,
  fixtureFiles: Record<string, DicomFileContent> = files,
  viewerResponses: Record<string, unknown> = {},
  // Whole values of previews, by file and key (see src/data/fullValues.ts).
  fullValues: Record<string, Record<string, string>> = {},
  options: {
    // Saving these files fails with the message given.
    saveErrors?: Record<string, string>
    // Opening or saving these files answers after this many milliseconds.
    delays?: Record<string, number>
  } = {},
) {
  // Inject the official Tauri mocks before React mounts; production code is untouched.
  await page.route('**/src/main.tsx', async (route) => {
    const response = await route.fetch()
    const setup = `
      import { mockIPC, mockWindows } from '/node_modules/@tauri-apps/api/mocks.js';
      import { encodeOpenedFile } from '/tests/e2e/wire.ts';
      mockWindows('main');
      const fixtureFiles = ${JSON.stringify(fixtureFiles)};
      const viewerResponses = ${JSON.stringify(viewerResponses)};
      const fullValues = ${JSON.stringify(fullValues)};
      const saveErrors = ${JSON.stringify(options.saveErrors ?? {})};
      const delays = ${JSON.stringify(options.delays ?? {})};
      const answerLater = (path) => new Promise((resolve) => setTimeout(resolve, delays[path] ?? 0));
      window.__testIpcCalls = [];
      mockIPC(async (command, args) => {
        window.__testIpcCalls.push({ command, args });
        if (command in viewerResponses) {
          const response = viewerResponses[command];
          return structuredClone(command === 'get_dicom_frame_pixels' ? response[args.frameIndex] : response);
        }
        switch (command) {
          case 'plugin:app|version': return '0.1.13';
          case 'take_launch_file_paths': return [];
          case 'plugin:dialog|open': return ${JSON.stringify([FILE_A, FILE_B, FILE_C])};
          case 'open_dicom_file': {
            await answerLater(args.path);
            const file = fixtureFiles[args.path];
            if (!file) throw new Error('Unknown fixture: ' + args.path);
            // As the backend sends it (see src-tauri/src/dicom/wire.rs).
            return encodeOpenedFile(structuredClone(file));
          }
          case 'get_full_value': {
            const value = fullValues[args.path]?.[args.key];
            if (value === undefined) throw new Error('Unknown whole value: ' + args.path + ' ' + args.key);
            return value;
          }
          case 'set_current_dicom_file': return null;
          case 'save_dicom_file':
            await answerLater(args.path);
            if (args.path in saveErrors) throw saveErrors[args.path];
            return null;
          case 'validate_value': {
            // SH success/failure only; actual VR rules are tested in Rust.
            const valid = args.vr !== 'SH' || args.value.length <= 16;
            return { valid, message: valid ? undefined : 'SH must be 16 characters or fewer' };
          }
          default: throw new Error('Unmocked Tauri command: ' + command);
        }
      }, { shouldMockEvents: true });
    `
    await route.fulfill({ response, body: setup + await response.text(), contentType: 'application/javascript' })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByRole('button', { name: 'no-machine.dcm', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'plan-a.dcm', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Taglet - plan-a.dcm' })).toBeVisible()
}

export async function savedNodes(page: Page, filePath: string) {
  // Verify the real frontend's save payload, without writing to disk.
  const previousCount = await page.evaluate((path) => {
    const calls = (window as unknown as { __testIpcCalls: Array<{ command: string; args: { path?: string } }> }).__testIpcCalls
    return calls.filter((call) => call.command === 'save_dicom_file' && call.args.path === path).length
  }, filePath)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => page.evaluate((path) => {
    const calls = (window as unknown as { __testIpcCalls: Array<{ command: string; args: { path?: string; nodes?: unknown } }> }).__testIpcCalls
    return calls.filter((call) => call.command === 'save_dicom_file' && call.args.path === path).length
  }, filePath)).toBeGreaterThan(previousCount)
  return page.evaluate((path) => {
    const calls = (window as unknown as { __testIpcCalls: Array<{ command: string; args: { path?: string; nodes?: unknown } }> }).__testIpcCalls
    return calls.filter((call) => call.command === 'save_dicom_file' && call.args.path === path).at(-1)!.args.nodes
  }, filePath)
}
