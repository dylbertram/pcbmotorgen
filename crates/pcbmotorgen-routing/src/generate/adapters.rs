use std::collections::BTreeMap;

use crate::coil::{CoilArc, CoilSegment, PhaseCoil};
use crate::model::RoutingResult;

#[derive(Default)]
struct CoilGroups<'a> {
    phases: BTreeMap<&'a str, u32>,
    coils: BTreeMap<(u32, u32), PhaseCoil>,
}

impl<'a> CoilGroups<'a> {
    fn coil(&mut self, layer_idx: u32, net: &'a str, pattern_id: &str) -> &mut PhaseCoil {
        // Number phases in encounter order, then emit coils in layer/phase order.
        let next = self.phases.len() as u32;
        let phase_idx = *self.phases.entry(net).or_insert(next);
        self.coils
            .entry((layer_idx, phase_idx))
            .or_insert_with(|| PhaseCoil {
                layer_idx,
                phase_idx,
                phase_name: net.to_owned(),
                pattern_id: pattern_id.to_owned(),
                ..PhaseCoil::default()
            })
    }
}

/// Adapt a validated [`RoutingResult`] into the [`PhaseCoil`] presentation used
/// by the preview and the force model.
///
/// Elements are grouped by `(layer_idx, phase_name)`. Because a `PhaseCoil`
/// carries a single `layer_idx`, each (layer, net) pair becomes its own coil.
/// Vias retain exact spans as well as legacy preview positions. A single
/// per-coil layer pair cannot represent mixed pair/full-stack barrels.
pub fn routing_result_to_phase_coils(result: &RoutingResult, pattern_id: &str) -> Vec<PhaseCoil> {
    // The legacy force model consumes straight conductors. Keep the routing
    // model untouched and tessellate spline copies only at this boundary.
    let sampled: Vec<_> = result
        .splines
        .iter()
        .flat_map(|s| {
            let length = s.control_polygon_length_mm();
            s.tessellate((length / 10_000.0).max(0.25))
                .expect("routing splines must be validated before adapting to coils")
        })
        .collect();
    let mut groups = CoilGroups::default();
    for s in result.segments.iter().chain(&sampled) {
        groups
            .coil(s.layer, &s.net, pattern_id)
            .segments
            .push(CoilSegment {
                start: (s.start.x, s.start.y),
                end: (s.end.x, s.end.y),
                is_active: s.is_active,
            });
    }

    for c in &result.curves {
        groups
            .coil(c.layer, &c.net, pattern_id)
            .corner_arcs
            .push(CoilArc {
                start: (c.start.x, c.start.y),
                mid: (c.mid.x, c.mid.y),
                end: (c.end.x, c.end.y),
                is_active: c.is_active,
            });
    }

    for v in &result.vias {
        let coil = groups.coil(v.from_layer, &v.net, pattern_id);
        coil.routed_vias.push(v.clone());
        coil.center_via_positions.push((v.position.x, v.position.y));
    }

    groups.coils.into_values().collect()
}
