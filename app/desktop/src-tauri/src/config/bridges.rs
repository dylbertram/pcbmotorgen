//! Bridge methods on [`LinearMotorConfig`](super::LinearMotorConfig): conversion
//! to the leaf crates (`RoutingContext`,
//! `DesignRules`, `SimulationInput`, `PhaseCoil`s, routing-pattern id).

use super::LinearMotorConfig;

impl LinearMotorConfig {
    /// Extend the board until the generated copper covers the whole requested
    /// length. A length without any travel is left for validation to report.
    pub fn sized_for_travel(mut self) -> Self {
        if self.active_area_length_m > self.magnet_array_span_m() {
            self.active_area_length_m = pcbmotorgen_routing::covering_length_mm(
                &self.routing_context(), &self.routing_pattern_id()) * 1e-3;
        }
        self
    }

    /// Build a `RoutingContext` snapshot for the current config.
    ///
    /// The parent config remains SI/metres; the routing crate's public
    /// contract is millimetres, so this is the unit-conversion boundary.
    pub fn routing_context(&self) -> pcbmotorgen_routing::RoutingContext {
        pcbmotorgen_routing::RoutingContext {
            active_area_length_mm: self.active_area_length_m * 1e3,
            board_width_mm: self.board_width_m * 1e3,
            num_layers: self.num_layers.max(1),
            phases: self.phases.max(1),
            min_trace_mm: self.min_trace_m * 1e3,
            trace_width_mm: self.trace_width_m * 1e3,
            via_pad_diameter_mm: Some(self.design_rules().via_pad_diameter_mm()),
            min_space_mm: self.min_space_m * 1e3,
            expects_continuous: false,
            params: self.routing_params.clone(),
            orientation: self.routing_orientation,
            // Magnet layout: lets patterns align their repeating unit to the
            // pole pitch so the traces regenerate when the magnets change.
            magnet_pitch_mm: Some(self.magnet_pitch_m * 1e3),
            magnet_array_span_mm: Some(self.magnet_array_span_m() * 1e3),
            // No config field maps to an explicit inter-phase clearance yet;
            // `None` keeps the documented `min_space_mm` fallback (do not
            // invent UI config here).
            phase_clearance_mm: None,
        }
    }

    /// Build a `DesignRules` DFM snapshot for the current config. DesignRules
    /// are millimetres and owned by the DFM crate (pcbmotorgen-dfm, kata 0rgs);
    /// this bridge mirrors the config's copper sizing into it.
    pub fn design_rules(&self) -> pcbmotorgen_dfm::DesignRules {
        pcbmotorgen_dfm::DesignRules {
            min_trace_mm: self.min_trace_m * 1e3,
            trace_width_mm: self.trace_width_m * 1e3,
            min_space_mm: self.min_space_m * 1e3,
            min_via_drill_mm: self.min_via_drill_m * 1e3,
            min_via_annular_ring_mm: self.min_via_annular_ring_m * 1e3,
        }
    }

    /// Map the config verbatim onto a `SimulationInput` (single source of
    /// truth for all physics/derived arithmetic lives in the simulation crate).
    pub fn to_simulation(&self) -> pcbmotorgen_simulation::SimulationInput {
        pcbmotorgen_simulation::SimulationInput {
            magnet_dims_m: self.magnet_dims_m,
            magnet_count: self.magnet_count,
            magnet_pitch_m: self.magnet_pitch_m,
            magnet_remanence_t: self.magnet_remanence_t,
            active_area_length_m: self.active_area_length_m,
            board_width_m: self.board_width_m,
            pcb_thickness_m: self.pcb_thickness_m,
            pcb_stackup: self.pcb_stackup.clone(),
            air_gap_m: self.air_gap_m,
            strands_per_phase: self.strands_per_phase,
            phases: self.phases,
            spacing_ratio: self.spacing_ratio,
            max_current_a: self.max_current_a,
            supply_voltage_v: self.supply_voltage_v,
            // The simulation treats `min_trace_m` as the conductor width for
            // resistance and ampacity, so hand it the nominal (actual) width;
            // the design-rule floor lives in `DesignRules.min_trace_mm`.
            min_trace_m: self.trace_width_m,
            min_space_m: self.min_space_m,
            min_via_drill_m: self.min_via_drill_m,
            min_via_annular_ring_m: self.min_via_annular_ring_m,
            max_layers: self.max_layers,
            num_layers: self.num_layers,
            drive_frequency_hz: self.drive_frequency_hz,
            max_temperature_rise_c: self.max_temperature_rise_c,
            target_force_n: self.target_force_n,
            peak_force_n: self.peak_force_n,
            friction_n: self.friction_n,
            carriage_mass_kg: self.carriage_mass_kg,
            max_accel_m_s2: self.max_accel_m_s2,
            capacitor_bank_uf: self.capacitor_bank_uf,
            // No config field maps to declared phase bands yet; empty keeps
            // the analytic commutation offsets (kata hzs2 fallback).
            phase_bands: Vec::new(),
            // The neutral of a star has no return path, so its phase currents
            // sum to zero for either belt polarity.
            balanced_three_phase_drive: self.routing_pattern_id() == "infinity-braid"
                && self.phases == 3
                && self.routing_params.get("connection") == Some(&2.0),
            backplane: self.backplane.clone(),
        }
    }

    /// Generate validated `PhaseCoil`s for the selected routing pattern.
    #[cfg(test)]
    pub fn generate_coils_for_board(&self) -> Vec<pcbmotorgen_routing::PhaseCoil> {
        let id = self.routing_pattern_id();
        pcbmotorgen_routing::generate_coils_from_context(&self.routing_context(), &id)
    }

    /// The resolved routing-pattern id (defaults to `infinity-braid` when blank).
    pub fn routing_pattern_id(&self) -> String {
        let trimmed = self.routing_pattern.trim();
        if trimmed.is_empty() {
            "infinity-braid".to_string()
        } else {
            trimmed.to_string()
        }
    }
}

// ---------------------------------------------------------------------------
// Tests — conversion boundaries
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_three_phase_star_uses_balanced_drive() {
        let mut cfg = LinearMotorConfig::default();
        cfg.routing_params = std::collections::HashMap::from([("connection".into(), 2.0), ("pole_matched".into(), 1.0)]);
        assert!(cfg.to_simulation().balanced_three_phase_drive);
        cfg.phases = 1;
        assert!(!cfg.to_simulation().balanced_three_phase_drive, "single-phase imported boards must not inherit a three-phase command");
        cfg.phases = 3;
        cfg.routing_params.remove("pole_matched");
        assert!(cfg.to_simulation().balanced_three_phase_drive, "star currents sum to zero whatever the belt polarity");
        cfg.routing_params.insert("connection".into(), 1.0);
        assert!(!cfg.to_simulation().balanced_three_phase_drive);
    }

    #[test]
    fn routing_receives_the_same_via_pad_size_as_dfm() {
        let mut cfg = LinearMotorConfig::default();
        for (drill_m, ring_m) in [(0.2e-3, 0.1e-3), (0.4e-3, 0.15e-3)] {
            cfg.min_via_drill_m = drill_m;
            cfg.min_via_annular_ring_m = ring_m;
            assert_eq!(cfg.routing_context().via_pad_diameter_mm,
                Some(cfg.design_rules().via_pad_diameter_mm()));
            assert!((cfg.routing_context().via_pad_diameter_mm.unwrap() - (drill_m + 2.0 * ring_m) * 1e3).abs() < 1e-12);
        }
    }

}
