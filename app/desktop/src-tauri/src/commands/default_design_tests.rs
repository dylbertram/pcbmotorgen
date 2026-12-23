//! A new project must work end to end without edits.
use crate::ipc::{LinearMotorConfigIpc, ProjectConfigStateIpc};
use pcbmotorgen_simulation::magnetic::{CommutationMode, ForceEvaluator};

fn config() -> LinearMotorConfigIpc {
    ProjectConfigStateIpc::default().to_linear_motor_ipc()
}

#[test]
fn default_design_passes_its_own_design_rules() {
    let violations = tauri::async_runtime::block_on(
        super::routing_plugins::check_coil_interference(config(), None)).unwrap();
    assert!(violations.is_empty(), "{} violations, first: {}", violations.len(), violations[0].message);
}

/// Routed forces of a design, evaluated directly at array-centre positions.
struct Routed {
    sim: pcbmotorgen_simulation::SimulationInput,
    evaluator: ForceEvaluator,
    to_centre_m: f64,
}

impl Routed {
    fn new(ipc: &LinearMotorConfigIpc) -> Self {
        let core = ipc.to_core();
        let sim = core.to_simulation();
        let routing = pcbmotorgen_routing::generate_routing_result(&core.routing_context(), &core.routing_pattern_id()).unwrap();
        let (evaluator, coils) = ForceEvaluator::new(2, 20, CommutationMode::MaxThrust, 0.0)
            .with_routed_currents(&routing, &sim, &Default::default(), &Default::default()).unwrap();
        let names: Vec<_> = coils.iter().map(|c| c.phase_name.as_str()).collect();
        assert_eq!(names, ["A", "B", "C"]);
        let to_centre_m = f64::from(sim.magnet_count - 1) / 2.0 * sim.magnet_pitch_m;
        Self { sim, evaluator, to_centre_m }
    }

    /// Thrust per ampere with +1 A in phase `plus` and -1 A in phase `minus`.
    fn holding_force(&self, plus: usize, minus: usize, centre_m: f64) -> f64 {
        let f = self.evaluator.unit_phase_force_constants_at(&self.sim, centre_m - self.to_centre_m).unwrap();
        f[plus] - f[minus]
    }
}

fn state(magnets: u32, period_mm: f64, width_mm: f64, travel_mm: f64) -> ProjectConfigStateIpc {
    ProjectConfigStateIpc {
        magnet_count: magnets, electrical_pitch_mm: period_mm, magnet_width_mm: width_mm,
        desired_travel_mm: travel_mm, ..Default::default()
    }
}

const DESIGNS: [(u32, f64, f64, f64); 4] = [(12, 12.0, 4.5, 75.0), (5, 12.0, 4.5, 75.0), (6, 12.0, 6.0, 111.0), (9, 18.0, 5.0, 40.0)];

#[test]
fn travel_limits_are_the_force_sweep_limits_on_the_routed_copper() {
    for (magnets, period_mm, width_mm, travel_mm) in DESIGNS {
        let ipc = state(magnets, period_mm, width_mm, travel_mm).to_linear_motor_ipc();
        let routed = Routed::new(&ipc);
        let (first, last) = routed.evaluator.sweep_center_limits_m(&routed.sim).unwrap();
        let env = tauri::async_runtime::block_on(super::physics::travel_envelope(ipc)).unwrap();
        assert!((env.min_position_m - first - routed.to_centre_m).abs() < 1e-12);
        assert!((env.max_position_m - last - routed.to_centre_m).abs() < 1e-12,
            "N={magnets}: slider {} vs copper {}", env.max_position_m, last + routed.to_centre_m);
    }
}

#[test]
fn rest_positions_are_stable_zeros_of_the_routed_holding_force() {
    for (magnets, period_mm, width_mm, travel_mm) in DESIGNS {
        for mirror_x in [false, true] {
            let mut design = state(magnets, period_mm, width_mm, travel_mm);
            design.routing_orientation.mirror_x = mirror_x;
            let ipc = design.to_linear_motor_ipc();
            let routed = Routed::new(&ipc);
            let env = tauri::async_runtime::block_on(super::physics::travel_envelope(ipc)).unwrap();
            let rest = env.rest_phase_m.expect("a star winding has rest positions");
            let period = env.electrical_period_m;
            assert!((0.0..period).contains(&rest));
            // The chart draws one wave per phase, each a third of a period on.
            for (shift, (plus, minus)) in [(0, 2), (1, 0), (2, 1)].into_iter().enumerate() {
                let phase = rest + shift as f64 * period / 3.0;
                let first = ((env.min_position_m - phase) / period).ceil();
                let mut checked = 0;
                let mut x = phase + first * period;
                while x <= env.max_position_m {
                    let (before, at, after) = (routed.holding_force(plus, minus, x - period / 4.0),
                        routed.holding_force(plus, minus, x), routed.holding_force(plus, minus, x + period / 4.0));
                    assert!(before > 0.0 && after < 0.0, "N={magnets} mirror={mirror_x} x={x}: not restoring");
                    assert!(at.abs() < 0.05 * before.min(-after), "N={magnets} mirror={mirror_x} x={x}: {before} {at} {after}");
                    checked += 1;
                    x += period;
                }
                assert!(checked > 0);
            }
        }
    }
}

#[test]
fn rest_positions_follow_a_star_winding_without_pole_matching() {
    let mut design = state(12, 12.0, 4.5, 75.0);
    design.routing_params.insert("pole_matched".into(), 0.0);
    let ipc = design.to_linear_motor_ipc();
    let routed = Routed::new(&ipc);
    let env = tauri::async_runtime::block_on(super::physics::travel_envelope(ipc)).unwrap();
    let quarter = env.electrical_period_m / 4.0;
    let x = env.rest_phase_m.unwrap() + 5.0 * env.electrical_period_m;
    let (before, at, after) = (routed.holding_force(0, 2, x - quarter), routed.holding_force(0, 2, x), routed.holding_force(0, 2, x + quarter));
    assert!(before > 0.0 && after < 0.0 && at.abs() < 0.05 * before.min(-after), "{before} {at} {after}");
}

#[test]
fn a_winding_without_a_solved_current_path_has_limits_but_no_rest_positions() {
    for connection in [0.0, 1.0] {
        let mut design = state(12, 12.0, 4.5, 75.0);
        design.routing_params.insert("connection".into(), connection);
        let ipc = design.to_linear_motor_ipc();
        let copper = ipc.active_area_length_m;
        let env = tauri::async_runtime::block_on(super::physics::travel_envelope(ipc)).unwrap();
        assert!(env.rest_phase_m.is_none(), "connection {connection}");
        assert!(env.min_position_m < env.max_position_m && env.max_position_m + 0.03525 <= copper + 1e-12);
    }
}
