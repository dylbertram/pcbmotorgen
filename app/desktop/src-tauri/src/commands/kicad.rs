//! KiCad IPC bridge commands: connection probing, board writes, board
//! diagnostics, write preconditions, and dry-run coil preview.

use crate::ipc::*;

use pcbmotorgen_dfm::DesignRules;
use pcbmotorgen_export::proto::common::commands::{GetOpenDocuments, GetOpenDocumentsResponse};
use pcbmotorgen_export::{BoardHandle, DocumentSpecifier, DocumentType, KiCadClient};
use pcbmotorgen_routing::{
    generate_sensor, routing_result_to_phase_coils, PhaseCoil, RoutingResult, SensorConfig,
};

// ===========================================================================
// KiCad IPC commands (Phase 7)
// ===========================================================================

/// KiCad connection result.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct KicadConnectionResult {
    pub connected: bool,
    pub board_name: String,
    pub copper_layers: u32,
}

/// KiCad write result.
///
/// `commit_id` is `"atomic-commit"` on a real write and
/// `"(dry run - no commit)"` when `write_coils_to_board` was called with
/// `dry_run = true`. In dry-run mode, `items_created` is always 0 and
/// `items_attempted` is the number of items the writer *would* have created
/// (the UI uses this to show "N items would be written" before the real
/// write).
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct KicadWriteResult {
    pub items_attempted: u32,
    pub items_created: u32,
    /// Up to 1000 per-item failure messages from KiCad. Empty when
    /// `items_created == items_attempted`. The full count of failures is
    /// always `items_attempted - items_created` even if only a subset are
    /// listed here.
    /// Always empty in dry-run mode (no items are actually created).
    pub failures: Vec<String>,
    /// Summary of all rejection codes from KiCad, sorted by count descending.
    /// Each entry is `(code, count)` where `code` is the
    /// `ItemStatusCode` (1=OK, 2=invalid type, 3=existing, 4=non-existent,
    /// 5=immutable, 7=invalid data). Empty when all items succeeded.
    pub failure_summary: Vec<(i32, u32)>,
    /// Commit ID shown in KiCad's undo stack. `"atomic-commit"` on a real
    /// write, `"(dry run - no commit)"` on a dry run.
    pub commit_id: String,
}

impl KicadWriteResult {
    fn new(result: pcbmotorgen_export::board::WriteCoilsResult, dry_run: bool) -> Self {
        Self {
            items_attempted: result.items_attempted,
            items_created: result.items_created,
            failures: result.failures,
            failure_summary: result.failure_summary,
            commit_id: if dry_run {
                "(dry run - no commit)"
            } else {
                "atomic-commit"
            }
            .into(),
        }
    }
}

/// Type URL for the `GetOpenDocuments` command.
const GET_OPEN_DOCUMENTS_TYPE_URL: &str =
    "type.googleapis.com/kiapi.common.commands.GetOpenDocuments";

/// Query the first open PCB document from KiCad.
///
/// Sends a `GetOpenDocuments` command with `DOCTYPE_PCB` and returns the
/// first `DocumentSpecifier` from the response, or an error if no board is
/// open.
fn get_open_pcb_document(client: &mut KiCadClient) -> Result<DocumentSpecifier, String> {
    let cmd = GetOpenDocuments {
        r#type: DocumentType::DoctypePcb as i32,
    };
    let resp: GetOpenDocumentsResponse = client
        .send(GET_OPEN_DOCUMENTS_TYPE_URL, &cmd)
        .map_err(|e| e.to_string())?;
    resp.documents
        .into_iter()
        .next()
        .ok_or_else(|| "No PCB document open in KiCad".to_string())
}

/// Connect to KiCad and query the open board's name and copper layer count.
///
/// Returns `connected: false` (not an `Err`) if the connection fails, so the
/// frontend can show a graceful "not connected" state.
#[tauri::command]
pub async fn connect_kicad() -> Result<KicadConnectionResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut client = KiCadClient::new(None, None, 2000);
        if let Err(e) = client.connect() {
            return Ok(KicadConnectionResult {
                connected: false,
                board_name: format!("Error: {}", e),
                copper_layers: 0,
            });
        }

        let (board_name, copper_layers) = match get_open_pcb_document(&mut client) {
            Ok(doc) => {
                let mut board = BoardHandle::new(&mut client, doc);
                let name = board.name().unwrap_or_else(|_| "(unknown)".to_string());
                let layers = board.get_copper_layer_count().unwrap_or(0);
                (name, layers)
            }
            Err(e) => (format!("No board open: {}", e), 0),
        };

        Ok(KicadConnectionResult {
            connected: true,
            board_name,
            copper_layers,
        })
    })
    .await
    .map_err(|e| format!("connect_kicad worker failed: {e}"))?
}

/// Generate coils from the config and write them to the open KiCad board.
///
/// Connects to KiCad, queries the open PCB, generates geometry using the
/// selected routing pattern (which owns its layer/net semantics), and writes
/// the items atomically via `BoardHandle::write_coils` (single Ctrl+Z undo
/// step). Routing geometry reaches this writer in millimetres and is converted
/// to KiCad nanometres by the writer.
///
/// When `dry_run` is `true`, the items are still generated and counted but
/// no commit is sent to KiCad — the returned `KicadWriteResult` has
/// `commit_id = "(dry run - no commit)"` and `items_created = 0`. This is
/// the backend half of the UI's "Preview" workflow; the
/// `preview_coils` command is the more detailed dry-run that also returns
/// per-layer tallies.
///
/// Uses `config.num_layers` (not `max_layers`) for the layer count, since the
/// user may select fewer layers than the maximum.
#[tauri::command]
pub async fn write_coils_to_board(
    config: LinearMotorConfigIpc,
    dry_run: bool,
    cad_geometry: Option<pcbmotorgen_export::cad_dxf::CadGeometry>,
) -> Result<KicadWriteResult, String> {
    let core = config.to_core_for(cad_geometry.as_ref());
    tauri::async_runtime::spawn_blocking(move || {
        let (source, num_layers, rules, length_mm) = board_source(&core, cad_geometry.as_ref())?;

        let mut client = KiCadClient::new(None, None, 5000);
        client
            .connect()
            .map_err(|e| format!("KiCad connection failed: {e}"))?;

        let doc = get_open_pcb_document(&mut client)
            .map_err(|e| format!("No open PCB to write to: {e}"))?;

        let mut board = BoardHandle::new(&mut client, doc);

        let result = match source {
            BoardSource::Star(routing, pattern) => board
                .write_star_winding(*routing, &pattern, num_layers, &rules, length_mm, dry_run)
                .map_err(|error| format!("KiCad star winding export failed: {error}"))?,
            BoardSource::Coils(coils) if dry_run => board
                .write_coils_dry_run(&coils, num_layers, &rules, length_mm)
                .map_err(|e| format!("KiCad write_coils_dry_run failed: {e}"))?,
            BoardSource::Coils(coils) => board
                .write_coils(&coils, num_layers, &rules, length_mm)
                .map_err(|e| format!("KiCad write_coils failed: {e}"))?,
        };
        Ok(KicadWriteResult::new(result, dry_run))
    })
    .await
    .map_err(|e| format!("write_coils_to_board worker failed: {e}"))?
}

/// Star export needs the original segment indices to separate the neutral bus.
#[derive(Debug)]
enum BoardSource {
    Coils(Vec<PhaseCoil>),
    Star(Box<RoutingResult>, String),
}

fn board_source(
    core: &crate::config::LinearMotorConfig,
    cad: Option<&pcbmotorgen_export::cad_dxf::CadGeometry>,
) -> Result<(BoardSource, u32, DesignRules, f64), String> {
    if cad.is_none() {
        core.design_rules().validate_trace_width()?;
    }
    core.validate_for_preview().map_err(|e| e.to_string())?;
    match cad {
        Some(cad) => {
            let board = super::cad_source::CadBoard::new(cad, core)?;
            Ok((
                BoardSource::Coils(board.coils),
                board.num_layers,
                board.rules,
                board.placement_length_mm,
            ))
        }
        None => {
            let pattern = core.routing_pattern_id();
            let routing =
                pcbmotorgen_routing::generate_routing_result(&core.routing_context(), &pattern)?;
            let source = if routing.star_junction.is_some() {
                BoardSource::Star(Box::new(routing), pattern)
            } else {
                BoardSource::Coils(routing_result_to_phase_coils(&routing, &pattern))
            };
            Ok((
                source,
                core.num_layers,
                core.design_rules(),
                core.active_area_length_m * 1e3,
            ))
        }
    }
}

#[cfg(test)]
mod motor_spacing_limits {
    use super::*;

    #[test]
    fn board_source_rejects_bad_magnet_pitch_and_centres_the_whole_braid() {
        let mut config = crate::ipc::ProjectConfigStateIpc::default().to_linear_motor_ipc();
        config.magnet_pitch_m = config.magnet_width_m - 1e-12;
        assert!(board_source(&config.to_core(), None)
            .unwrap_err()
            .contains("magnet width"));
        config.magnet_pitch_m = 0.006;
        config.magnet_count = 2;
        config.num_layers = 8;
        config.active_area_length_m = 0.025;
        let (source, _, _, length_mm) = board_source(&config.to_core(), None).unwrap();
        let BoardSource::Star(routing, _) = source else { panic!("a star keeps its neutral bus") };
        let (lo, hi) = routing.segments.iter().filter(|s| s.is_active).flat_map(|s| [s.start.x, s.end.x])
            .fold((f64::MAX, f64::MIN), |(lo, hi), x| (lo.min(x), hi.max(x)));
        assert!(lo.abs() < 1e-6 && (hi - length_mm).abs() < 1e-6, "{lo} {hi} {length_mm}");
    }
}

/// Generate and write sensor copper to an open two-layer KiCad board.
/// The dry-run form validates the board and returns a track/via item count
/// without committing anything. Sensor terminal coordinates never become pads.
#[tauri::command]
pub async fn write_sensor_to_board(
    config: SensorConfig,
    dry_run: bool,
) -> Result<KicadWriteResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let geometry = generate_sensor(&config)?;
        let rules = DesignRules {
            min_trace_mm: config.min_trace_mm,
            trace_width_mm: config.trace_width_mm,
            min_space_mm: config.min_clearance_mm,
            min_via_drill_mm: config.via_drill_mm,
            min_via_annular_ring_mm: (config.via_size_mm - config.via_drill_mm) / 2.0,
        };
        let mut client = KiCadClient::new(None, None, 5000);
        client
            .connect()
            .map_err(|e| format!("KiCad connection failed: {e}"))?;
        let doc = get_open_pcb_document(&mut client)
            .map_err(|e| format!("No open PCB to write to: {e}"))?;
        let mut board = BoardHandle::new(&mut client, doc);
        let copper_layers = board
            .get_copper_layer_count()
            .map_err(|e| format!("Could not read KiCad copper layers: {e}"))?;
        if copper_layers != 2 {
            return Err(format!(
                "The induction sensor requires a two-layer KiCad board; this board has {copper_layers} copper layers"
            ));
        }
        let result = board
            .write_sensor_geometry(&geometry, &rules, dry_run)
            .map_err(|e| format!("KiCad sensor write failed: {e}"))?;
        Ok(KicadWriteResult::new(result, dry_run))
    })
    .await
    .map_err(|e| format!("write_sensor_to_board worker failed: {e}"))?
}

// ===========================================================================
// Board diagnostics (Phase 7 — robust KiCad connection, WP-1.B)
// ===========================================================================

/// Get the current board's diagnostics (layer count, edge cuts, net classes).
///
/// Connects to KiCad, queries the open PCB, and returns a `BoardDiagnosticsIpc`
/// snapshot. Bounds and effective net classes are queried from the board;
/// individual fields fall back to zero or empty values when unavailable.
#[tauri::command]
pub async fn get_board_diagnostics() -> Result<BoardDiagnosticsIpc, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut client = KiCadClient::new(None, None, 5000);
        client
            .connect()
            .map_err(|e| format!("KiCad connection failed: {e}"))?;
        let doc = get_open_pcb_document(&mut client).map_err(|e| format!("No open PCB: {e}"))?;
        let mut board = BoardHandle::new(&mut client, doc);
        pcbmotorgen_export::get_board_diagnostics(&mut board)
            .map(|d| BoardDiagnosticsIpc::from_core(&d))
            .map_err(|e| format!("get_board_diagnostics failed: {e}"))
    })
    .await
    .map_err(|e| format!("get_board_diagnostics worker failed: {e}"))?
}

/// Validate the config against the current board and return a list of
/// warnings/recommendations. Pure (no IPC); just runs the rules.
///
/// The frontend typically calls `get_board_diagnostics` first, then passes
/// the result back into this command before showing the "Write to Board"
/// button. The returned `PreconditionWarningIpc` entries are colour-coded
/// by `level` (info / warning / error) and may include a `field` key the
/// UI uses to highlight the offending input control.
#[tauri::command]
pub async fn validate_write_preconditions(
    config: LinearMotorConfigIpc,
    diagnostics: BoardDiagnosticsIpc,
    cad_geometry: Option<pcbmotorgen_export::cad_dxf::CadGeometry>,
) -> Result<Vec<PreconditionWarningIpc>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let core = config.to_core_for(cad_geometry.as_ref());
        let (rules, num_layers, length_m, width_m) = match cad_geometry.as_ref() {
            Some(cad) => {
                let board = super::cad_source::CadBoard::new(cad, &core)?;
                (
                    board.rules,
                    board.num_layers,
                    board.placement_length_mm * 1e-3,
                    board.width_mm * 1e-3,
                )
            }
            None => (
                core.design_rules(),
                core.num_layers,
                core.active_area_length_m,
                core.board_width_m,
            ),
        };
        let diags_core = pcbmotorgen_export::BoardDiagnostics {
            board_name: diagnostics.board_name,
            copper_layer_count: diagnostics.copper_layer_count,
            board_x_min_mm: diagnostics.board_x_min_mm,
            board_x_max_mm: diagnostics.board_x_max_mm,
            board_y_min_mm: diagnostics.board_y_min_mm,
            board_y_max_mm: diagnostics.board_y_max_mm,
            available_net_classes: diagnostics.available_net_classes,
        };
        let warnings = pcbmotorgen_export::validate_write_preconditions(
            &rules,
            num_layers,
            length_m,
            width_m,
            &diags_core,
        );
        Ok(warnings
            .iter()
            .map(PreconditionWarningIpc::from_core)
            .collect())
    })
    .await
    .map_err(|e| format!("validate_write_preconditions worker failed: {e}"))?
}

/// Preview the coil geometry that WOULD be written (no IPC, no KiCad
/// roundtrip). Pure dry-run: builds the same `PhaseCoil` set the writer
/// would produce, and returns a per-layer tally (phase count, track count,
/// via count) plus the routing `pattern_id` and any pre-condition warnings.
///
/// The full `PhaseCoil` geometry is *not* carried on the wire here — the
/// UI calls `generate_coils` separately if it needs the raw segments.
#[tauri::command]
pub async fn preview_coils(
    config: LinearMotorConfigIpc,
    cad_geometry: Option<pcbmotorgen_export::cad_dxf::CadGeometry>,
) -> Result<CoilPreviewIpc, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let core = config.to_core();
        let (source, num_layers, _, _) = board_source(&core, cad_geometry.as_ref())?;
        let coils = match source {
            BoardSource::Coils(coils) => coils,
            BoardSource::Star(routing, pattern) => {
                routing_result_to_phase_coils(&routing, &pattern)
            }
        };
        match pcbmotorgen_export::preview_coils(&coils, num_layers) {
            Ok(p) => Ok(CoilPreviewIpc::from_core(&p)),
            Err(e) => Err(format!("preview_coils failed: {e}")),
        }
    })
    .await
    .map_err(|e| format!("preview_coils worker failed: {e}"))?
}
