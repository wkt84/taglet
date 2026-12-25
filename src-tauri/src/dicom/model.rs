use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(tag = "kind")]
pub enum DicomNode {
    Element {
        tag: String,
        vr: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        inferred_vr: Option<String>,
        description: String,
        value: String,
        length: u32,
        path: Vec<String>,
        editable: bool,
        /// Set when `value` is only the start of a long value (#20): the key of the
        /// whole value, kept by the backend for the open file (see `previews`).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        full_value_key: Option<String>,
    },
    Sequence {
        tag: String,
        description: String,
        length: u32,
        path: Vec<String>,
        items: Vec<Vec<DicomNode>>,
        /// For each item, the index of the file's item it shows (`None` for an item
        /// added since), so that items can be removed and added while paths keep
        /// following their position. `None` when the items are the file's, in order
        /// (as read); set once items are removed or added, even all of them.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        item_sources: Option<Vec<Option<usize>>>,
    },
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DicomFileContent {
    pub file_meta: Vec<DicomNode>,
    pub nodes: Vec<DicomNode>,
    pub warnings: Vec<String>,
    /// How long reading the file took, in milliseconds (shown by test builds, #20).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub open_ms: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ValidationResult {
    pub valid: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DicomTagInfo {
    pub tag: String,
    pub vr: String,
    pub description: String,
    pub editable: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DicomImageInfo {
    pub has_pixel_data: bool,
    pub supported: bool,
    pub unsupported_reason: Option<String>,
    pub modality: Option<String>,
    pub sop_class_uid: Option<String>,
    pub transfer_syntax_uid: Option<String>,
    pub rows: Option<u32>,
    pub columns: Option<u32>,
    pub samples_per_pixel: Option<u32>,
    pub photometric_interpretation: Option<String>,
    pub bits_allocated: Option<u32>,
    pub bits_stored: Option<u32>,
    pub high_bit: Option<u32>,
    pub pixel_representation: Option<u32>,
    pub number_of_frames: u32,
    pub window_center: Vec<f64>,
    pub window_width: Vec<f64>,
    pub rescale_intercept: Option<f64>,
    pub rescale_slope: Option<f64>,
    pub dose_grid_scaling: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DicomFrameImage {
    pub width: u32,
    pub height: u32,
    pub frame_index: u32,
    pub rgba_base64: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DicomFramePixels {
    pub width: u32,
    pub height: u32,
    pub frame_index: u32,
    pub bits_allocated: u32,
    pub bits_stored: u32,
    pub high_bit: u32,
    pub pixel_representation: u32,
    pub photometric_interpretation: Option<String>,
    pub rescale_intercept: f64,
    pub rescale_slope: f64,
    pub dose_grid_scaling: Option<f64>,
    pub pixel_base64: String,
    pub min_value: f64,
    pub max_value: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtPlanBevInfo {
    pub supported: bool,
    pub unsupported_reason: Option<String>,
    pub modality: Option<String>,
    pub beams: Vec<RtPlanBeam>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtPlanBeam {
    pub beam_index: usize,
    pub beam_number: Option<i32>,
    pub beam_name: Option<String>,
    /// Patient Position of the patient setup the beam refers to.
    pub patient_position: Option<String>,
    pub description: Option<String>,
    pub beam_type: Option<String>,
    pub radiation_type: Option<String>,
    pub treatment_delivery_type: Option<String>,
    pub machine_name: Option<String>,
    pub fluence_mode: Option<String>,
    pub fluence_mode_id: Option<String>,
    pub applicator_id: Option<String>,
    pub dosimeter_unit: Option<String>,
    pub source_axis_distance: RtPlanNumber,
    pub final_cumulative_meterset_weight: RtPlanNumber,
    pub number_of_control_points: RtPlanNumber,
    pub number_of_wedges: RtPlanNumber,
    pub number_of_compensators: RtPlanNumber,
    pub number_of_boli: RtPlanNumber,
    pub number_of_blocks: RtPlanNumber,
    /// What each fraction group says about the beam.
    pub metersets: Vec<RtPlanBeamMeterset>,
    /// The beam has the gimbal attributes of OXRAY (an O-ring machine), whose ring angle is
    /// stored as the Patient Support Angle.
    pub has_gimbal: bool,
    pub devices: Vec<RtPlanBeamLimitingDeviceDefinition>,
    pub control_points: Vec<RtPlanControlPoint>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtPlanBeamLimitingDeviceDefinition {
    pub device_type: String,
    pub number_of_pairs: Option<u32>,
    pub leaf_position_boundaries: Vec<f64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtPlanControlPoint {
    pub control_point_index: usize,
    pub nominal_index: Option<i32>,
    /// Not carried over from the control point before, like the source to surface distance.
    pub cumulative_meterset_weight: RtPlanNumber,
    pub nominal_beam_energy: RtPlanNumber,
    pub dose_rate_set: RtPlanNumber,
    pub isocenter_position: RtPlanValue<[f64; 3]>,
    pub source_to_surface_distance: RtPlanNumber,
    pub table_top_vertical_position: RtPlanNumber,
    pub table_top_longitudinal_position: RtPlanNumber,
    pub table_top_lateral_position: RtPlanNumber,
    pub gantry_angle: RtPlanNumber,
    pub gantry_rotation_direction: RtPlanValue<String>,
    pub collimator_angle: RtPlanNumber,
    pub collimator_rotation_direction: RtPlanValue<String>,
    pub couch_angle: RtPlanNumber,
    pub couch_rotation_direction: RtPlanValue<String>,
    pub table_top_eccentric_angle: RtPlanNumber,
    pub table_top_pitch_angle: RtPlanNumber,
    pub table_top_roll_angle: RtPlanNumber,
    pub gantry_pitch_angle: RtPlanNumber,
    pub gimbal_pan_angle: RtPlanNumber,
    pub gimbal_tilt_angle: RtPlanNumber,
    pub devices: Vec<RtPlanBeamLimitingDevicePosition>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct RtPlanBeamMeterset {
    pub fraction_group_number: Option<i32>,
    pub beam_meterset: RtPlanNumber,
    pub beam_dose: RtPlanNumber,
}

/// The value in effect at a control point. Control points after the first one only contain
/// the values that change, so the others come from the control points before.
#[derive(Debug, Serialize, Deserialize, Clone, Default, PartialEq)]
pub struct RtPlanValue<T> {
    pub value: Option<T>,
    /// The value comes from an earlier control point.
    pub inherited: bool,
    /// The plan has a value that is not the number (or numbers) it should be. It is not replaced by the value of an
    /// earlier control point, which would not be the one that is meant.
    pub unreadable: bool,
}

pub type RtPlanNumber = RtPlanValue<f64>;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtPlanBeamLimitingDevicePosition {
    pub device_type: String,
    pub positions: Vec<f64>,
    pub inherited: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtStructInfo {
    pub supported: bool,
    pub unsupported_reason: Option<String>,
    pub modality: Option<String>,
    pub structure_set_label: Option<String>,
    pub rois: Vec<RtStructRoi>,
    pub slices: Vec<RtStructSlice>,
    pub bounds: Option<RtStructBounds>,
}

#[derive(Debug, Clone)]
pub struct RtStructData {
    pub info: RtStructInfo,
    pub contours: Vec<RtStructContour>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtStructRoi {
    pub roi_number: i32,
    pub name: Option<String>,
    pub color: Option<[u8; 3]>,
    pub contour_count: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtStructSlice {
    pub z: f64,
    pub contour_count: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtStructBounds {
    pub min_x: f64,
    pub max_x: f64,
    pub min_y: f64,
    pub max_y: f64,
    pub min_z: f64,
    pub max_z: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtStructSliceContours {
    pub z: f64,
    pub contours: Vec<RtStructContour>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtStructContour {
    pub roi_number: i32,
    pub roi_name: Option<String>,
    pub color: Option<[u8; 3]>,
    pub geometric_type: Option<String>,
    pub points: Vec<RtStructPoint>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RtStructPoint {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl ValidationResult {
    pub fn valid() -> Self {
        Self {
            valid: true,
            message: None,
        }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self {
            valid: false,
            message: Some(message.into()),
        }
    }
}
