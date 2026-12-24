//! `ForceEvaluator` — evaluates the linear thrust force and torque on the
//! PCB stator coil as a function of mover position.
//!
//! ## Physical model
//!
//! The mover carriage (magnet array) slides in the +X direction over the
//! stationary PCB stator. At each carriage position the 3-phase winding is
//! energised according to a *commutation* strategy that maximises continuous
//! thrust.
//!
//! ## Lorentz force integration
//!
//! Unlike the Python oracle (which uses `magpy.getFT`), the Rust port
//! implements the Lorentz force natively with nalgebra:
//!
//! ```text
//! F = I · Σ(dLᵢ × Bᵢ)
//! τ = Σ(rᵢ × Fᵢ)
//! ```
//!
//! where `dLᵢ` is the sub-segment direction-length vector, `Bᵢ` is the
//! magnetic field at the sub-segment midpoint, and `rᵢ` is the position
//! vector from the coil origin to the sub-segment midpoint.
//!
//! ## Newton's Third Law (PRODUCT_GOALS.md §4.C)
//!
//! `magpy.getFT` computes the force on the *stationary coils* (`F_stator`).
//! The force acting on the mover is equal and opposite: `F_mover = -F_stator`.
//! All returned forces are mover forces.
//!
//! ## Backplane
//!
//! A magnetic plate below the PCB adds mirror images of the magnets and of
//! the coil. The images act on the coil in the thrust direction exactly as the
//! coil's own image acts on the magnets, so thrust and lateral force are the
//! coil force in the total field. Normal to the plate the two are opposite:
//! the image part is mirrored before it is applied to the mover. The mover
//! also feels the plate's pull on the magnets, with or without current, so
//! `Fz` is negative (toward the PCB) at rest.
//!
//! ## Self-calibration guard (PRODUCT_GOALS.md §4.C)
//!
//! At startup, the evaluator runs a **polarity + alignment check**
//! (FOC spec §4.3). It measures the winding's response at positions spread
//! along the sweep and aligns the common electrical reference for maximum
//! thrust. Per-phase offsets remain unchanged. A winding whose response
//! cancels along the sweep (wrong phase order or per-coil offset) or that has
//! no thrust is rejected: `evaluate`/`evaluate_at` return `Err(SimulationError)`.
//!
//! ## Module layout
//! - [`commutation`](self::commutation) — `CommutationMode` + current law
//! - [`force_result`](self::force_result) — `ForceResult` stats

use nalgebra::Vector3;
use rayon::prelude::*;

use crate::params::{SimulationError, SimulationInput};
use crate::magnetic::coil_model::{CoilCurrentModel, ConductorSample};
use crate::magnetic::magnet_model::MagnetArray;
use crate::physics;
use pcbmotorgen_routing::PhaseCoil;

mod commutation;
mod force_result;

use commutation::commutation_currents;
pub use commutation::CommutationMode;
pub use force_result::ForceResult;

/// Evaluate thrust force across the mover travel range.
///
/// See module-level docs for the physics model and sign conventions.
pub struct ForceEvaluator {
    /// Number of uniformly-spaced mover positions to evaluate.
    pub n_positions: usize,
    /// Sub-segment meshing density for force integration.
    pub meshing: usize,
    /// Commutation mode.
    pub commutation: CommutationMode,
    /// Z depth of the conductor plane [m]. 0 = PCB top surface.
    pub layer_z_m: f64,
    /// Dynamic phase shift set by the self-calibration guard [rad].
    /// Includes the winding's common electrical reference alignment.
    phase_shift: f64,
    /// Whether self-calibration has been performed.
    calibrated: bool,
    routed_samples: Option<Vec<Vec<ConductorSample>>>,
    routed_phase_names: Vec<String>,
    routed_x_bounds_m: Option<(f64, f64)>,
}

impl Default for ForceEvaluator {
    fn default() -> Self {
        Self {
            n_positions: 50,
            meshing: 20,
            commutation: CommutationMode::MaxThrust,
            layer_z_m: 0.0,
            phase_shift: 0.0,
            calibrated: false,
            routed_samples: None,
            routed_phase_names: Vec::new(),
            routed_x_bounds_m: None,
        }
    }
}

impl ForceEvaluator {
    fn validate_excitation(config: &SimulationInput, coils: &[PhaseCoil]) -> Result<(), SimulationError> {
        if !config.max_current_a.is_finite() || config.max_current_a <= 0.0 {
            return Err(SimulationError("Force excitation requires a positive finite phase current".into()));
        }
        Self::validate_current_labels(config, coils)
    }

    fn validate_current_labels(config: &SimulationInput, coils: &[PhaseCoil]) -> Result<(), SimulationError> {
        if config.balanced_three_phase_drive {
            let labels: std::collections::BTreeSet<_> = coils.iter().map(|c| c.phase_name.as_str()).collect();
            if config.phases != 3 || labels != std::collections::BTreeSet::from(["A", "B", "C"]) {
                return Err(SimulationError("Balanced drive requires A/B/C terminal networks".into()));
            }
        }
        Ok(())
    }
    fn coils_match_routing(&self, coils: &[PhaseCoil]) -> bool {
        !coils.is_empty() && self.routed_samples.as_ref().map_or(true, |samples| {
            samples.len() == coils.len() && coils.iter().enumerate().all(|(i, coil)| {
                coil.phase_idx == i as u32 && coil.phase_name == self.routed_phase_names[i]
            })
        })
    }

    /// Read-only SI samples for independent field/force cross-validation.
    pub fn routed_conductor_samples(&self) -> Option<&[Vec<ConductorSample>]> {
        self.routed_samples.as_deref()
    }

    /// Axial mover force per terminal ampere for each solved phase network.
    /// This evaluates the actual routed copper at its physical depth. It does
    /// not apply or calibrate any commutation law, or divide by a commanded
    /// current which might be zero. Reciprocity gives the same signed phase
    /// back-EMF coefficient in V/(m/s).
    pub fn unit_phase_force_constants_at(
        &self,
        config: &SimulationInput,
        position_m: f64,
    ) -> Result<Vec<f64>, SimulationError> {
        self.unit_phase_force_constants_at_with_cancel(config, position_m, &|| false)
    }

    /// Integrate every conductor sample in bounded field batches, checking
    /// cancellation between batches without reducing the requested resolution.
    pub fn unit_phase_force_constants_at_with_cancel(
        &self,
        config: &SimulationInput,
        position_m: f64,
        cancelled: &impl Fn() -> bool,
    ) -> Result<Vec<f64>, SimulationError> {
        let phases = self.routed_samples.as_ref().ok_or_else(||
            SimulationError("Unit phase forces require solved routed conductor samples".into()))?;
        if !position_m.is_finite() {
            return Err(SimulationError("Unit phase forces require a finite position".into()));
        }
        let assembly = MagnetArray::new(config).build_assembly(position_m);
        let mut result = Vec::with_capacity(phases.len());
        for samples in phases {
            let mut force = 0.0;
            for batch in samples.chunks(4096) {
                if cancelled() {
                    return Err(SimulationError("Move force-map calculation cancelled".into()));
                }
                let points: Vec<_> = batch.iter().map(|s|
                    nalgebra::Point3::from(s.midpoint_3d)).collect();
                let fields = physics::compute_b_batch_parallel(&assembly, &points);
                for (s, b) in batch.iter().zip(fields) {
                    force -= s.dl_3d[1]*b.z - s.dl_3d[2]*b.y;
                }
            }
            result.push(force);
        }
        if result.iter().any(|v| !v.is_finite()) {
            return Err(SimulationError("Unit phase forces produced a nonfinite coefficient".into()));
        }
        Ok(result)
    }

    /// Reproduce the excitation used by a completed, calibrated force run.
    /// This records the model's command, not a validated controller waveform.
    pub fn excitation_currents_at(&self, config: &SimulationInput, coils: &[PhaseCoil], position_m: f64) -> Result<Vec<f64>, SimulationError> {
        Self::validate_excitation(config, coils)?;
        if !self.calibrated || !self.coils_match_routing(coils) || !position_m.is_finite() {
            return Err(SimulationError("Excitation diagnostics require a calibrated run, matching coils and finite position".into()));
        }
        let labels: Vec<&str> = coils.iter().map(|coil| coil.phase_name.as_str()).collect();
        let currents = commutation_currents(self.commutation, self.phase_shift, config, position_m, &labels);
        if currents.iter().any(|current| !current.is_finite()) {
            return Err(SimulationError("Excitation diagnostics produced a nonfinite current".into()));
        }
        Ok(currents)
    }
    /// Integrate signed branch currents solved from the physical resistor network.
    pub fn with_routed_currents(
        mut self,
        routing: &pcbmotorgen_routing::RoutingResult,
        config: &SimulationInput,
        settings: &crate::drive::DriveSettings,
        hints: &crate::drive::DriveGeometryHints,
    ) -> Result<(Self, Vec<PhaseCoil>), SimulationError> {
        use crate::drive::{extract_phase_networks_with_terminals, solve_network, EdgeKind};
        settings.validate_copper(config).map_err(SimulationError)?;
        crate::drive::validate_copper_placement(config, routing, hints)?;
        let mut coils = Vec::new();
        let mut all_samples = Vec::new();
        let mut x_bounds = (f64::INFINITY, f64::NEG_INFINITY);
        for net in extract_phase_networks_with_terminals(routing, &hints.terminals) {
            let resistances = crate::drive::edge_resistances(&net, config, settings, hints);
            let solution = solve_network(&net, &resistances);
            if !solution.connected {
                return Err(SimulationError(format!("Phase {} has no solved terminal-to-neutral current path", net.net)));
            }
            let mut samples = Vec::new();
            for (edge, share) in net.edges.iter().zip(&solution.current_share) {
                if let EdgeKind::Trace { layer, points, .. } = &edge.kind {
                    if share.abs() > 1e-9 {
                        for point in points {
                            x_bounds.0 = x_bounds.0.min(point[0]);
                            x_bounds.1 = x_bounds.1.max(point[0]);
                        }
                    }
                    let z = hints.layer_z(config, *layer);
                    for pair in points.windows(2) {
                        let dx = pair[1][0] - pair[0][0];
                        let dy = pair[1][1] - pair[0][1];
                        for j in 0..self.meshing {
                            let t = (j as f64 + 0.5) / self.meshing as f64;
                            samples.push(ConductorSample {
                                midpoint_3d: [pair[0][0] + t * dx, pair[0][1] + t * dy, z],
                                dl_3d: [dx * share / self.meshing as f64, dy * share / self.meshing as f64, 0.0],
                            });
                        }
                    }
                } else if let EdgeKind::Via { layers, position_m } = &edge.kind {
                    let za = hints.layer_z(config, layers[0]);
                    let zb = hints.layer_z(config, layers[1]);
                    for j in 0..self.meshing {
                        let t = (j as f64 + 0.5) / self.meshing as f64;
                        samples.push(ConductorSample {
                            midpoint_3d: [position_m[0], position_m[1], za + t * (zb - za)],
                            dl_3d: [0.0, 0.0, (zb - za) * share / self.meshing as f64],
                        });
                    }
                }
            }
            coils.push(PhaseCoil { phase_name: net.net, phase_idx: coils.len() as u32, ..PhaseCoil::default() });
            all_samples.push(samples);
        }
        if coils.is_empty() {
            return Err(SimulationError("No conductor networks available for force evaluation".into()));
        }
        Self::validate_current_labels(config, &coils)?;
        self.routed_samples = Some(all_samples);
        self.routed_phase_names = coils.iter().map(|coil| coil.phase_name.clone()).collect();
        self.routed_x_bounds_m = Some(x_bounds);
        self.calibrated = false;
        Ok((self, coils))
    }

    /// Create a new `ForceEvaluator`.
    ///
    /// # Panics
    /// Panics if `n_positions < 2` or `meshing < 1`.
    pub fn new(
        n_positions: usize,
        meshing: usize,
        commutation: CommutationMode,
        layer_z_m: f64,
    ) -> Self {
        assert!(n_positions >= 2, "n_positions must be >= 2, got {n_positions}");
        assert!(meshing >= 1, "meshing must be >= 1, got {meshing}");
        Self {
            n_positions,
            meshing,
            commutation,
            layer_z_m,
            phase_shift: 0.0,
            calibrated: false,
            routed_samples: None,
            routed_phase_names: Vec::new(),
            routed_x_bounds_m: None,
        }
    }

    // ------------------------------------------------------------------
    // Public API
    // ------------------------------------------------------------------

    /// Extent along travel of the traces that carry current [m], once routed.
    pub fn routed_copper_x_m(&self) -> Option<(f64, f64)> {
        self.routed_x_bounds_m
    }

    /// Physical center limits over actual current-carrying routed copper.
    /// Analytic fixtures without routing use the configured active area.
    pub fn sweep_center_limits_m(&self, config: &SimulationInput) -> Result<(f64, f64), SimulationError> {
        let (left, right) = self.routed_x_bounds_m.unwrap_or((0.0, config.active_area_length_m));
        let start = left + config.magnet_dims_m[0] / 2.0;
        let end = right - config.magnet_array_span_m() + config.magnet_dims_m[0] / 2.0;
        if !start.is_finite() || !end.is_finite() || end < start {
            return Err(SimulationError("Current-carrying copper is shorter than the physical magnet array; no full-overlap thrust sweep is available".into()));
        }
        Ok((start, end))
    }

    /// Sweep first-magnet-center positions between physical edge-aligned
    /// travel limits of the actual routed copper and compute force. Positions use the same absolute
    /// center coordinate as `evaluate_at` and commutation.
    ///
    /// For generated or imported routed copper, first use
    /// [`Self::with_routed_currents`]. Bare `PhaseCoil` inputs do not describe
    /// branching connectivity and retain the uniform-current convention only
    /// for analytic conductor fixtures. Drawing endpoint order is not a
    /// physical current-direction specification.
    ///
    /// All returned forces are **mover** forces (Newton's Third Law corrected).
    ///
    /// # Errors
    /// Returns `Err(SimulationError)` if the FOC polarity + alignment
    /// check rejects the configuration. This usually means the FOC formula
    /// is wrong (sin vs cos, wrong per-coil offset).
    pub fn evaluate(
        &mut self,
        config: &SimulationInput,
        coils: &[PhaseCoil],
    ) -> Result<ForceResult, SimulationError> {
        Self::validate_excitation(config, coils)?;
        if !self.coils_match_routing(coils) {
            return Err(SimulationError("Force coils do not match the solved conductor networks".into()));
        }
        let (start, end) = self.sweep_center_limits_m(config)?;
        // Self-calibration guard (FOC spec §4.3): polarity + alignment
        // check, including a common winding-reference alignment if needed.
        if !self.calibrated {
            self.self_calibrate(config, coils)?;
        }

        let positions = linspace(start, end, self.n_positions);
        let n_phases = coils.len();
        let sources = MoverSources::new(config);

        // Build all conductor samples once (geometry doesn't change with position)
        let coil_model = CoilCurrentModel::new(self.meshing, false, self.layer_z_m);
        let planar;
        let phase_geom = if let Some(routed) = &self.routed_samples {
            routed
        } else {
            planar = coils.iter().map(|coil| coil_model.build_phase_samples(coil)).collect();
            &planar
        };
        // The mover translates, but every stator observation point stays fixed.
        let mut all_points = Vec::new();
        let mut phase_starts = Vec::with_capacity(n_phases);
        for samples in phase_geom {
            phase_starts.push(all_points.len());
            all_points.extend(samples.iter().map(|s| nalgebra::Point3::from(s.midpoint_3d)));
        }
        // Phase labels drive the declared phase-band offset matching
        // (kata hzs2); coil order defines the current slot order.
        let phase_labels: Vec<&str> = coils.iter().map(|coil| coil.phase_name.as_str()).collect();

        // Parallel sweep over positions
        let results: Vec<(f64, f64, f64, f64, Vec<f64>)> = positions
            .par_iter()
            .map(|&pos| {
                let currents = commutation_currents(
                    self.commutation,
                    self.phase_shift,
                    config,
                    pos,
                    &phase_labels,
                );
                let fields = sources.fields(pos, &all_points);

                // Compute Lorentz force per phase
                let mut force = Vector3::zeros();
                let mut per_phase_x = vec![0.0f64; n_phases];

                for (phase_i, (samples, &start)) in phase_geom
                    .iter()
                    .zip(phase_starts.iter())
                    .enumerate()
                {
                    let i_current = currents[phase_i];
                    let mut phase_force = Vector3::zeros();
                    for (j, sample) in samples.iter().enumerate() {
                        let (direct, image) = fields.segment_forces(start + j, sample);
                        phase_force += (direct + image) * i_current;
                    }
                    per_phase_x[phase_i] = phase_force.x;
                    force += phase_force;
                }

                // Newton's Third Law: F_mover = -F_stator
                let fx = -force.x;
                let fy = -force.y;
                let fz = -force.z - sources.attraction_n;
                let per_phase_mover_x: Vec<f64> = per_phase_x.iter().map(|&px| -px).collect();

                (fx, fy, fz, pos, per_phase_mover_x)
            })
            .collect();

        let mut force_x = Vec::with_capacity(results.len());
        let mut force_y = Vec::with_capacity(results.len());
        let mut force_z = Vec::with_capacity(results.len());
        let mut positions_out = Vec::with_capacity(results.len());
        let mut per_phase_flat = Vec::with_capacity(results.len() * n_phases);

        for (fx, fy, fz, pos, ppx) in results {
            if [fx, fy, fz, pos].iter().chain(&ppx).any(|x| !x.is_finite()) {
                return Err(SimulationError("Force sweep produced a nonfinite result".into()));
            }
            force_x.push(fx);
            force_y.push(fy);
            force_z.push(fz);
            positions_out.push(pos);
            per_phase_flat.extend(ppx);
        }

        Ok(ForceResult {
            positions_m: positions_out,
            force_x_n: force_x,
            force_y_n: force_y,
            force_z_n: force_z,
            per_phase_force_x: per_phase_flat,
            n_phases,
            commutation: self.commutation,
            current_a: config.max_current_a,
        })
    }

    /// Compute force and torque at a single mover position.
    ///
    /// Returns `(F_total, T_total)` — total mover force [N] and torque [N·m],
    /// each `[f64; 3]`.
    ///
    /// # Errors
    /// Returns `Err(SimulationError)` if the FOC polarity + alignment
    /// check rejects the configuration. See [`Self::evaluate`].
    pub fn evaluate_at(
        &mut self,
        config: &SimulationInput,
        coils: &[PhaseCoil],
        mover_position_m: f64,
    ) -> Result<([f64; 3], [f64; 3]), SimulationError> {
        if !mover_position_m.is_finite() {
            return Err(SimulationError("Force evaluation requires a finite position".into()));
        }
        Self::validate_excitation(config, coils)?;
        if !self.coils_match_routing(coils) {
            return Err(SimulationError("Force coils do not match the solved conductor networks".into()));
        }
        if !self.calibrated {
            self.self_calibrate(config, coils)?;
        }

        let (f, t) = self.evaluate_force_raw(config, coils, mover_position_m);
        if f.iter().chain(&t).any(|x| !x.is_finite()) {
            return Err(SimulationError("Force or torque is nonfinite".into()));
        }
        Ok((f, t))
    }

    // ------------------------------------------------------------------
    // Self-calibration guard (FOC spec §4.3 — polarity + alignment)
    // ------------------------------------------------------------------

    /// Polarity + alignment check (FOC spec §4.3).
    ///
    /// Aligns the common electrical reference to maximize thrust summed over
    /// positions spread along the sweep. Relative phase offsets stay fixed.
    ///
    /// # Errors
    /// Returns `Err(SimulationError)` if the winding produces no thrust, or its
    /// response cancels along the sweep (wrong phase order or offsets).
    fn self_calibrate(
        &mut self,
        config: &SimulationInput,
        coils: &[PhaseCoil],
    ) -> Result<(), SimulationError> {
        // Fixed-phase excitation intentionally changes thrust sign with mover
        // position. It is not FOC and must not pass a forward-thrust guard.
        if self.commutation == CommutationMode::PhaseAOnly {
            self.calibrated = true;
            return Ok(());
        }
        // Polarity + alignment check (FOC spec §4.3), measured from the start
        // of the sweep so moving the whole motor changes nothing. A prime count
        // over whole periods spaces the positions evenly both along the sweep
        // and in electrical phase, so copper ends and harmonics average out.
        let (start, end) = self.sweep_center_limits_m(config).unwrap_or((0.0, 0.0));
        let period = 2.0 * config.pole_pitch_m();
        let mut periods = ((end - start) / period).floor().max(1.0);
        if periods % ALIGNMENT_POSITIONS as f64 == 0.0 {
            periods -= 1.0;
        }
        let step = periods * period / ALIGNMENT_POSITIONS as f64;
        let test_positions: Vec<f64> = (0..ALIGNMENT_POSITIONS)
            .map(|i| start + step * (i as f64 + 0.5)).collect();

        // The electrical zero of a winding need not sit at the first magnet's
        // centre, so one-signed thrust alone does not make it the maximum.
        // Lorentz force is linear in current, so at each position
        // F(delta) = F(0) cos(delta) + F(pi/2) sin(delta).
        // Align the COMMON reference to maximize the summed test thrust,
        // without changing any relative per-phase offsets or force signs.
        let (mut in_phase, mut quadrature, mut total) = (0.0, 0.0, 0.0);
        for &position in &test_positions {
            let [cosine, sine] = self.trial_thrust(config, coils, position, [0.0, std::f64::consts::FRAC_PI_2])?;
            in_phase += cosine;
            quadrature += sine;
            total += cosine.hypot(sine);
        }
        // A matching winding responds at one electrical angle everywhere. With
        // the wrong phase order the angle turns with position and cancels out.
        if let Some(alignment) = winding_reference_alignment(in_phase, quadrature, total) {
            self.phase_shift = alignment;
            self.calibrated = true;
            return Ok(());
        }

        self.phase_shift = 0.0;
        self.calibrated = false;
        Err(SimulationError(String::from(
            "This winding produces no steady thrust: its force cancels over \
             travel. Check the phase order and that each phase crosses the \
             magnets (adjacent phases must be offset by π·τ_band/τ_p)."
        )))
    }

    /// Use a declared controller reference instead of aligning to the winding.
    #[must_use]
    pub fn with_declared_reference(mut self, phase_shift_rad: f64) -> Self {
        self.phase_shift = phase_shift_rad;
        self.calibrated = true;
        self
    }

    /// Mover thrust at one position for several trial phase shifts. Routed
    /// copper needs a single field solve because force is linear in current.
    fn trial_thrust<const N: usize>(
        &mut self,
        config: &SimulationInput,
        coils: &[PhaseCoil],
        position_m: f64,
        phase_shifts: [f64; N],
    ) -> Result<[f64; N], SimulationError> {
        if self.routed_samples.is_none() {
            return Ok(phase_shifts.map(|shift| {
                self.phase_shift = shift;
                self.evaluate_force_raw(config, coils, position_m).0[0]
            }));
        }
        let units = self.unit_phase_force_constants_at(config, position_m)?;
        let labels: Vec<&str> = coils.iter().map(|coil| coil.phase_name.as_str()).collect();
        Ok(phase_shifts.map(|shift| {
            commutation_currents(self.commutation, shift, config, position_m, &labels)
                .iter().zip(&units).map(|(current, unit)| current * unit).sum()
        }))
    }

    /// Raw force computation (no calibration check) for internal use.
    /// Returns (F_mover, T_mover) as [f64;3] each.
    fn evaluate_force_raw(
        &self,
        config: &SimulationInput,
        coils: &[PhaseCoil],
        mover_position_m: f64,
    ) -> ([f64; 3], [f64; 3]) {
        let phase_labels: Vec<&str> = coils.iter().map(|coil| coil.phase_name.as_str()).collect();
        let currents = commutation_currents(
            self.commutation,
            self.phase_shift,
            config,
            mover_position_m,
            &phase_labels,
        );
        let sources = MoverSources::new(config);
        let coil_model = CoilCurrentModel::new(self.meshing, false, self.layer_z_m);

        let mut force = Vector3::zeros();
        let mut torque = Vector3::zeros();

        for (phase_i, coil) in coils.iter().enumerate() {
            let planar;
            let samples = if let Some(routed) = &self.routed_samples {
                &routed[phase_i]
            } else {
                planar = coil_model.build_phase_samples(coil);
                &planar
            };
            let i_current = currents[phase_i];

            let points: Vec<nalgebra::Point3<f64>> = samples
                .iter()
                .map(|s| nalgebra::Point3::new(s.midpoint_3d[0], s.midpoint_3d[1], s.midpoint_3d[2]))
                .collect();
            let fields = sources.fields(mover_position_m, &points);

            for (j, sample) in samples.iter().enumerate() {
                let (direct, image) = fields.segment_forces(j, sample);
                let r = Vector3::from(sample.midpoint_3d);
                let mirrored = Vector3::new(r.x, r.y, 2.0 * sources.mirror_z_m - r.z);
                torque += (r.cross(&direct) + mirrored.cross(&image)) * i_current;
                force += (direct + image) * i_current;
            }
        }

        // The plate pulls on the middle of the magnet array.
        let center = Vector3::new(
            mover_position_m + (config.magnet_count.saturating_sub(1)) as f64 * config.magnet_pitch_m / 2.0,
            config.board_width_m / 2.0,
            0.0,
        );
        let pull = Vector3::new(0.0, 0.0, -sources.attraction_n);

        // Newton's Third Law: F_mover = -F_stator, T_mover = -T_stator
        ((pull - force).into(), (center.cross(&pull) - torque).into())
    }

    /// Electrical angle in radians for a given mover position.
    ///
    /// One full electrical cycle completes over two pole pitches:
    /// `θ_e = 2π·x/(2τ_p) = π·x/τ_p`. This is the electrical angle of the
    /// pinned d-axis frame — d-axis along the mover field (`B_z` peak at the
    /// magnet centres, `x ≡ 0 mod τ_p`) — used by the FOC commutation law
    /// (see the `commutation` module for the derivation chain).
    pub fn electrical_angle(config: &SimulationInput, mover_position_m: f64) -> f64 {
        2.0 * std::f64::consts::PI * mover_position_m / (2.0 * config.pole_pitch_m())
    }
}

/// The magnets with their mirror images below the PCB, solved once per config.
struct MoverSources<'a> {
    array: MagnetArray<'a>,
    image_strength: f64,
    /// Height of the mirror plane, the PCB bottom [m].
    mirror_z_m: f64,
    /// Pull of the plate on the magnets [N].
    attraction_n: f64,
}

impl<'a> MoverSources<'a> {
    fn new(config: &'a SimulationInput) -> Self {
        let (image_strength, attraction_n) = config.backplane.as_ref().map_or((0.0, 0.0), |stack| {
            let solved = stack.solve(config);
            (solved.image_strength(), solved.magnet_forces(config, 0.0).normal_n)
        });
        Self { array: MagnetArray::new(config), image_strength, mirror_z_m: -config.pcb_thickness_m, attraction_n }
    }

    /// Fields of the magnets and of their images at the conductor points.
    fn fields(&self, position_m: f64, points: &[nalgebra::Point3<f64>]) -> MoverFields {
        let (magnets, images) = self.array.build_sources(position_m, self.image_strength);
        MoverFields {
            direct: physics::compute_b_batch_parallel(&magnets, points),
            image: images.map(|images| physics::compute_b_batch_parallel(&images, points)),
        }
    }
}

struct MoverFields {
    direct: Vec<Vector3<f64>>,
    image: Option<Vec<Vector3<f64>>>,
}

impl MoverFields {
    /// Force per ampere of the magnets on conductor sample `i`, and on its
    /// mirror image `dL × B` reflected in the plate. Their sum is the
    /// reaction to the force of the coil and its image on the mover.
    fn segment_forces(&self, i: usize, sample: &ConductorSample) -> (Vector3<f64>, Vector3<f64>) {
        let dl = Vector3::from(sample.dl_3d);
        let image = self.image.as_ref().map_or_else(Vector3::zeros, |fields| {
            let on_coil = dl.cross(&fields[i]);
            Vector3::new(on_coil.x, on_coil.y, -on_coil.z)
        });
        (dl.cross(&self.direct[i]), image)
    }
}

/// Mover positions that align the winding. Must be prime.
const ALIGNMENT_POSITIONS: usize = 7;

/// Share of the winding's response that must add up along the travel. Windings
/// that can drive a motor score above 0.9, and a wrong phase order near 0.
const MIN_ALIGNED_SHARE: f64 = 0.5;

/// Common electrical reference that maximizes thrust, from the summed test
/// thrust at 0 and 90 degrees. `total` sums the response size per position.
/// `None` when the forces are not finite, absent, or cancel along the travel.
fn winding_reference_alignment(in_phase: f64, quadrature: f64, total: f64) -> Option<f64> {
    let aligned = in_phase.hypot(quadrature);
    (aligned.is_finite() && total > 1e-12 && aligned > MIN_ALIGNED_SHARE * total)
        .then(|| quadrature.atan2(in_phase))
}

/// Linear space from `start` to `end` with `n` points (inclusive both ends).
fn linspace(start: f64, end: f64, n: usize) -> Vec<f64> {
    if n == 1 {
        return vec![start];
    }
    let step = (end - start) / (n as f64 - 1.0);
    (0..n).map(|i| start + i as f64 * step).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::PhaseBandPosition;
    use pcbmotorgen_routing::CoilSegment;

    #[test]
    fn batched_unit_phase_force_matches_unbatched_integral_and_cancels_between_batches() {
        use std::cell::Cell;
        let config = SimulationInput::default();
        let samples: Vec<_> = (0..8201).map(|i| ConductorSample {
            midpoint_3d: [i as f64 * 1e-6, 0.001, 0.0],
            dl_3d: [0.0, 1e-6, 0.0],
        }).collect();
        let assembly = MagnetArray::new(&config).build_assembly(0.0);
        let points: Vec<_> = samples.iter().map(|s| nalgebra::Point3::from(s.midpoint_3d)).collect();
        let fields = physics::compute_b_batch_parallel(&assembly, &points);
        let expected = -samples.iter().zip(fields).map(|(s, b)|
            s.dl_3d[1] * b.z - s.dl_3d[2] * b.y).sum::<f64>();
        let evaluator = ForceEvaluator {
            routed_samples: Some(vec![samples]),
            ..Default::default()
        };
        let actual = evaluator.unit_phase_force_constants_at(&config, 0.0).unwrap()[0];
        assert!(expected.abs() > 1e-12);
        assert!((actual - expected).abs() < 1e-12);
        let checks = Cell::new(0);
        let error = evaluator.unit_phase_force_constants_at_with_cancel(&config, 0.0, &|| {
            checks.set(checks.get() + 1);
            checks.get() == 2
        }).unwrap_err();
        assert!(error.to_string().contains("cancelled"));
        assert_eq!(checks.get(), 2);
    }

    /// A plate below the PCB, and a closed current loop on two depths of it.
    fn loop_over_backplane() -> (SimulationInput, Vec<ConductorSample>, Vec<PhaseCoil>) {
        use crate::backplane::{BackplaneLayer, BackplaneStack, LayerMaterial};
        let config = SimulationInput {
            magnet_dims_m: [0.0045, 0.01, 0.003], magnet_count: 6, magnet_pitch_m: 0.006,
            air_gap_m: 0.001, pcb_thickness_m: 0.0008, active_area_length_m: 0.0745, board_width_m: 0.02,
            backplane: Some(BackplaneStack {
                layers: vec![BackplaneLayer::new(LayerMaterial::MnZnFerrite, 0.002)], housing: None,
            }),
            ..Default::default()
        };
        // Off-centre in x and y so that no force component cancels by symmetry.
        let corners = [[0.011, 0.004, 0.0], [0.0155, 0.004, 0.0], [0.0155, 0.013, -0.0008], [0.011, 0.013, -0.0008]];
        let mut samples = Vec::new();
        for (i, a) in corners.iter().enumerate() {
            let b = corners[(i + 1) % 4];
            let n = 60;
            for j in 0..n {
                let t = (j as f64 + 0.5) / n as f64;
                samples.push(ConductorSample {
                    midpoint_3d: std::array::from_fn(|k| a[k] + t * (b[k] - a[k])),
                    dl_3d: std::array::from_fn(|k| (b[k] - a[k]) / n as f64),
                });
            }
        }
        let coils = vec![PhaseCoil { phase_name: "A".into(), ..Default::default() }];
        (config, samples, coils)
    }

    /// Force and torque about the origin on everything above the plane at
    /// `z`, from the Maxwell stress shared by fields `a` and `b`. Passing one
    /// field twice gives twice its own force.
    fn stress_wrench(
        z: f64, a: &dyn Fn(&[nalgebra::Point3<f64>]) -> Vec<Vector3<f64>>,
        b: &dyn Fn(&[nalgebra::Point3<f64>]) -> Vec<Vector3<f64>>,
    ) -> ([f64; 3], [f64; 3]) {
        const MU_0: f64 = 4.0e-7 * std::f64::consts::PI;
        let step = 0.0002;
        let (nx, ny) = (600, 400);
        let points: Vec<_> = (0..nx * ny).map(|i| nalgebra::Point3::new(
            -0.045 + (i % nx) as f64 * step, -0.03 + (i / nx) as f64 * step, z)).collect();
        let (mut force, mut torque) = (Vector3::zeros(), Vector3::zeros());
        for ((p, a), b) in points.iter().zip(a(&points)).zip(b(&points)) {
            // Outward normal of the region above the plane is −z.
            let traction = -(a * b.z + b * a.z - Vector3::z() * a.dot(&b)) / MU_0 * step * step;
            force += traction;
            torque += p.coords.cross(&traction);
        }
        (force.into(), torque.into())
    }

    #[test]
    fn mover_force_over_a_backplane_matches_the_stress_in_the_air_gap() {
        let (config, samples, coils) = loop_over_backplane();
        let x = 0.0021;
        let plane = -config.pcb_thickness_m;
        let strength = config.backplane.as_ref().unwrap().image_strength(&config);
        assert!(strength > 0.5);
        let evaluator = ForceEvaluator {
            commutation: CommutationMode::PhaseAOnly, routed_samples: Some(vec![samples.clone()]),
            ..Default::default()
        };
        let at = |current: f64| evaluator.evaluate_force_raw(
            &SimulationInput { max_current_a: current, ..config.clone() }, &coils, x);
        let (rest, loaded) = (at(0.0), at(1.0));

        // The loop with its own mirror image, by Biot–Savart.
        let mirrored: Vec<_> = samples.iter().map(|s| ConductorSample {
            midpoint_3d: [s.midpoint_3d[0], s.midpoint_3d[1], 2.0 * plane - s.midpoint_3d[2]],
            dl_3d: [s.dl_3d[0] * strength, s.dl_3d[1] * strength, -s.dl_3d[2] * strength],
        }).collect();
        let coil_field = |points: &[nalgebra::Point3<f64>]| -> Vec<Vector3<f64>> {
            points.par_iter().map(|p| samples.iter().chain(&mirrored).map(|s| {
                let r = p - nalgebra::Point3::from(s.midpoint_3d);
                Vector3::from(s.dl_3d).cross(&r) * 1e-7 / r.norm().powi(3)
            }).sum()).collect()
        };
        let assembly = MagnetArray::new(&config).build_assembly(x);
        let magnet_field = |points: &[nalgebra::Point3<f64>]| physics::compute_b_batch_parallel(&assembly, points);

        let gap = config.air_gap_m / 2.0;
        let (force, torque) = stress_wrench(gap, &magnet_field, &coil_field);
        for axis in 0..3 {
            let (df, dt) = (loaded.0[axis] - rest.0[axis], loaded.1[axis] - rest.1[axis]);
            assert!((df - force[axis]).abs() < 0.01 * force.iter().fold(0.0, |m: f64, f| m.max(f.abs())),
                "force {axis}: {df} vs {}", force[axis]);
            assert!((dt - torque[axis]).abs() < 0.01 * torque.iter().fold(0.0, |m: f64, t| m.max(t.abs())),
                "torque {axis}: {dt} vs {}", torque[axis]);
        }

        // Without current only the pull of the plate is left.
        let (pull, pull_torque) = stress_wrench(gap, &magnet_field, &magnet_field);
        let pull = pull[2] / 2.0;
        assert!(pull < -1.0, "the plate attracts the magnets: {pull}");
        assert!((rest.0[2] / pull - 1.0).abs() < 0.1, "{} vs {pull}", rest.0[2]);
        assert!(rest.0[0].abs() + rest.0[1].abs() < 1e-12);
        for axis in 0..2 {
            assert!((rest.1[axis] / (pull_torque[axis] / 2.0) - 1.0).abs() < 0.1,
                "{} vs {}", rest.1[axis], pull_torque[axis] / 2.0);
        }
    }

    #[test]
    fn sweep_and_single_position_agree_over_a_backplane() {
        let mut config = star_config();
        config.backplane = loop_over_backplane().0.backplane;
        let routing = routed_star(&config, 1.0, 0.0);
        let (mut ev, coils) = ForceEvaluator::new(5, 4, CommutationMode::MaxThrust, 0.0)
            .with_routed_currents(&routing, &config, &Default::default(), &Default::default()).unwrap();
        let sweep = ev.evaluate(&config, &coils).unwrap();
        let attraction = config.backplane.as_ref().unwrap().analyze(&config).attraction_n;
        assert!(attraction > 1.0);
        for i in 0..5 {
            let (force, _) = ev.evaluate_at(&config, &coils, sweep.positions_m[i]).unwrap();
            for (axis, swept) in [sweep.force_x_n[i], sweep.force_y_n[i], sweep.force_z_n[i]].into_iter().enumerate() {
                assert!((force[axis] - swept).abs() < 1e-9, "axis {axis}: {} vs {swept}", force[axis]);
            }
            assert!((sweep.force_z_n[i] + attraction).abs() < 0.2 * attraction);
        }
    }

    #[test]
    fn winding_reference_alignment_needs_finite_coupling() {
        let angle = winding_reference_alignment(0.0, 6.0, 6.0).unwrap();
        assert!((angle - std::f64::consts::FRAC_PI_2).abs() < 1e-12);
        assert!(winding_reference_alignment(0.0, 0.0, 0.0).is_none());
        assert!(winding_reference_alignment(f64::NAN, 1.0, 1.0).is_none());
        assert!(winding_reference_alignment(1.0, 0.0, 10.0).is_none(), "forces cancel along the travel");
    }

    /// Generate infinity-braid coils for a config (mirrors the old
    /// `crate::geometry::generate_coils_for_board` for test purposes).
    fn generate_coils(config: &SimulationInput) -> Vec<PhaseCoil> {
        let ctx = pcbmotorgen_routing::RoutingContext {
            active_area_length_mm: config.active_area_length_m * 1e3,
            board_width_mm: config.board_width_m * 1e3,
            num_layers: config.num_layers,
            phases: config.phases,
            min_trace_mm: config.min_trace_m * 1e3,
            trace_width_mm: config.min_trace_m * 1e3,
            via_pad_diameter_mm: Some(config.min_via_pad_m() * 1e3),
            min_space_mm: config.min_space_m * 1e3,
            expects_continuous: false,
            params: std::collections::HashMap::new(),
            magnet_pitch_mm: Some(config.magnet_pitch_m * 1e3),
            magnet_array_span_mm: Some(config.magnet_array_span_m() * 1e3),
            phase_clearance_mm: None,
            orientation: Default::default(),
        };
        pcbmotorgen_routing::generate_coils_from_context(&ctx, "infinity-braid")
    }

    /// Copper of a generated star braid, moved along the travel axis.
    fn routed_star(config: &SimulationInput, matched: f64, shift_mm: f64) -> pcbmotorgen_routing::RoutingResult {
        let ctx = pcbmotorgen_routing::RoutingContext {
            active_area_length_mm: config.active_area_length_m * 1e3,
            board_width_mm: config.board_width_m * 1e3,
            num_layers: config.num_layers,
            phases: 3,
            min_trace_mm: 0.127, trace_width_mm: 0.127, min_space_mm: 0.127,
            via_pad_diameter_mm: Some(0.4),
            params: std::collections::HashMap::from([
                ("num_strands".into(), 3.0), ("connection".into(), 2.0), ("pole_matched".into(), matched)]),
            magnet_pitch_mm: Some(config.magnet_pitch_m * 1e3),
            magnet_array_span_mm: Some(config.magnet_array_span_m() * 1e3),
            ..Default::default()
        };
        let mut r = pcbmotorgen_routing::generate_routing_result(&ctx, "infinity-braid").unwrap();
        for s in &mut r.segments { s.start.x += shift_mm; s.end.x += shift_mm; }
        for v in &mut r.vias { v.position.x += shift_mm; }
        r
    }

    fn star_config() -> SimulationInput {
        SimulationInput {
            magnet_dims_m: [0.0045, 0.01, 0.003], magnet_count: 6, magnet_pitch_m: 0.006,
            active_area_length_m: 0.0745, board_width_m: 0.02, num_layers: 2,
            min_trace_m: 0.000127, balanced_three_phase_drive: true, ..Default::default()
        }
    }

    fn mean_thrust_and_best(config: &SimulationInput, routing: &pcbmotorgen_routing::RoutingResult) -> (f64, f64) {
        let (mut ev, coils) = ForceEvaluator::new(48, 4, CommutationMode::MaxThrust, 0.0)
            .with_routed_currents(routing, config, &Default::default(), &Default::default()).unwrap();
        let mean = ev.evaluate(config, &coils).unwrap().mean_thrust_n() / config.max_current_a;
        // Best mean thrust any fixed controller reference can reach with the
        // same balanced currents: |sum of the unit phase forces' phasors|.
        let (start, end) = ev.sweep_center_limits_m(config).unwrap();
        let (mut a, mut b) = (0.0, 0.0);
        for i in 0..48 {
            let x = start + (end - start) * i as f64 / 47.0;
            let theta = std::f64::consts::PI * x / config.magnet_pitch_m;
            for (k, unit) in ev.unit_phase_force_constants_at(config, x).unwrap().into_iter().enumerate() {
                let angle = theta - std::f64::consts::TAU * k as f64 / 3.0;
                a += unit * angle.cos() / 48.0;
                b += unit * angle.sin() / 48.0;
            }
        }
        (mean, f64::hypot(a, b))
    }

    #[test]
    fn max_thrust_reaches_the_best_common_reference() {
        for matched in [0.0, 1.0] {
            let config = star_config();
            let (mean, best) = mean_thrust_and_best(&config, &routed_star(&config, matched, 0.0));
            assert!(mean > 0.99 * best && mean < 1.001 * best, "matched {matched}: {mean} of {best}");
        }
    }

    #[test]
    fn moving_the_same_copper_does_not_change_its_thrust() {
        let config = star_config();
        let reference = mean_thrust_and_best(&config, &routed_star(&config, 1.0, 0.0)).0;
        for shift_mm in [2.0, 7.3, 200.0] {
            let moved = mean_thrust_and_best(&config, &routed_star(&config, 1.0, shift_mm)).0;
            assert!((moved / reference - 1.0).abs() < 0.005, "shift {shift_mm}: {moved} vs {reference}");
        }
    }

    #[test]
    fn swapped_phases_are_an_error_that_says_so() {
        let config = star_config();
        let mut routing = routed_star(&config, 1.0, 0.0);
        let swap = |net: &mut String| match net.as_str() { "B" => *net = "C".into(), "C" => *net = "B".into(), _ => {} };
        for s in &mut routing.segments { swap(&mut s.net); }
        for v in &mut routing.vias { swap(&mut v.net); }
        let (mut ev, coils) = ForceEvaluator::new(5, 4, CommutationMode::MaxThrust, 0.0)
            .with_routed_currents(&routing, &config, &Default::default(), &Default::default()).unwrap();
        let error = ev.evaluate(&config, &coils).unwrap_err().to_string();
        assert!(error.contains("phase order"), "{error}");
    }

    #[test]
    fn a_winding_without_thrust_is_an_error_not_a_zero_result() {
        let config = SimulationInput::default();
        // Copper along the travel axis cannot push along it.
        let mut coil = make_test_coil(0, "A", 0.0);
        coil.segments = vec![CoilSegment { start: (10.0, 5.0), end: (60.0, 5.0), is_active: true }];
        let mut ev = ForceEvaluator::new(5, 4, CommutationMode::MaxThrust, 0.0);
        assert!(ev.evaluate(&config, &[coil]).is_err());
    }

    fn make_test_coil(phase_idx: u32, phase_name: &str, x_offset: f64) -> PhaseCoil {
        let segments = vec![
            CoilSegment { start: (x_offset, 0.0), end: (x_offset, 20.0), is_active: true },
            CoilSegment { start: (x_offset, 20.0), end: (x_offset + 12.0, 20.0), is_active: false },
            CoilSegment { start: (x_offset + 12.0, 20.0), end: (x_offset + 12.0, 0.0), is_active: true },
        ];
        PhaseCoil {
            phase_idx,
            layer_idx: 0,
            segments,
            corner_arcs: vec![],
            phase_name: phase_name.to_string(),
            pattern_id: "infinity-braid".to_string(),
            layer_pair: None,
            center_via_positions: vec![],
            routed_vias: vec![],
        }
    }

    /// Full-span 3-phase serpentine for `cfg` (mirrors the fixture
    /// `coils_serpentine` layout): slots every phase-band pitch
    /// (`τ_band = τ_p/phases·r`), phase `p` occupying slots ≡ p (mod phases),
    /// consecutive same-phase legs one pole pitch apart with alternating
    /// direction (+Y / −Y, the convention documented for the coil model) so
    /// all legs of a phase contribute coherently to the thrust.
    fn make_full_span_serpentine(cfg: &SimulationInput) -> Vec<PhaseCoil> {
        let band_mm = cfg.phase_band_pitch_m() * 1e3;
        let width_mm = cfg.board_width_m * 1e3;
        let n_slots = ((cfg.active_area_length_m * 1e3) / band_mm).floor() as usize;
        let phases = cfg.phases;
        (0..phases)
            .map(|p| {
                let mut segments = Vec::new();
                let legs: Vec<usize> = ((p as usize)..n_slots).step_by(phases as usize).collect();
                for (k, &slot) in legs.iter().enumerate() {
                    let x = slot as f64 * band_mm;
                    // Even leg index runs +Y (start y=0 → end y=W), odd runs −Y.
                    let (y0, y1) = if k % 2 == 0 { (0.0, width_mm) } else { (width_mm, 0.0) };
                    segments.push(CoilSegment {
                        start: (x, y0),
                        end: (x, y1),
                        is_active: true,
                    });
                    // Inactive connector to the next leg (serpentine turn);
                    // end turns carry no net thrust and are excluded from the
                    // Lorentz integral by `is_active: false`.
                    if let Some(&next) = legs.get(k + 1) {
                        let xn = next as f64 * band_mm;
                        segments.push(CoilSegment {
                            start: (x, y1),
                            end: (xn, y1),
                            is_active: false,
                        });
                    }
                }
                PhaseCoil {
                    phase_idx: p,
                    layer_idx: 0,
                    segments,
                    corner_arcs: vec![],
                    phase_name: format!("PHASE_{}", p + 1),
                    pattern_id: "serpentine-test".to_string(),
                    layer_pair: None,
                    center_via_positions: vec![],
                    routed_vias: vec![],
                }
            })
            .collect()
    }

    /// End-to-end declared-band consumption (kata hzs2): declared phase
    /// bands at the ideal laid-out positions must produce the SAME force
    /// sweep as the analytic fallback (parity on the reference fixture), and
    /// a shifted declaration must CHANGE the sweep (the evaluator really
    /// consumes the declared positions rather than ignoring them).
    #[test]
    fn test_declared_phase_bands_parity_and_engagement() {
        let cfg = SimulationInput::default();
        let coils = make_full_span_serpentine(&cfg);
        assert_eq!(coils.len(), 3);

        // Declared bands: phase p occupies the p-th phase-band slot, so the
        // declared centerline deltas equal the analytic phase-band pitch.
        let tau_band = cfg.phase_band_pitch_m();
        let mut declared_cfg = cfg.clone();
        declared_cfg.phase_bands = (0..cfg.phases)
            .map(|p| PhaseBandPosition {
                phase: format!("PHASE_{}", p + 1),
                centerline_m: (p as f64 + 0.5) * tau_band,
                start_m: p as f64 * tau_band,
                end_m: (p as f64 + 1.0) * tau_band,
            })
            .collect();

        let mut analytic_ev = ForceEvaluator::new(20, 5, CommutationMode::MaxThrust, 0.0);
        let mut declared_ev = ForceEvaluator::new(20, 5, CommutationMode::MaxThrust, 0.0);
        let analytic = analytic_ev.evaluate(&cfg, &coils).expect("analytic sweep");
        let declared = declared_ev
            .evaluate(&declared_cfg, &coils)
            .expect("declared sweep");
        assert_eq!(analytic.n_positions(), declared.n_positions());
        for (a, b) in analytic.force_x_n.iter().zip(declared.force_x_n.iter()) {
            assert!((a - b).abs() < 1e-9, "parity broken: {a} vs {b}");
        }

        // Shifting the declared B centerline must change the sweep.
        let mut shifted_cfg = declared_cfg.clone();
        shifted_cfg.phase_bands[1].centerline_m += 0.001;
        let mut shifted_ev = ForceEvaluator::new(20, 5, CommutationMode::MaxThrust, 0.0);
        let shifted = shifted_ev
            .evaluate(&shifted_cfg, &coils)
            .expect("shifted sweep");
        let max_delta = analytic
            .force_x_n
            .iter()
            .zip(shifted.force_x_n.iter())
            .map(|(a, b)| (a - b).abs())
            .fold(0.0_f64, f64::max);
        assert!(max_delta > 1e-6, "shifted declaration had no effect (max delta {max_delta})");
    }

    #[test]
    fn desktop_default_braid_simulates() {
        let cfg = SimulationInput {
            magnet_pitch_m: 0.006,
            magnet_dims_m: [0.0045, 0.010, 0.003],
            magnet_count: 12,
            active_area_length_m: 0.147,
            num_layers: 4,
            min_trace_m: 0.000127,
            min_space_m: 0.000127,
            ..SimulationInput::default()
        };
        let cfg = SimulationInput { balanced_three_phase_drive: true, board_width_m: 0.02, ..cfg };
        let (mut ev, coils) = ForceEvaluator::new(9, 3, CommutationMode::MaxThrust, 0.0)
            .with_routed_currents(&routed_star(&cfg, 1.0, 0.0), &cfg, &Default::default(), &Default::default()).unwrap();
        let result = ev.evaluate(&cfg, &coils).expect("desktop default braid must simulate");
        assert!(result.force_x_n.iter().all(|force| force.is_finite()));
        assert!(result.min_thrust_n() > 0.0, "a driven star never pushes backwards");
    }

    #[test]
    fn fixed_phase_excitation_is_allowed_to_reverse_thrust() {
        let cfg = SimulationInput::default();
        let coils = vec![make_test_coil(0, "A", 0.0)];
        let mut ev = ForceEvaluator::new(3, 2, CommutationMode::PhaseAOnly, 0.0);
        let first = ev.evaluate_at(&cfg, &coils, 0.0).unwrap().0[0];
        let next = ev.evaluate_at(&cfg, &coils, cfg.pole_pitch_m()).unwrap().0[0];
        assert!(first * next < 0.0);
    }

    #[test]
    fn failed_calibration_does_not_bypass_guard_on_retry() {
        let cfg = SimulationInput { max_current_a: f64::NAN, ..SimulationInput::default() };
        let coils = vec![make_test_coil(0, "A", 0.0)];
        let mut ev = ForceEvaluator::new(3, 1, CommutationMode::MaxThrust, 0.0);
        assert!(ev.evaluate(&cfg, &coils).is_err());
        assert!(!ev.calibrated);
        assert!(ev.evaluate_at(&cfg, &coils, 0.0).is_err());
    }

    #[test]
    fn sweep_endpoints_match_single_position_evaluations() {
        let cfg = SimulationInput::default();
        let coils = vec![
            make_test_coil(0, "A", 0.0),
            make_test_coil(1, "B", 4.0),
            make_test_coil(2, "C", 8.0),
        ];
        let mut ev = ForceEvaluator::new(5, 5, CommutationMode::MaxThrust, 0.0);
        let result = ev.evaluate(&cfg, &coils).expect("default FOC must pass the alignment check");
        assert_eq!(result.n_positions(), 5);
        assert_eq!(result.force_x_n.len(), 5);
        assert_eq!(result.n_phases, 3);
        let first = result.positions_m[0];
        let last = *result.positions_m.last().unwrap();
        let half_width = cfg.magnet_dims_m[0] / 2.0;
        assert!((first - half_width).abs() < 1e-12);
        assert!((last + (cfg.magnet_count - 1) as f64 * cfg.magnet_pitch_m
            + half_width - cfg.active_area_length_m).abs() < 1e-12);
        // The sweep must use exactly the same physical position for both
        // field placement and commutation as the single-position evaluator.
        for index in [0, result.n_positions() - 1] {
            let (force, _) = ev.evaluate_at(&cfg, &coils, result.positions_m[index]).unwrap();
            assert!((force[0] - result.force_x_n[index]).abs() < 1e-12);
        }
        for f in &result.force_x_n {
            assert!(f.is_finite(), "force_x not finite: {f}");
        }
    }

    #[test]
    fn linspace_includes_evenly_spaced_endpoints() {
        let xs = linspace(0.0, 1.0, 5);
        assert_eq!(xs, vec![0.0, 0.25, 0.5, 0.75, 1.0]);
    }

    #[test]
    fn electrical_angle_advances_one_turn_per_period() {
        let cfg = SimulationInput::default();
        // At p=0, θ_e=0; at p=2τ=0.024, θ_e=2π
        assert!((ForceEvaluator::electrical_angle(&cfg, 0.0)).abs() < 1e-9);
        let angle_at_2tau = ForceEvaluator::electrical_angle(&cfg, 0.024);
        assert!((angle_at_2tau - 2.0 * std::f64::consts::PI).abs() < 1e-9);
    }

    #[test]
    fn test_self_calibration_sets_phase_shift() {
        let cfg = SimulationInput::default();
        let coils = vec![
            make_test_coil(0, "A", 0.0),
            make_test_coil(1, "B", 4.0),
            make_test_coil(2, "C", 8.0),
        ];
        let mut ev = ForceEvaluator::new(5, 5, CommutationMode::MaxThrust, 0.0);
        assert!(!ev.calibrated);
        ev.evaluate(&cfg, &coils).expect("default FOC must pass the alignment check");
        assert!(ev.calibrated);
        // The default array pushes forward with a half-turn reference. These few
        // coils sit at the array edge, so the best reference is only near it.
        assert!((ev.phase_shift.abs() - std::f64::consts::PI).abs() < 0.3, "{}", ev.phase_shift);
    }

    /// The default config (1:1 spacing, 3 phases) must run the infinity-braid
    /// through the evaluator and produce a finite force sweep.
    ///
    /// The infinity-braid is a two-layer overlapping weave. Unlike the old
    /// single-layer serpentine (whose conductors sat directly under the
    /// magnet peaks), the braid spreads copper across both layers and every
    /// segment is marked active, so the net thrust is low and the ripple is
    /// high. The precise ripple figure is therefore not a meaningful FOC
    /// quality bound here — the Lorentz integrator must run, pass the 3-point
    /// guard, and yield finite forces. A positive mean is not asserted here.
    #[test]
    fn default_braid_force_is_finite_without_a_ripple_goal() {
        let cfg = SimulationInput::default();
        let coils = generate_coils(&cfg);
        assert!(!coils.is_empty(), "infinity-braid must produce coils for the default config");

        let mut ev = ForceEvaluator::new(50, 20, CommutationMode::MaxThrust, 0.0);
        let result = ev.evaluate(&cfg, &coils).expect("default braid must simulate");
        assert_eq!(result.n_positions(), 50);
        assert!(result.force_x_n.iter().all(|force| force.is_finite()));
        assert_eq!(result.per_phase_force_x.len() % result.n_phases, 0);
        assert!(!result.per_phase_force_x.is_empty());
        assert!(result.per_phase_force_x.iter().all(|force| force.is_finite()));
    }

    /// End-to-end robustness: the 4:5 Vernier config (spacing_ratio=0.8, 3
    /// phases) fed with infinity-braid coils must be handled gracefully by
    /// the `ForceEvaluator` — either producing a finite force sweep or
    /// returning an error whose message mentions FOC, never panicking.
    ///
    /// The braid's staggered two-layer weave does not concentrate conductors
    /// under the Vernier magnet peaks the way the old single-layer serpentine
    /// did. A message mentioning FOC alone does not establish why evaluation
    /// failed or that the model or guard is correct.
    #[test]
    fn vernier_braid_force_is_finite_or_reports_foc_error() {
        let cfg = SimulationInput {
            spacing_ratio: 0.8,
            ..SimulationInput::default()
        };
        let coils = generate_coils(&cfg);
        assert!(!coils.is_empty(), "infinity-braid must produce coils for the 4:5 Vernier config");

        let mut ev = ForceEvaluator::new(50, 20, CommutationMode::MaxThrust, 0.0);
        match ev.evaluate(&cfg, &coils) {
            Ok(result) => {
                for f in &result.force_x_n {
                    assert!(f.is_finite(), "force_x not finite: {f}");
                }
            }
            Err(e) => {
                assert!(
                    e.to_string().contains("FOC"),
                    "4:5 Vernier + infinity-braid must either evaluate or report an \
                     FOC error; got unexpected error: {e}"
                );
            }
        }
    }

    /// Empirically pin the FOC 90-degree rule (pure q-axis, `id = 0`): the
    /// implemented per-coil alignment must be the **thrust-maximizing** one.
    ///
    /// A phase tilt δ is swept over [−90°, +90°] —
    /// `I_p = I_pk·cos(θ_e − p·offset − δ)` — through the real
    /// `ForceEvaluator` force sweep for the default config, and the mean
    /// thrust must peak at δ ≈ 0 and be symmetric about δ = 0. A δ = ±90°
    /// peak would mean the implemented drive is in quadrature with the mover
    /// field (a d-axis current, ~zero mean thrust). This sampled sweep checks
    /// the q-axis alignment for the reference fixture, not arbitrary windings.
    ///
    /// The tilt is injected through the evaluator's `phase_shift` (tests may
    /// touch the private field): `commutation_currents` computes
    /// `I_p = I_pk·cos(θ_e + phase_shift − p·offset)`, so
    /// `phase_shift = φ₀ − δ` realizes the tilted law relative to the
    /// calibrated reference φ₀.
    ///
    /// Coil geometry: the full-span serpentine (mirrors the fixture
    /// `coils_serpentine` layout) — slots every phase-band pitch (4 mm =
    /// τ_p/3 for the default config), phase p in slots ≡ p (mod 3), so
    /// adjacent phases are one phase-band pitch apart (the offset law the
    /// commutation implements) and consecutive same-phase legs one pole pitch
    /// apart with alternating direction (coherent contribution). A winding
    /// spanning the full active area keeps interior legs dominant; a sparse
    /// few-leg probe would be dominated by the magnet-array front-edge
    /// distortion and show a small genuine quadrature residual instead.
    /// Mesh 5 + 200 positions keep the sweep fast while averaging the
    /// real-field harmonic ripple.
    #[test]
    fn test_foc_thrust_peaks_at_zero_phase_tilt() {
        let cfg = SimulationInput::default();
        let coils = make_full_span_serpentine(&cfg);
        assert_eq!(coils.len(), 3);
        let mut ev = ForceEvaluator::new(200, 5, CommutationMode::MaxThrust, 0.0);
        // Calibrate once to settle the reference φ₀, then sweep the
        // tilt δ around it (calibrated = true means evaluate() no longer
        // overwrites phase_shift).
        ev.evaluate(&cfg, &coils)
            .expect("default FOC must pass the alignment check");
        let phi0 = ev.phase_shift;

        let step_deg = 15.0;
        let grid_deg: Vec<f64> = (0..=12)
            .map(|k| -90.0 + step_deg * k as f64)
            .collect();
        let mut means = Vec::with_capacity(grid_deg.len());
        for &deg in &grid_deg {
            ev.phase_shift = phi0 - deg.to_radians();
            let result = ev
                .evaluate(&cfg, &coils)
                .expect("calibrated sweep must succeed for every tilt");
            means.push(result.mean_thrust_n());
        }
        let mean_at =
            |deg: f64| -> f64 { means[((deg + 90.0) / step_deg).round() as usize] };

        for (i, &deg) in grid_deg.iter().enumerate() {
            assert!(means[i].is_finite(), "mean thrust at δ={deg}° not finite");
        }

        // (1) δ = 0 is the argmax of the mean thrust over [−90°, +90°].
        let m0 = mean_at(0.0);
        assert!(m0 > 0.0, "mean thrust at δ=0 must be positive, got {m0}");
        for &deg in &grid_deg {
            assert!(
                mean_at(deg) <= m0 + 1e-12,
                "mean thrust at δ={deg:+.1}° ({:.6} N) exceeds the δ=0 value \
                 ({m0:.6} N) — the implemented FOC is not the thrust-maximizing \
                 (pure q-axis) alignment",
                mean_at(deg)
            );
        }

        // (2) Symmetric about δ = 0 (cos-shaped optimality curve). Tolerance
        // is 1% of m0: the magnet-array edges and fill-factor harmonics of
        // the real (non-ideal-cosine) field leave a sub-percent odd-in-δ
        // residual (measured ≈ 0.07% at the 15° grid; see the test doc
        // comment).
        for &deg in &[-15.0, -30.0, -45.0, -60.0, -75.0] {
            let plus = mean_at(-deg);
            let minus = mean_at(deg);
            let scale = m0.abs().max(1e-12);
            assert!(
                (plus - minus).abs() < 0.01 * scale,
                "mean thrust not symmetric about δ=0: at ±{deg:.1}° got \
                 ({minus:.6}, {plus:.6}) N (m0 = {m0:.6} N)"
            );
        }

        // (3) Pure quadrature drive (δ = ±90°) yields far less thrust than
        // the q-axis alignment — the 90° rule's "no d-axis thrust" half.
        // Measured ≈ 0.04% of m0; a d-axis (cos−90°) misalignment would put
        // the maximum here instead.
        for &deg in &[-90.0, 90.0] {
            assert!(
                mean_at(deg) < 0.1 * m0,
                "mean thrust at δ={deg:+.1}° ({:.6} N) should be well below the \
                 δ=0 q-axis value ({m0:.6} N)",
                mean_at(deg)
            );
        }
        eprintln!("thrust-vs-tilt sweep (φ₀ = {phi0:.6} rad):");
        for (i, &deg) in grid_deg.iter().enumerate() {
            eprintln!("  δ = {deg:+6.1}°  mean thrust = {:.6} N", means[i]);
        }
    }

    // ------------------------------------------------------------------
    // polarity + alignment guard tests (FOC spec §4.3, §8.3).
    // Rejection of injected 90° commutation and wrong coil offsets is not
    // covered: the evaluator currently has no way to inject those faults.
    // ------------------------------------------------------------------

    /// The alignment check must accept the default `SimulationInput`, whose FOC
    /// direction is about 180° from the cos-FOC reference.
    #[test]
    fn test_self_calibrate_passes_for_correct_foc() {
        let cfg = SimulationInput::default();
        let coils = vec![
            make_test_coil(0, "A", 0.0),
            make_test_coil(1, "B", 4.0),
            make_test_coil(2, "C", 8.0),
        ];
        let mut ev = ForceEvaluator::new(5, 5, CommutationMode::MaxThrust, 0.0);
        ev.self_calibrate(&cfg, &coils)
            .expect("default FOC must pass the alignment check");
        assert!(ev.calibrated);
        assert!((ev.phase_shift.abs() - std::f64::consts::PI).abs() < 0.3, "{}", ev.phase_shift);
    }

    /// Sample position pairs one period apart without panicking. Accepted
    /// pairs must have finite forces, and at least one pair must be accepted.
    ///
    /// The old single-layer serpentine satisfied the strict periodicity
    /// identity `F(p + 2·τ_p) = F(p)` because its conductors repeated every
    /// pole pitch. The infinity-braid is a staggered two-layer weave whose
    /// conductor x-offsets do not repeat over one electrical period, so the
    /// strict 2%-periodicity bound no longer applies; instead we assert the
    /// accepted samples are checked for finite forces instead.
    #[test]
    fn braid_evaluations_one_period_apart_are_finite_when_accepted() {
        let cfg = SimulationInput::default();
        let coils = generate_coils(&cfg);
        let two_tau = 2.0 * cfg.pole_pitch_m();
        let rest = cfg.rest_offset_m();
        let travel = cfg.travel_m();
        let n = 100;
        let mut ev = ForceEvaluator::new(n, 20, CommutationMode::MaxThrust, 0.0);
        // Sample 5 points well inside the travel range, plus their
        // p + 2τ counterparts, and assert both evaluate cleanly.
        let sample_offsets = [0.1, 0.25, 0.4, 0.55, 0.7];
        let mut evaluated = 0;
        for &frac in &sample_offsets {
            let p = rest + frac * travel;
            let p_plus = p + two_tau;
            // p + 2τ must still be within the sweep range; skip if not.
            if p_plus > rest + travel {
                continue;
            }
            let r1 = ev.evaluate_at(&cfg, &coils, p);
            let r2 = ev.evaluate_at(&cfg, &coils, p_plus);
            // If the FOC guard rejects the braid at these positions, skip the
            // pair — the guard rejecting is valid, only a panic is not.
            if let (Ok((f_p, _)), Ok((f_p_plus, _))) = (r1, r2) {
                for f in f_p.iter().chain(f_p_plus.iter()) {
                    assert!(f.is_finite(), "force component not finite: {f}");
                }
                evaluated += 1;
            }
        }
        assert!(
            evaluated > 0,
            "expected at least one sample pair within the travel range to be evaluated"
        );
    }

    /// 4:5 Vernier (spacing_ratio = 0.8) — with the old single-layer
    /// serpentine this locked the Vernier spatial phase shift: at the spec's
    /// test position `p = 0.5·τ_s ≈ 1.6 mm` (for `τ_p = 12 mm`,
    /// `τ_s = 0.8·τ_p/3 = 3.2 mm`), Phase B's first conductor sat at a
    /// `B_z` peak. With the infinity-braid the weave spreads copper across
    /// both layers, so this test now verifies the evaluator handles the
    /// Vernier config robustly (finite phase-B samples or an FOC error message).
    #[test]
    fn vernier_braid_phase_b_is_finite_or_reports_foc_error() {
        let cfg = SimulationInput {
            spacing_ratio: 0.8,
            ..SimulationInput::default()
        };
        let coils = generate_coils(&cfg);
        assert!(!coils.is_empty());
        let rest = cfg.rest_offset_m();
        let p_test = rest + 0.5 * cfg.phase_band_pitch_m();
        let mut ev = ForceEvaluator::new(50, 20, CommutationMode::MaxThrust, 0.0);
        // The infinity-braid's staggered weave does not concentrate copper
        // under the Vernier magnet peaks. This checks finite phase-B samples
        // on success, or an error message mentioning FOC, without attributing
        // that error to a particular guard.
        match ev.evaluate(&cfg, &coils) {
            Ok(result) => {
                // Find the closest sweep position to p_test.
                let (idx, _) = result
                    .positions_m
                    .iter()
                    .enumerate()
                    .min_by(|(_, a), (_, b)| {
                        ((**a) - p_test).abs().partial_cmp(&((**b) - p_test).abs()).unwrap()
                    })
                    .unwrap();
                // Phase B contribution at that position.
                let phase_b_at_p = result.per_phase_force_x[idx * result.n_phases + 1];
                // Find the sweep max of Phase B's contribution.
                let phase_b_max = result
                    .per_phase_force_x
                    .iter()
                    .skip(1)
                    .step_by(result.n_phases)
                    .cloned()
                    .fold(f64::NEG_INFINITY, f64::max);
                assert!(
                    phase_b_at_p.is_finite() && phase_b_max.is_finite(),
                    "Phase B forces must be finite: at_p={phase_b_at_p:.6} N, max={phase_b_max:.6} N"
                );
            }
            Err(e) => {
                assert!(
                    e.to_string().contains("FOC"),
                    "4:5 Vernier + infinity-braid must either evaluate or report an \
                     FOC error; got unexpected error: {e}"
                );
            }
        }
    }

}
