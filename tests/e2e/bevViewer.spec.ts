import { expect, test, type Page } from '@playwright/test'
import { openMockFiles } from './tauriMock'
import type { RtPlanBevInfo, RtPlanControlPoint } from '../../src/types/dicom'

function controlPoint(index: number, halfWidth: number): RtPlanControlPoint {
  return {
    control_point_index: index, gantry_angle_inherited: false,
    collimator_angle_inherited: false, couch_angle_inherited: false,
    devices: [
      { device_type: 'X', positions: [-halfWidth, halfWidth], inherited: false },
      { device_type: 'Y', positions: [-50, 50], inherited: false },
    ],
  }
}

const info: RtPlanBevInfo = {
  supported: true, modality: 'RTPLAN', beams: [
    { beam_index: 0, beam_number: 1, devices: [], control_points: [controlPoint(0, 100), controlPoint(1, 220)] },
    { beam_index: 1, beam_number: 2, devices: [{ device_type: 'MLCX', leaf_position_boundaries: [-300, 300] }],
      control_points: [controlPoint(0, 80), controlPoint(1, 150)] },
  ],
}

async function openBev(page: Page, plan: RtPlanBevInfo = info) {
  await openMockFiles(page)
  // Extend the existing official Tauri mock for the BEV command only.
  await page.evaluate((bevInfo) => {
    const internals = (window as unknown as {
      __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown, options?: unknown) => Promise<unknown> }
    }).__TAURI_INTERNALS__
    const originalInvoke = internals.invoke
    internals.invoke = async (command, args, options) => command === 'get_rt_plan_bev_info'
      ? structuredClone(bevInfo) : originalInvoke(command, args, options)
  }, plan)
  await page.getByRole('button', { name: 'Viewers', exact: true }).click()
  await page.getByRole('button', { name: 'BEV Viewer', exact: true }).click()
  await expect(page.getByText('Loading RT Plan...', { exact: true })).toBeHidden()
  await expect(page.getByRole('img')).toBeVisible()
}

test('control point changes preserve physical scale even when the aperture grows', async ({ page }) => {
  await openBev(page)
  const svg = page.getByRole('img')
  await expect(svg).toContainText('+/- 300 mm')
  const jaw = svg.locator('rect[stroke="#38bdf8"]')
  const height = await jaw.getAttribute('height')
  const width = Number(await jaw.getAttribute('width'))
  const grid = await svg.locator('line').evaluateAll((lines) => lines.map((line) => line.outerHTML))
  await page.locator('select').nth(1).selectOption('1')
  await expect(svg).toContainText('+/- 300 mm')
  await expect(svg).toHaveAttribute('viewBox', '0 0 560 560')
  await expect(jaw).toHaveAttribute('height', height!)
  expect(Number(await jaw.getAttribute('width')) / width).toBeCloseTo(2.2)
  expect(await svg.locator('line').evaluateAll((lines) => lines.map((line) => line.outerHTML))).toEqual(grid)
  await page.locator('select').nth(1).selectOption('0')
  await expect(jaw).toHaveAttribute('height', height!)
})

test('manual zoom and pan survive control point changes; Fit uses the whole beam', async ({ page }) => {
  await openBev(page)
  await page.getByRole('button', { name: '+', exact: true }).click()
  const svg = page.getByRole('img')
  const box = (await svg.boundingBox())!
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y + 30, { steps: 4 })
  await page.mouse.up()
  const viewBox = await svg.getAttribute('viewBox')
  expect(viewBox).not.toBe('56 56 448 448')
  await page.locator('select').nth(1).selectOption('1')
  await expect(svg).toHaveAttribute('viewBox', viewBox!)
  await expect(page.getByText('125%', { exact: true })).toBeVisible()
  await expect(svg).toContainText('+/- 300 mm')
  await page.getByRole('button', { name: 'Fit', exact: true }).click()
  await expect(svg).toHaveAttribute('viewBox', '0 0 560 560')
  await expect(page.getByText('100%', { exact: true })).toBeVisible()
  await expect(svg).toContainText('+/- 300 mm')
})

test('all beams of a plan share the scale, zoom and pan', async ({ page }) => {
  await openBev(page)
  const svg = page.getByRole('img')
  // Beam 2 reaches +/- 300 mm with its leaf boundaries, and beam 1 already uses that range.
  await expect(svg).toContainText('+/- 300 mm')
  const jaw = svg.locator('rect[stroke="#38bdf8"]')
  const height = await jaw.getAttribute('height')
  await page.getByRole('button', { name: '+', exact: true }).click()
  const box = (await svg.boundingBox())!
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y + 30, { steps: 4 })
  await page.mouse.up()
  const viewBox = await svg.getAttribute('viewBox')
  expect(viewBox).not.toBe('56 56 448 448')
  await page.locator('select').nth(1).selectOption('1')
  await page.locator('select').nth(0).selectOption('1')
  await expect(page.locator('select').nth(1)).toHaveValue('0')
  await expect(svg).toContainText('+/- 300 mm')
  await expect(svg).toHaveAttribute('viewBox', viewBox!)
  await expect(page.getByText('125%', { exact: true })).toBeVisible()
  // Both beams have the same Y jaws, so they are drawn at the same height.
  await expect(jaw).toHaveAttribute('height', height!)
  await page.getByRole('button', { name: 'Fit', exact: true }).click()
  await expect(svg).toHaveAttribute('viewBox', '0 0 560 560')
  await page.locator('select').nth(0).selectOption('0')
  await expect(svg).toHaveAttribute('viewBox', '0 0 560 560')
})

test('jaws and leaves that the plan does not give are reported, not guessed', async ({ page }) => {
  const mlc = { device_type: 'MLCX', positions: [-20, -10, 20, 10], inherited: false }
  const yJaw = { device_type: 'ASYMY', positions: [-50, 50], inherited: false }
  const point = (devices: RtPlanControlPoint['devices']): RtPlanControlPoint => ({ ...controlPoint(0, 0), devices })
  await openBev(page, {
    supported: true, modality: 'RTPLAN', beams: [
      { beam_index: 0, beam_number: 1, devices: [{ device_type: 'MLCX', leaf_position_boundaries: [-10, 0, 10] }],
        control_points: [point([yJaw, mlc]), { ...point([yJaw, mlc]), collimator_angle: 45 }] },
      { beam_index: 1, beam_number: 2, devices: [{ device_type: 'MLCX', leaf_position_boundaries: [] }],
        control_points: [point([mlc])] },
    ],
  })
  const svg = page.getByRole('img')
  const leaves = svg.locator('rect[fill="#f59e0b66"]')
  await expect(page.getByText('X jaw: not drawn', { exact: false })).toBeVisible()
  await expect(page.getByText('Y jaw: not drawn', { exact: false })).toBeHidden()
  await expect(svg.locator('rect[stroke="#38bdf8"]')).toHaveCount(0)
  await expect(svg.locator('line[data-jaw="Y"]')).toHaveCount(2)
  await expect(svg.locator('line[data-jaw="X"]')).toHaveCount(0)
  await expect(leaves).toHaveCount(4)
  // At any collimator angle and zoom, nothing ends inside the view on the axis without jaws.
  await page.locator('select').nth(1).selectOption('1')
  for (let step = 0; step < 5; step += 1) await page.getByRole('button', { name: '-', exact: true }).click()
  await expect(page.getByText('50%', { exact: true })).toBeVisible()
  await expect(svg.locator('rect[fill="#38bdf82a"]')).toHaveCount(0)
  const view = (await svg.boundingBox())!
  for (const line of await svg.locator('line[data-jaw="Y"]').all()) {
    const box = (await line.boundingBox())!
    expect(box.x).toBeLessThan(view.x)
    expect(box.x + box.width).toBeGreaterThan(view.x + view.width)
    expect(box.y).toBeLessThan(view.y)
    expect(box.y + box.height).toBeGreaterThan(view.y + view.height)
  }
  await page.locator('select').nth(0).selectOption('1')
  await expect(page.getByText('Y jaw: not drawn', { exact: false })).toBeVisible()
  await expect(page.getByText('MLCX: not drawn', { exact: false })).toBeVisible()
  await expect(svg.locator('line[data-jaw]')).toHaveCount(0)
  await expect(svg.locator('rect[fill="#38bdf82a"]')).toHaveCount(0)
  await expect(leaves).toHaveCount(0)
})
