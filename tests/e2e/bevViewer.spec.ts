import { expect, test, type Page } from '@playwright/test'
import { openMockFiles } from './tauriMock'
import type { RtPlanBeam, RtPlanBevInfo, RtPlanControlPoint, RtPlanNumber } from '../../src/types/dicom'

function angle(value?: number, inherited = false): RtPlanNumber {
  return { value, inherited, unreadable: false }
}

function controlPoint(index: number, halfWidth: number): RtPlanControlPoint {
  return {
    control_point_index: index,
    gantry_angle: angle(0), collimator_angle: angle(0), couch_angle: angle(0),
    table_top_eccentric_angle: angle(), table_top_pitch_angle: angle(), table_top_roll_angle: angle(),
    gantry_pitch_angle: angle(), gimbal_pan_angle: angle(), gimbal_tilt_angle: angle(),
    gantry_rotation_direction: { inherited: false, unreadable: false },
    collimator_rotation_direction: { inherited: false, unreadable: false },
    couch_rotation_direction: { inherited: false, unreadable: false },
    cumulative_meterset_weight: angle(), nominal_beam_energy: angle(), dose_rate_set: angle(),
    isocenter_position: { inherited: false, unreadable: false }, source_to_surface_distance: angle(),
    table_top_vertical_position: angle(), table_top_longitudinal_position: angle(), table_top_lateral_position: angle(),
    devices: [
      { device_type: 'X', positions: [-halfWidth, halfWidth], inherited: false },
      { device_type: 'Y', positions: [-50, 50], inherited: false },
    ],
  }
}

const BEAM: RtPlanBeam = {
  beam_index: 0, beam_number: 1, has_gimbal: false, devices: [], control_points: [], metersets: [],
  source_axis_distance: angle(), final_cumulative_meterset_weight: angle(), number_of_control_points: angle(),
  number_of_wedges: angle(), number_of_compensators: angle(), number_of_boli: angle(), number_of_blocks: angle(),
}

const info: RtPlanBevInfo = {
  supported: true, modality: 'RTPLAN', beams: [
    { ...BEAM, control_points: [controlPoint(0, 100), controlPoint(1, 220)] },
    { ...BEAM, beam_index: 1, beam_number: 2, devices: [{ device_type: 'MLCX', leaf_position_boundaries: [-300, 300] }],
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
      { ...BEAM, devices: [{ device_type: 'MLCX', leaf_position_boundaries: [-10, 0, 10] }],
        control_points: [point([yJaw, mlc]), { ...point([yJaw, mlc]), collimator_angle: angle(45) }] },
      { ...BEAM, beam_index: 1, beam_number: 2, devices: [{ device_type: 'MLCX', leaf_position_boundaries: [] }],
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

const HEAD_FIRST: RtPlanBeam = { ...BEAM, patient_position: 'HFS', source_axis_distance: angle(1000) }

test('the direction of the beam follows the control point', async ({ page }) => {
  const point = (index: number, gantry: number, direction: string): RtPlanControlPoint => ({
    ...controlPoint(index, 100), gantry_angle: angle(gantry), gantry_rotation_direction: { value: direction, inherited: false, unreadable: false },
  })
  await openBev(page, {
    supported: true, modality: 'RTPLAN', beams: [{
      ...HEAD_FIRST,
      control_points: [point(0, 270, 'CW'), point(1, 90, 'NONE')],
    }],
  })
  const figure = page.getByRole('group', { name: 'Beam direction' })
  const axis = figure.getByTestId('beam-axis')
  const edge = (name: string) => page.getByTestId('bev-orientation').locator(`[data-edge="${name}"]`)
  await expect(page.getByText('270° → 90° CW', { exact: true })).toBeVisible()
  await expect(edge('top')).toHaveText('H')
  await expect(edge('right')).toHaveText('A')
  await expect(page.getByRole('group', { name: 'Patient seen from the source' })).toBeVisible()
  await expect(figure.getByTestId('beam-field')).toHaveCount(1)
  await expect(figure.getByTestId('beam-arc').first()).toBeVisible()
  await page.getByRole('button', { name: 'Front', exact: true }).click()
  // From the foot end of the couch, gantry 270 is on the left and gantry 90 on the right.
  expect(Number(await axis.getAttribute('x1'))).toBeCloseTo(-55)
  await page.locator('select').nth(1).selectOption('1')
  await expect(edge('right')).toHaveText('P')
  expect(Number(await axis.getAttribute('x1'))).toBeCloseTo(55)
  // Dragging turns the room, and the view stays when the control point changes.
  const box = (await figure.boundingBox())!
  await page.mouse.move(box.x + 100, box.y + 100)
  await page.mouse.down()
  await page.mouse.move(box.x + 160, box.y + 100, { steps: 3 })
  await page.mouse.up()
  expect(Number(await axis.getAttribute('x1'))).toBeCloseTo(55 * Math.cos(Math.PI / 6), 1)
})

test('OXRAY beams show the ring and the gimbal', async ({ page }) => {
  await openBev(page, {
    supported: true, modality: 'RTPLAN', beams: [{
      ...HEAD_FIRST, has_gimbal: true,
      control_points: [{ ...controlPoint(0, 100), couch_angle: angle(20), gimbal_pan_angle: angle(2.5), gimbal_tilt_angle: angle(357.5) }],
    }],
  })
  const figure = page.getByRole('group', { name: 'Beam direction' })
  await expect(figure.locator('[data-part="ring"]').first()).toBeVisible()
  await expect(figure.locator('[data-part="stand"]')).toHaveCount(0)
  const value = (name: string) => page.locator('dt', { hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]')
  await expect(value('Ring')).toHaveText('20°')
  await expect(value('Couch')).toHaveCount(0)
  await expect(value('Gimbal Pan')).toHaveText('2.5°')
  await expect(value('Gimbal Tilt')).toHaveText('-2.5°')
})

test('what the plan does not say about the direction is reported, not assumed', async ({ page }) => {
  const unreadable: RtPlanNumber = { inherited: false, unreadable: true }
  await openBev(page, {
    supported: true, modality: 'RTPLAN', beams: [{
      ...BEAM,
      control_points: [controlPoint(0, 100), { ...controlPoint(1, 100), gantry_angle: unreadable, collimator_angle: angle() }],
    }],
  })
  const figure = page.getByRole('group', { name: 'Beam direction' })
  await expect(page.getByText('Patient Position is missing', { exact: true })).toBeVisible()
  await expect(page.getByTestId('bev-orientation')).toHaveCount(0)
  await expect(figure.locator('[data-part="couch"]').first()).toBeVisible()
  await expect(figure.locator('[data-part="patient"]')).toHaveCount(0)
  await page.locator('select').nth(1).selectOption('1')
  await expect(figure).toHaveCount(0)
  await expect(page.getByTestId('beam-direction-problems')).toContainText('Gantry Angle cannot be read')
  await expect(page.getByText('field drawn unrotated', { exact: false })).toBeVisible()
})

test('weights that contradict each other are reported', async ({ page }) => {
  const point = (index: number, weight: number) => ({ ...controlPoint(index, 100), cumulative_meterset_weight: angle(weight) })
  await openBev(page, {
    supported: true, modality: 'RTPLAN', beams: [{
      ...HEAD_FIRST, dosimeter_unit: 'MU', final_cumulative_meterset_weight: angle(2),
      metersets: [{ fraction_group_number: 1, beam_meterset: angle(200), beam_dose: angle() }],
      control_points: [point(0, 1.5), point(1, 1)],
    }],
  })
  const value = (name: string) => page.locator('dt', { hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]')
  await expect(value('Cumulative Percent')).toHaveText('75% (calculated)')
  await expect(value('Meterset to Next')).toHaveText('Inconsistent weights')
})

test('parameters of the beam and control point are shown, with calculated metersets marked', async ({ page }) => {
  const point = (index: number, weight: number, inherited: boolean): RtPlanControlPoint => ({
    ...controlPoint(index, 100), cumulative_meterset_weight: angle(weight), nominal_beam_energy: angle(6, inherited),
    isocenter_position: { value: [1.5, -2, 3], inherited, unreadable: false },
  })
  await openBev(page, {
    supported: true, modality: 'RTPLAN', beams: [{
      ...HEAD_FIRST, radiation_type: 'PHOTON', dosimeter_unit: 'MU', final_cumulative_meterset_weight: angle(1),
      metersets: [{ fraction_group_number: 1, beam_meterset: angle(200), beam_dose: angle(1.8) }],
      control_points: [point(0, 0, false), point(1, 0.25, true), point(2, 1, true)],
    }],
  })
  const value = (section: string, name: string) => page.getByRole('region', { name: section })
    .locator('dt', { hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]')
  await page.locator('select').nth(1).selectOption('1')
  await expect(value('Control Point Parameters', 'Energy')).toHaveText('6 MV (inherited)')
  await expect(value('Control Point Parameters', 'Cumulative Weight')).toHaveText('0.25')
  await expect(value('Control Point Parameters', 'Cumulative Percent')).toHaveText('25% (calculated)')
  await expect(value('Control Point Parameters', 'Cumulative Meterset')).toHaveText('50 MU (calculated)')
  await expect(value('Control Point Parameters', 'Meterset to Next')).toHaveText('150 MU (calculated)')
  await expect(value('Beam Parameters', 'Beam Meterset')).toHaveText('200 MU')
  await expect(value('Control Point Parameters', 'Isocenter')).toBeHidden()
  await page.getByRole('region', { name: 'Control Point Parameters' }).getByText('More', { exact: true }).click()
  await expect(value('Control Point Parameters', 'Isocenter')).toBeVisible()
  await expect(value('Control Point Parameters', 'Isocenter')).toHaveText('1.5, -2, 3 mm (inherited)')
  await expect(value('Control Point Parameters', 'Jaw X')).toHaveText('-100, 100 mm')
  // The list stays open when the control point changes.
  await page.locator('select').nth(1).selectOption('2')
  await expect(value('Control Point Parameters', 'Isocenter')).toBeVisible()
  await expect(value('Control Point Parameters', 'Meterset to Next')).toHaveText('-')
})

test('a machine named OXRAY without gimbal angles is reported above the figure', async ({ page }) => {
  const named = (beam: Partial<RtPlanBeam>): RtPlanBeam => ({ ...HEAD_FIRST, machine_name: 'OXRAY', control_points: [controlPoint(0, 100)], ...beam })
  const gimbal = { ...controlPoint(0, 100), gimbal_pan_angle: angle(0), gimbal_tilt_angle: angle(0) }
  await openBev(page, {
    supported: true, modality: 'RTPLAN',
    beams: [named({ control_points: [controlPoint(0, 100), { ...controlPoint(1, 100), gantry_angle: angle() }] }), named({ beam_index: 1, beam_number: 2, has_gimbal: true, control_points: [gimbal] })],
  })
  const figure = page.getByRole('group', { name: 'Beam direction' })
  const notice = page.getByText('Possibly an OXRAY beam (machine name: OXRAY)', { exact: false })
  await expect(notice).toBeInViewport({ ratio: 1 })
  await expect(notice).toContainText('Drawn as a conventional linac')
  await expect(figure.locator('[data-part="stand"]').first()).toBeVisible()
  // It is about the beam, so it stays when the control point has no figure.
  await page.locator('select').nth(1).selectOption('1')
  await expect(page.getByTestId('beam-direction-problems')).toBeVisible()
  await expect(notice).toBeInViewport({ ratio: 1 })
  await expect(notice).not.toContainText('Drawn as')
  await page.locator('select').nth(0).selectOption('1')
  await expect(notice).toHaveCount(0)
  await expect(figure.locator('[data-part="ring"]').first()).toBeVisible()
})
