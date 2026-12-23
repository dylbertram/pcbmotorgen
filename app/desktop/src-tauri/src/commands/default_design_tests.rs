//! A new project must work end to end without edits.
use crate::ipc::{LinearMotorConfigIpc, ProjectConfigStateIpc};

fn config() -> LinearMotorConfigIpc {
    ProjectConfigStateIpc::default().to_linear_motor_ipc()
}

#[test]
fn default_design_passes_its_own_design_rules() {
    let violations = tauri::async_runtime::block_on(
        super::routing_plugins::check_coil_interference(config(), None)).unwrap();
    assert!(violations.is_empty(), "{} violations, first: {}", violations.len(), violations[0].message);
}

#[test]
fn travel_limits_cover_the_requested_travel_with_the_array_flush_to_the_copper() {
    for (magnets, period_mm, width_mm, travel_mm) in [(12, 12.0, 4.5, 75.0), (6, 12.0, 6.0, 111.0), (9, 18.0, 5.0, 40.0)] {
        let state = ProjectConfigStateIpc {
            magnet_count: magnets, electrical_pitch_mm: period_mm, magnet_width_mm: width_mm,
            desired_travel_mm: travel_mm, ..Default::default()
        };
        let ipc = state.to_linear_motor_ipc();
        let copper = ipc.active_area_length_m;
        let env = tauri::async_runtime::block_on(super::physics::travel_envelope(ipc)).unwrap();
        let half_array = ((magnets - 1) as f64 * period_mm / 2.0 + width_mm) * 0.5e-3;
        assert!((env.min_position_m - half_array).abs() < 1e-12);
        assert!((env.max_position_m - (copper - half_array)).abs() < 1e-12);
        assert!((env.max_position_m - env.min_position_m - travel_mm * 1e-3).abs() < 1e-12);
    }
}
