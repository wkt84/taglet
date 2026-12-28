import { expect, test } from '@playwright/test'
import type { DicomElement, DicomNode } from '../../src/types/dicom'
import { FILE_A, files } from './fixtures'
import { openMockFiles } from './tauriMock'

const CONTROL_POINTS = '(300A,0111)'

function element(parent: string[], tag: string, vr: string, value: string, inferred_vr?: string): DicomElement {
  return {
    kind: 'Element', tag, vr, inferred_vr, value, description: '[Private]', path: [...parent, tag],
    editable: vr !== 'UN', length: value.length,
  }
}

test('private elements of known creators are named in the table and found by name', async ({ page }) => {
  const item = [CONTROL_POINTS, 'Item#0']
  const other = [CONTROL_POINTS, 'Item#1']
  const nodes: DicomNode[] = [
    {
      kind: 'Sequence', tag: CONTROL_POINTS, description: 'ControlPointSequence', length: 0, path: [CONTROL_POINTS], items: [
        [element(item, '(30FF,0010)', 'LO', 'HITACHI'), element(item, '(30FF,1000)', 'UN', '2.5', 'SH?')],
        // The creator of another item does not count.
        [element(other, '(30FF,1000)', 'UN', '1.5', 'SH?')],
      ],
    },
    element([], '(4001,0010)', 'LO', 'RAYSEARCHLABS 2.0'),
    element([], '(4001,1012)', 'SH', 'MACHINE'),
  ]
  const original = files[FILE_A]
  files[FILE_A] = { nodes, file_meta: [], warnings: [] }
  try {
    await openMockFiles(page)
  } finally {
    files[FILE_A] = original
  }
  const row = (text: string) => page.getByRole('row').filter({ hasText: text })
  await expect(row('(4001,1012)')).toContainText('[Private] InternalTreatmentMachineName')
  for (let index = 0; index < 3; index += 1) await page.getByText('▶', { exact: true }).first().click()
  await expect(row('2.5')).toContainText('[Private] GimbalPanAngle')
  await expect(row('2.5')).toContainText('DS?')
  await expect(row('1.5')).not.toContainText('Gimbal')
  await expect(row('1.5')).toContainText('SH?')

  await page.getByPlaceholder('Search tag key', { exact: false }).fill('gimbal pan')
  await expect(page.getByText('[Private] GimbalPanAngle', { exact: true })).toHaveCount(2)
})
