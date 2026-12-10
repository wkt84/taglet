import { expect, test, type Page } from '@playwright/test'
import { BEAMS, MACHINE, FILE_A, FILE_B, FILE_C, files } from './fixtures'
import { openMockFiles, savedNodes } from './tauriMock'
import { findTagOccurrences } from '../../src/data/batchEdit'
import type { DicomNode } from '../../src/types/dicom'

function row(page: Page, path: string[]) {
  return page.locator(`tr[data-row-path="${path.map(encodeURIComponent).join('/')}"]`)
}

async function openBatch(page: Page, contextMenu = false) {
  await row(page, [BEAMS]).click()
  await row(page, [BEAMS, 'Item#0']).click()
  const machineRow = row(page, [BEAMS, 'Item#0', MACHINE])
  if (contextMenu) {
    await machineRow.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Batch edit this tag…' }).click()
  } else {
    await machineRow.getByText('Treatment Machine Name', { exact: true }).click()
    await page.getByRole('button', { name: 'Batch Edit', exact: true }).click()
  }
  return page.getByRole('dialog', { name: 'Batch Edit Tag' })
}

test.beforeEach(async ({ page }) => {
  await openMockFiles(page)
})

test('private values and creators allow single edits but cannot open batch editing', async ({ page }) => {
  for (const tag of ['(0019,0010)', '(0019,1001)']) {
    const privateRow = row(page, [tag]);
    await privateRow.getByText('[Private]', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Batch Edit', exact: true })).toBeDisabled();
    await privateRow.click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Batch edit this tag…' })).toHaveCount(0);
  }
  await row(page, ['(0019,1001)']).getByRole('button', { name: 'PRIVATE_VALUE', exact: true }).click();
  await expect(row(page, ['(0019,1001)']).getByRole('textbox')).toHaveValue('PRIVATE_VALUE');
  await row(page, ['(0019,1001)']).getByRole('textbox').press('Escape');
})

test('parent Sequence scope changes all Beams while individual exclusions preserve other values', async ({ page }) => {
  const dialog = await openBatch(page)
  await expect(dialog.getByLabel('Scope')).toHaveValue(JSON.stringify([BEAMS]))
  await expect(dialog.getByText('Item #1 (Beam 1 · BEAM_1)', { exact: false })).toBeVisible()
  await dialog.getByLabel('New value').fill('NEW_MACHINE')
  await expect(dialog.getByRole('button', { name: 'Apply 2 changes' })).toBeEnabled()
  await dialog.getByRole('row').filter({ hasText: 'BEAM_2' }).getByRole('checkbox').uncheck()
  await dialog.getByRole('button', { name: 'Apply 1 changes' }).click()
  await expect(dialog).not.toBeVisible()
  await expect(row(page, [BEAMS, 'Item#0', MACHINE]).getByRole('button', { name: 'NEW_MACHINE' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'plan-a.dcm*', exact: true })).toBeVisible()
  const nodes = await savedNodes(page, FILE_A) as DicomNode[]
  expect(findTagOccurrences(nodes, MACHINE).map(({ element }) => element.value)).toEqual(['ROOT_MACHINE', 'NEW_MACHINE', 'MACHINE_2', 'OTHER_MACHINE'])
  await expect(page.getByRole('button', { name: 'plan-b.dcm', exact: true })).toBeVisible()
})

test('context menu and entire dataset scope include matching tags in separate Sequences', async ({ page }) => {
  const dialog = await openBatch(page, true)
  await dialog.getByLabel('Scope').selectOption('[]')
  await dialog.getByLabel('New value').fill('ALL_MACHINES')
  await dialog.getByRole('button', { name: 'Apply 4 changes' }).click()
  await expect(dialog).not.toBeVisible()
  const nodes = await savedNodes(page, FILE_A) as DicomNode[]
  expect(findTagOccurrences(nodes, MACHINE).map(({ element }) => element.value)).toEqual(Array(4).fill('ALL_MACHINES'))
})

test('multiple files match differing Beam counts, skip missing tags and keep changes unsaved', async ({ page }) => {
  const dialog = await openBatch(page)
  await dialog.getByLabel('Files').selectOption('multiple')
  await dialog.getByRole('button', { name: 'Select all files' }).click()
  await dialog.getByLabel('New value').fill('NEW_MACHINE')
  await expect(dialog.getByText('Preview · 5 changes in 2 files')).toBeVisible()
  await expect(dialog.getByText('/fixtures/no-machine.dcm — No matching tags in this scope.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Apply 5 changes' }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.getByRole('button', { name: 'plan-a.dcm*', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'plan-b.dcm*', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'no-machine.dcm', exact: true })).toBeVisible()
  const a = await savedNodes(page, FILE_A) as DicomNode[]
  expect(findTagOccurrences(a, MACHINE, [BEAMS]).map(({ element }) => element.value)).toEqual(Array(2).fill('NEW_MACHINE'))
  await page.getByRole('button', { name: 'plan-b.dcm*', exact: true }).click()
  const b = await savedNodes(page, FILE_B) as DicomNode[]
  expect(findTagOccurrences(b, MACHINE, [BEAMS]).map(({ element }) => element.value)).toEqual(Array(3).fill('NEW_MACHINE'))
})

test('validation errors apply nothing and a corrected empty value can clear tags', async ({ page }) => {
  const dialog = await openBatch(page)
  await dialog.getByLabel('New value').fill('THIS_VALUE_IS_TOO_LONG')
  await dialog.getByRole('button', { name: 'Apply 2 changes' }).click()
  await expect(dialog.getByRole('alert')).toContainText('SH must be 16 characters or fewer')
  await expect(page.getByRole('button', { name: 'plan-a.dcm', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  let nodes = await savedNodes(page, FILE_A) as DicomNode[]
  expect(findTagOccurrences(nodes, MACHINE, [BEAMS]).map(({ element }) => element.value)).toEqual(['MACHINE_1', 'MACHINE_2'])
  // The original selected row remains expanded, so use the toolbar to reopen.
  await page.getByRole('button', { name: 'Batch Edit', exact: true }).click()
  await dialog.getByLabel('New value').fill('')
  await dialog.getByRole('button', { name: 'Apply 2 changes' }).click()
  await expect(dialog).not.toBeVisible()
  nodes = await savedNodes(page, FILE_A) as DicomNode[]
  expect(findTagOccurrences(nodes, MACHINE, [BEAMS]).map(({ element }) => element.value)).toEqual(['', ''])
})

function ipcCalls(page: Page, command: string) {
  return page.evaluate((wanted) => (window as unknown as { __testIpcCalls: Array<{ command: string; args: { path?: string | null; nodes?: unknown } }> }).__testIpcCalls
    .filter((call) => call.command === wanted), command)
}

test('saving after applying saves each changed file and keeps the active file current', async ({ page }) => {
  const dialog = await openBatch(page)
  await dialog.getByLabel('Files').selectOption('multiple')
  await dialog.getByRole('button', { name: 'Select all files' }).click()
  await dialog.getByLabel('New value').fill('NEW_MACHINE')
  await expect(dialog.getByText('Changes remain unsaved.', { exact: false })).toBeVisible()
  await dialog.getByLabel('Save after applying').check()
  await dialog.getByRole('button', { name: 'Apply 5 changes and save 2 files' }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.getByRole('button', { name: 'plan-a.dcm', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'plan-b.dcm', exact: true })).toBeVisible()
  const saves = await ipcCalls(page, 'save_dicom_file')
  expect(saves.map((call) => call.args.path)).toEqual([FILE_A, FILE_B])
  const b = saves[1].args.nodes as DicomNode[]
  expect(findTagOccurrences(b, MACHINE, [BEAMS]).map(({ element }) => element.value)).toEqual(Array(3).fill('NEW_MACHINE'))
  // The file without the tag is not saved, and the viewers read the active file again.
  expect((await ipcCalls(page, 'set_current_dicom_file')).at(-1)!.args.path).toBe(FILE_A)
})

test('files that cannot be saved stay unsaved and say why', async ({ page }) => {
  await openMockFiles(page, undefined, {}, {}, { saveErrors: { [FILE_A]: 'Cannot save: the file changed on disk.' } })
  // Another unsaved change in plan-b.dcm, which saving it saves too.
  await page.getByRole('button', { name: 'plan-b.dcm', exact: true }).click()
  await row(page, [MACHINE]).getByRole('button', { name: 'ROOT_MACHINE' }).click()
  await row(page, [MACHINE]).getByRole('textbox').fill('EDITED_ROOT')
  await row(page, [MACHINE]).getByRole('textbox').press('Enter')
  await page.getByRole('button', { name: 'plan-a.dcm', exact: true }).click()
  const dialog = await openBatch(page)
  await dialog.getByLabel('Files').selectOption('multiple')
  await dialog.getByRole('button', { name: 'Select all files' }).click()
  await dialog.getByLabel('New value').fill('NEW_MACHINE')
  await dialog.getByLabel('Save after applying').check()
  await expect(dialog.getByText('Also saves the other unsaved changes in plan-b.dcm.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Apply 5 changes and save 2 files' }).click()
  await expect(dialog).not.toBeVisible()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Saved 1 of 2 changed files.')
  await expect(alert).toContainText('- /fixtures/plan-a.dcm: Cannot save: the file changed on disk.')
  await expect(page.getByRole('button', { name: 'plan-a.dcm*', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'plan-b.dcm', exact: true })).toBeVisible()
  const b = (await ipcCalls(page, 'save_dicom_file')).at(-1)!.args.nodes as DicomNode[]
  expect(findTagOccurrences(b, MACHINE).map(({ element }) => element.value)).toEqual(['EDITED_ROOT', ...Array(3).fill('NEW_MACHINE'), 'OTHER_MACHINE'])
})

test('files opened while saving after applying become active and current once the save is done', async ({ page }) => {
  const opened = '/fixtures/opened-meanwhile.dcm'
  await openMockFiles(page, { ...files, [opened]: files[FILE_C] }, {}, {}, { delays: { [FILE_A]: 300, [opened]: 400 } })
  const dialog = await openBatch(page)
  await dialog.getByLabel('New value').fill('NEW_MACHINE')
  await dialog.getByLabel('Save after applying').check()
  await dialog.getByRole('button', { name: 'Apply 2 changes and save 1 file' }).click()
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeVisible()
  // As the operating system asks to open a file while saving.
  await page.evaluate(async (path) => {
    const { emit } = await import('/node_modules/@tauri-apps/api/event.js')
    await emit('taglet://open-files', [path])
  }, opened)
  await expect(page.getByRole('heading', { name: 'Taglet - opened-meanwhile.dcm' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'plan-a.dcm', exact: true })).toBeVisible()
  // The backend's current file, which the viewers read, is the active one.
  const current = await page.evaluate(() => (window as unknown as { __testIpcCalls: Array<{ command: string; args: { path?: string | null } }> }).__testIpcCalls
    .filter((call) => call.command === 'set_current_dicom_file' || call.command === 'open_dicom_file')
    .at(-1)!.args.path)
  expect(current).toBe(opened)
})

test('saving while a file opened meanwhile is still opening waits, and keeps the active file current', async ({ page }) => {
  const opened = '/fixtures/opened-meanwhile.dcm'
  await openMockFiles(page, { ...files, [opened]: files[FILE_C] }, {}, {}, { delays: { [FILE_A]: 300, [opened]: 800 } })
  const dialog = await openBatch(page)
  await dialog.getByLabel('New value').fill('NEW_MACHINE')
  await dialog.getByLabel('Save after applying').check()
  await dialog.getByRole('button', { name: 'Apply 2 changes and save 1 file' }).click()
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeVisible()
  await page.evaluate(async (path) => {
    const { emit } = await import('/node_modules/@tauri-apps/api/event.js')
    await emit('taglet://open-files', [path])
  }, opened)
  await expect(dialog).not.toBeVisible()
  // The file is still opening: Save waits until it is open, and then saves it.
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Taglet - opened-meanwhile.dcm' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  const calls = await page.evaluate(() => (window as unknown as { __testIpcCalls: Array<{ command: string; args: { path?: string | null } }> }).__testIpcCalls)
  expect(calls.filter((call) => call.command === 'save_dicom_file').map((call) => call.args.path)).toEqual([FILE_A, opened])
  const current = calls.filter((call) => call.command === 'set_current_dicom_file' || call.command === 'open_dicom_file').at(-1)!.args.path
  expect(current).toBe(opened)
})
