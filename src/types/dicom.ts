export type DicomElement = {
  kind: 'Element'
  tag: string
  vr: string
  inferred_vr?: string
  description: string
  value: string
  length: number
  path: string[]
  editable: boolean
  /** Set when `value` is only the start of a long value: the key to fetch it whole (see `data/fullValues`). */
  full_value_key?: string
}

export type DicomSequence = {
  kind: 'Sequence'
  tag: string
  description: string
  length: number
  path: string[]
  items: DicomNode[][]
  /**
   * For each item, the index of the file's item it shows, or `null` for an item added
   * since. Absent while the items are the file's, in order; set when items are removed
   * or added (see `deleteNodeAtPath` and `appendItem`).
   */
  item_sources?: (number | null)[]
}

export type DicomNode = DicomElement | DicomSequence

export type DicomFileContent = {
  file_meta: DicomNode[]
  nodes: DicomNode[]
  warnings: string[]
  /** How long reading the file took in the backend (see `data/timings`). */
  open_ms?: number
}

export type ValidationResult = {
  valid: boolean
  message?: string
}

export type DicomImageInfo = {
  has_pixel_data: boolean
  supported: boolean
  unsupported_reason?: string | null
  modality?: string | null
  sop_class_uid?: string | null
  transfer_syntax_uid?: string | null
  rows?: number | null
  columns?: number | null
  samples_per_pixel?: number | null
  photometric_interpretation?: string | null
  bits_allocated?: number | null
  bits_stored?: number | null
  high_bit?: number | null
  pixel_representation?: number | null
  number_of_frames: number
  window_center: number[]
  window_width: number[]
  rescale_intercept?: number | null
  rescale_slope?: number | null
  dose_grid_scaling?: number | null
}

export type DicomFrameImage = {
  width: number
  height: number
  frame_index: number
  rgba_base64: string
}

export type DicomFramePixels = {
  width: number
  height: number
  frame_index: number
  bits_allocated: number
  bits_stored?: number
  high_bit?: number
  pixel_representation: number
  photometric_interpretation?: string | null
  rescale_intercept: number
  rescale_slope: number
  dose_grid_scaling?: number | null
  pixel_base64: string
  min_value: number
  max_value: number
}

export type RtPlanBevInfo = {
  supported: boolean
  unsupported_reason?: string | null
  modality?: string | null
  beams: RtPlanBeam[]
}

export type RtPlanBeam = {
  beam_index: number
  beam_number?: number | null
  beam_name?: string | null
  /** Patient Position of the patient setup the beam refers to. */
  patient_position?: string | null
  description?: string | null
  beam_type?: string | null
  radiation_type?: string | null
  treatment_delivery_type?: string | null
  machine_name?: string | null
  fluence_mode?: string | null
  fluence_mode_id?: string | null
  applicator_id?: string | null
  dosimeter_unit?: string | null
  source_axis_distance: RtPlanNumber
  final_cumulative_meterset_weight: RtPlanNumber
  number_of_control_points: RtPlanNumber
  number_of_wedges: RtPlanNumber
  number_of_compensators: RtPlanNumber
  number_of_boli: RtPlanNumber
  number_of_blocks: RtPlanNumber
  /** What each fraction group says about the beam. */
  metersets: RtPlanBeamMeterset[]
  /** An OXRAY beam (O-ring machine with a gimbal): the couch angle is the angle of the ring. */
  has_gimbal: boolean
  devices: RtPlanBeamLimitingDeviceDefinition[]
  control_points: RtPlanControlPoint[]
}

export type RtPlanBeamLimitingDeviceDefinition = {
  device_type: string
  number_of_pairs?: number | null
  leaf_position_boundaries: number[]
}

export type RtPlanControlPoint = {
  control_point_index: number
  nominal_index?: number | null
  /** Not carried over from the control point before, like the source to surface distance. */
  cumulative_meterset_weight: RtPlanNumber
  nominal_beam_energy: RtPlanNumber
  dose_rate_set: RtPlanNumber
  isocenter_position: RtPlanValue<number[]>
  source_to_surface_distance: RtPlanNumber
  table_top_vertical_position: RtPlanNumber
  table_top_longitudinal_position: RtPlanNumber
  table_top_lateral_position: RtPlanNumber
  gantry_angle: RtPlanNumber
  gantry_rotation_direction: RtPlanValue<string>
  collimator_angle: RtPlanNumber
  collimator_rotation_direction: RtPlanValue<string>
  couch_angle: RtPlanNumber
  couch_rotation_direction: RtPlanValue<string>
  table_top_eccentric_angle: RtPlanNumber
  table_top_pitch_angle: RtPlanNumber
  table_top_roll_angle: RtPlanNumber
  gantry_pitch_angle: RtPlanNumber
  gimbal_pan_angle: RtPlanNumber
  gimbal_tilt_angle: RtPlanNumber
  devices: RtPlanBeamLimitingDevicePosition[]
}

export type RtPlanBeamMeterset = {
  fraction_group_number?: number | null
  beam_meterset: RtPlanNumber
  beam_dose: RtPlanNumber
}

/** The value in effect at a control point. */
export type RtPlanValue<T> = {
  value?: T | null
  /** The value comes from an earlier control point. */
  inherited: boolean
  /** The plan has a value that is not the number (or numbers) it should be. */
  unreadable: boolean
}

export type RtPlanNumber = RtPlanValue<number>

export type RtPlanBeamLimitingDevicePosition = {
  device_type: string
  positions: number[]
  inherited: boolean
}

export type RtStructInfo = {
  supported: boolean
  unsupported_reason?: string | null
  modality?: string | null
  structure_set_label?: string | null
  rois: RtStructRoi[]
  slices: RtStructSlice[]
  bounds?: RtStructBounds | null
}

export type RtStructRoi = {
  roi_number: number
  name?: string | null
  color?: [number, number, number] | null
  contour_count: number
}

export type RtStructSlice = {
  z: number
  contour_count: number
}

export type RtStructBounds = {
  min_x: number
  max_x: number
  min_y: number
  max_y: number
  min_z: number
  max_z: number
}

export type RtStructSliceContours = {
  z: number
  contours: RtStructContour[]
}

export type RtStructContour = {
  roi_number: number
  roi_name?: string | null
  color?: [number, number, number] | null
  geometric_type?: string | null
  points: RtStructPoint[]
}

export type RtStructPoint = {
  x: number
  y: number
  z: number
}

export type TableDicomRow =
  | {
      kind: 'FileMeta'
      tag: string
      description: string
      length: number
      path: string[]
      rowId: string
      depth: number
      childCount: number
      canExpand: boolean
      subRows: TableDicomRow[]
    }
  | (DicomElement & {
      rowId: string
      depth: number
      itemIndex?: number
      canExpand?: undefined
      subRows?: TableDicomRow[]
    })
  | {
      kind: 'Item'
      tag: string
      description: string
      length: number
      path: string[]
      rowId: string
      depth: number
      itemIndex: number
      childCount: number
      canExpand: boolean
      subRows: TableDicomRow[]
    }
  | (Omit<DicomSequence, 'items'> & {
      rowId: string
      depth: number
      itemIndex?: number
      canExpand: boolean
      subRows: TableDicomRow[]
      items: DicomNode[][]
    })
