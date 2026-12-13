//! Design-rule (DRC) interference checks on generated routing geometry.
//!
//! The routing pattern emits only raw geometry (line endpoints + layer + net,
//! via positions + from/to layers). Trace width and via pad size are owned by
//! the DFM crate via [`DesignRules`](crate::rules::DesignRules). This module
//! reports copper-to-copper and via-pad-to-trace clearance violations without
//! changing geometry.
//!
//! IO routing participates like any other copper: the
//! `io_traces[]` fanout traces join the same-layer clearance checks (against
//! pattern segments and each other, and as via-pad clearance targets), and
//! `io_pads[]` are checked against different-net copper on the layers they
//! declare (`io_pads[i].layers`; a pad relying on the exporter's implicit
//! default layer set cannot be layer-resolved here and is skipped — the host
//! IO generator always declares its layers explicitly).
//!
//! Series barrels with adjacent inner-layer taps additionally check copper
//! across their whole span, including same-phase bypasses, and other via pads.
//! These checks report the drawn geometry; they never widen or reroute it.

use std::collections::BTreeMap;

use crate::rules::DesignRules;
use pcbmotorgen_routing::io::IoPad;
use pcbmotorgen_routing::model::{Point, RouteSegment, RoutingResult};

/// One DRC violation.
#[derive(Debug, Clone)]
pub struct InterferenceViolation {
    pub layer: u32,
    pub net_a: String,
    pub net_b: String,
    pub kind: &'static str,
    /// Measured separation for this check. Trace-pair checks report centerline distance.
    pub gap_mm: f64,
    pub message: String,
}

/// A same-layer copper run to clearance-check: a routing segment or an IO
/// fanout trace. `label` renders into violation messages (`3` for
/// `segments[3]`, `io_traces[2]` for IO traces).
struct CopperRun<'a> {
    label: String,
    is_io: bool,
    start: Point,
    end: Point,
    net: &'a str,
}

impl<'a> CopperRun<'a> {
    fn from_segment(segment: &'a RouteSegment, index: usize) -> Self {
        Self {
            label: index.to_string(),
            is_io: false,
            start: segment.start,
            end: segment.end,
            net: &segment.net,
        }
    }

    fn from_io_trace(trace: &'a pcbmotorgen_routing::io::IoTrace, index: usize) -> Self {
        Self {
            label: format!("io_traces[{index}]"),
            is_io: true,
            start: trace.start,
            end: trace.end,
            net: &trace.net,
        }
    }
}

/// Run design-rule (interference) checks on a validated [`RoutingResult`]
/// using the supplied DFM rules.
///
/// Checks:
/// - Same-layer, different-net traces separated by less than `min_space`
///   edge-to-edge, using the nominal trace width and a small tolerance.
/// - Same-layer, different-net IO fanout traces vs segments / other IO traces
///   at the same clearance.
/// - Via pad (drill + 2×annular) to different-net traces (segments and IO
///   traces) on the via's from/to layers closer than
///   `via_pad_radius + trace_width/2 + min_space`.
/// - Inner-tapped series barrels against unintended copper throughout their
///   span and all other pads on overlapping spans, including same-phase copper.
/// - IO pads (on each explicitly declared copper layer) closer than
///   `pad_radius + trace_width/2 + min_space` to different-net copper, or
///   closer than `pad_radius_a + pad_radius_b + min_space` to a different-net
///   IO pad sharing a declared layer. The effective pad radius is the half
///   diagonal of the pad bounding box, conservative for circular and
///   rectangular pads. Pads without declared layers are skipped.
///
/// The segment-pair and IO-trace-pair loops each stop evaluating after
/// 200,001 pairs. Pad and via checks have no corresponding cap. Hitting a
/// cap does not add a violation indicating that the result is incomplete.
pub fn check_interference(
    rules: &DesignRules,
    result: &RoutingResult,
) -> Vec<InterferenceViolation> {
    let mut violations = Vec::new();

    let trace_width = rules.trace_width_mm;
    let min_space = rules.min_space_mm;
    let via_pad_radius = rules.via_pad_radius_mm();

    // Centerline pitch at the required edge-to-edge clearance.
    let copper_pitch = trace_width + min_space;

    // Keep segments before fanout traces on each layer.
    let mut runs_by_layer: BTreeMap<u32, Vec<CopperRun>> = BTreeMap::new();
    for (i, s) in result.segments.iter().enumerate() {
        runs_by_layer
            .entry(s.layer)
            .or_default()
            .push(CopperRun::from_segment(s, i));
    }
    for (i, t) in result.io_traces.iter().enumerate() {
        runs_by_layer
            .entry(t.layer)
            .or_default()
            .push(CopperRun::from_io_trace(t, i));
    }

    // Each pass has its own budget. IO traces check all segments plus later IO traces.
    for (io, label) in [(false, "segments"), (true, "IO trace")] {
        let pairs = runs_by_layer.iter().flat_map(|(&layer, runs)| {
            let (segments, traces) = runs.split_at(runs.partition_point(|r| !r.is_io));
            let (primary, extra) = if io {
                (traces, segments)
            } else {
                (segments, &segments[..0])
            };
            primary.iter().enumerate().flat_map(move |(i, a)| {
                extra
                    .iter()
                    .chain(&primary[i + 1..])
                    .map(move |b| (layer, a, b))
            })
        });
        for (layer, run_a, run_b) in pairs.take(200_001) {
            if run_a.net == run_b.net {
                continue;
            }
            let d = seg_seg_distance(run_a, run_b);
            if d < copper_pitch * 0.999 {
                violations.push(InterferenceViolation {
                        layer,
                        net_a: run_a.net.to_string(),
                        net_b: run_b.net.to_string(),
                        kind: "clearance",
                        gap_mm: d,
                        message: format!(
                            "{label} {} (net {}) and {} (net {}) on layer {} are {:.3} mm apart — below copper clearance {:.3} mm",
                            run_a.label, run_a.net, run_b.label, run_b.net, layer, d, min_space
                        ),
                    });
            }
        }
    }

    // Series barrels need all-layer and same-phase no-bypass diagnostics.
    // Ordinary vias retain the existing endpoint-layer checks below.
    let series_vias = crate::series_vias::inner_taps(result);
    // --- Via-pad to different-net trace clearance on from/to layers ---
    let via_min_distance = via_pad_radius + trace_width / 2.0 + min_space;
    for (vi, v) in result.vias.iter().enumerate() {
        if series_vias.contains_key(&vi) {
            continue;
        }
        for (layer, runs) in &runs_by_layer {
            if *layer != v.from_layer && *layer != v.to_layer {
                continue;
            }
            for run in runs {
                if run.net == v.net {
                    continue;
                }
                let d = v.position.distance_to_segment(run.start, run.end);
                if d < via_min_distance * 0.999 {
                    violations.push(InterferenceViolation {
                        layer: *layer,
                        net_a: v.net.clone(),
                        net_b: run.net.to_string(),
                        kind: "via_clearance",
                        gap_mm: d,
                        message: format!(
                            "via {} (net {}) pad is only {:.3} mm from {} (net {}) on layer {} — below required pad clearance {:.3} mm",
                            vi, v.net, d, run.label, run.net, layer, via_min_distance
                        ),
                    });
                }
            }
        }
    }

    // --- IO pad clearance on the layers the pads declare ---
    check_io_pad_clearance(rules, result, &runs_by_layer, &mut violations);
    violations.extend(crate::series_vias::check_clearance(
        rules,
        result,
        &series_vias,
    ));

    violations
}

/// Conservative IO pad radius [mm]: half the diagonal of its bounding box.
fn io_pad_radius_mm(pad: &IoPad) -> f64 {
    ((pad.size.x / 2.0).powi(2) + (pad.size.y / 2.0).powi(2)).sqrt()
}

fn check_io_pad_clearance(
    rules: &DesignRules,
    result: &RoutingResult,
    runs_by_layer: &BTreeMap<u32, Vec<CopperRun>>,
    violations: &mut Vec<InterferenceViolation>,
) {
    let trace_width = rules.trace_width_mm;
    let min_space = rules.min_space_mm;

    // Pad ↔ copper: pad centre to a different-net trace on a declared layer.
    for (pi, pad) in result.io_pads.iter().enumerate() {
        let pad_radius = io_pad_radius_mm(pad);
        let pad_min_distance = pad_radius + trace_width / 2.0 + min_space;
        for &layer in &pad.layers {
            let Some(runs) = runs_by_layer.get(&layer) else {
                continue;
            };
            for run in runs {
                if run.net == pad.net {
                    continue;
                }
                let d = pad.position.distance_to_segment(run.start, run.end);
                if d < pad_min_distance * 0.999 {
                    violations.push(InterferenceViolation {
                        layer,
                        net_a: pad.net.clone(),
                        net_b: run.net.to_string(),
                        kind: "io_pad_clearance",
                        gap_mm: d,
                        message: format!(
                            "io_pads[{}] (net {}) copper is only {:.3} mm from {} (net {}) on layer {} — below required pad clearance {:.3} mm",
                            pi, pad.net, d, run.label, run.net, layer, pad_min_distance
                        ),
                    });
                }
            }
        }
    }

    // Pad ↔ pad: different-net pads sharing a declared layer.
    for (a, pa) in result.io_pads.iter().enumerate() {
        let ra = io_pad_radius_mm(pa);
        for (b, pb) in result.io_pads.iter().enumerate().skip(a + 1) {
            if pa.net == pb.net {
                continue;
            }
            let Some(&layer) = pa.layers.iter().find(|l| pb.layers.contains(l)) else {
                continue;
            };
            let rb = io_pad_radius_mm(pb);
            let d = pa.position.distance_to(pb.position);
            if d < (ra + rb + min_space) * 0.999 {
                violations.push(InterferenceViolation {
                    layer,
                    net_a: pa.net.clone(),
                    net_b: pb.net.clone(),
                    kind: "io_pad_clearance",
                    gap_mm: d,
                    message: format!(
                        "io_pads[{a}] (net {}) and io_pads[{b}] (net {}) are {:.3} mm apart on a shared copper layer — below required pad-to-pad clearance {:.3} mm",
                        pa.net, pb.net, d, ra + rb + min_space
                    ),
                });
            }
        }
    }
}

/// Minimum distance between two line segments (2D).
fn seg_seg_distance(a: &CopperRun, b: &CopperRun) -> f64 {
    if segments_intersect(a, b) {
        return 0.0;
    }
    a.start
        .distance_to_segment(b.start, b.end)
        .min(a.end.distance_to_segment(b.start, b.end))
        .min(b.start.distance_to_segment(a.start, a.end))
        .min(b.end.distance_to_segment(a.start, a.end))
}

fn segments_intersect(a: &CopperRun, b: &CopperRun) -> bool {
    fn ccw(ax: f64, ay: f64, bx: f64, by: f64, cx: f64, cy: f64) -> f64 {
        (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    }
    let (ax1, ay1, ax2, ay2) = (a.start.x, a.start.y, a.end.x, a.end.y);
    let (bx1, by1, bx2, by2) = (b.start.x, b.start.y, b.end.x, b.end.y);
    let d1 = ccw(bx1, by1, bx2, by2, ax1, ay1);
    let d2 = ccw(bx1, by1, bx2, by2, ax2, ay2);
    let d3 = ccw(ax1, ay1, ax2, ay2, bx1, by1);
    let d4 = ccw(ax1, ay1, ax2, ay2, bx2, by2);
    (d1 * d2) < 0.0 && (d3 * d4) < 0.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use pcbmotorgen_routing::model::Via;

    fn rules() -> DesignRules {
        DesignRules {
            min_trace_mm: 0.1,
            trace_width_mm: 0.1,
            min_space_mm: 0.1,
            min_via_drill_mm: 0.2,
            min_via_annular_ring_mm: 0.1,
        }
    }

    fn seg(x1: f64, y1: f64, x2: f64, y2: f64, layer: u32, net: &str) -> RouteSegment {
        RouteSegment {
            start: Point::new(x1, y1),
            end: Point::new(x2, y2),
            layer,
            net: net.to_string(),
            is_active: true,
        }
    }

    fn result(segments: Vec<RouteSegment>, vias: Vec<Via>) -> RoutingResult {
        RoutingResult {
            format_version: pcbmotorgen_routing::model::FORMAT_VERSION,
            segments,
            vias,
            io_pads: Vec::new(),
            io_traces: Vec::new(),
            ..RoutingResult::default()
        }
    }

    #[test]
    fn clear_different_net_segments_pass() {
        // 1 mm apart vertically; copper pitch = 0.2 mm → no violation.
        let r = result(
            vec![
                seg(0.0, 0.0, 10.0, 0.0, 0, "A"),
                seg(0.0, 1.0, 10.0, 1.0, 0, "B"),
            ],
            Vec::new(),
        );
        assert!(check_interference(&rules(), &r).is_empty());
    }

    #[test]
    fn too_close_different_net_segments_violate() {
        // 0.05 mm apart; below copper pitch (0.2) → clearance violation.
        let r = result(
            vec![
                seg(0.0, 0.0, 10.0, 0.0, 0, "A"),
                seg(0.0, 0.05, 10.0, 0.05, 0, "B"),
            ],
            Vec::new(),
        );
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "clearance");
        assert_eq!(v[0].net_a, "A");
        assert_eq!(v[0].net_b, "B");
        assert_eq!(v[0].layer, 0);
    }

    #[test]
    fn same_net_segments_never_violate() {
        let r = result(
            vec![
                seg(0.0, 0.0, 10.0, 0.0, 0, "A"),
                seg(0.0, 0.05, 10.0, 0.05, 0, "A"),
            ],
            Vec::new(),
        );
        assert!(check_interference(&rules(), &r).is_empty());
    }

    #[test]
    fn different_layers_are_independent() {
        let r = result(
            vec![
                seg(0.0, 0.0, 10.0, 0.0, 0, "A"),
                seg(0.0, 0.05, 10.0, 0.05, 1, "B"),
            ],
            Vec::new(),
        );
        assert!(check_interference(&rules(), &r).is_empty());
    }

    #[test]
    fn crossing_segments_report_zero_gap() {
        let r = result(
            vec![
                seg(0.0, 0.0, 10.0, 10.0, 0, "A"),
                seg(0.0, 10.0, 10.0, 0.0, 0, "B"),
            ],
            Vec::new(),
        );
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "clearance");
        assert_eq!(v[0].gap_mm, 0.0);
    }

    #[test]
    fn via_pad_near_different_net_trace_violates() {
        // Via pad radius 0.2, trace half width 0.05, space 0.1 → required
        // pad-to-trace-centre distance 0.35 mm. The via sits 0.1 mm from the
        // B trace centre → violation.
        let r = result(
            vec![seg(0.0, 1.0, 10.0, 1.0, 0, "B")],
            vec![Via {
                position: Point::new(5.0, 0.9),
                from_layer: 0,
                to_layer: 1,
                net: "A".to_string(),
            }],
        );
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "via_clearance");
        assert_eq!(v[0].net_a, "A");
        assert_eq!(v[0].net_b, "B");
    }

    #[test]
    fn via_pad_on_same_net_never_violates() {
        let r = result(
            vec![seg(0.0, 1.0, 10.0, 1.0, 0, "A")],
            vec![Via {
                position: Point::new(5.0, 1.0),
                from_layer: 0,
                to_layer: 1,
                net: "A".to_string(),
            }],
        );
        assert!(check_interference(&rules(), &r).is_empty());
    }

    #[test]
    fn via_checked_only_on_from_to_layers() {
        // Segment on layer 2 only; via spans layers 0↔1 → not compared.
        let r = result(
            vec![seg(0.0, 1.0, 10.0, 1.0, 2, "B")],
            vec![Via {
                position: Point::new(5.0, 0.9),
                from_layer: 0,
                to_layer: 1,
                net: "A".to_string(),
            }],
        );
        assert!(check_interference(&rules(), &r).is_empty());
    }

    // --- IO coverage (kata xa0f) -------------------------------------------

    use pcbmotorgen_routing::{IoPad, IoPadKind, IoTrace, IoTraceRole, PadSize};

    fn io_trace(x1: f64, y1: f64, x2: f64, y2: f64, layer: u32, net: &str) -> IoTrace {
        IoTrace {
            start: Point::new(x1, y1),
            end: Point::new(x2, y2),
            layer,
            net: net.to_string(),
            role: IoTraceRole::Fanout,
        }
    }

    fn io_pad(x: f64, y: f64, d: f64, layer: u32, net: &str) -> IoPad {
        IoPad {
            position: Point::new(x, y),
            size: PadSize { x: d, y: d },
            drill_mm: Some(0.2),
            layers: vec![layer],
            kind: IoPadKind::Tht,
            net: net.to_string(),
            number: None,
        }
    }

    fn result_with_io(
        segments: Vec<RouteSegment>,
        vias: Vec<Via>,
        io_pads: Vec<IoPad>,
        io_traces: Vec<IoTrace>,
    ) -> RoutingResult {
        RoutingResult {
            format_version: pcbmotorgen_routing::model::FORMAT_VERSION,
            segments,
            vias,
            io_pads,
            io_traces,
            ..RoutingResult::default()
        }
    }

    #[test]
    fn io_trace_too_close_to_different_net_segment_violates() {
        // IO fanout 0.05 mm from a segment — below the 0.2 mm copper pitch.
        let r = result_with_io(
            vec![seg(0.0, 0.0, 10.0, 0.0, 0, "A")],
            Vec::new(),
            Vec::new(),
            vec![io_trace(0.0, 0.05, 10.0, 0.05, 0, "B")],
        );
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "clearance");
        // The IO trace leads the pair it participates in.
        assert_eq!(v[0].net_a, "B");
        assert_eq!(v[0].net_b, "A");
        assert!(v[0].message.contains("io_traces[0]"), "{}", v[0].message);
    }

    #[test]
    fn io_traces_too_close_to_each_other_violate_once() {
        let r = result_with_io(
            Vec::new(),
            Vec::new(),
            Vec::new(),
            vec![
                io_trace(0.0, 0.0, 10.0, 0.0, 0, "A"),
                io_trace(0.0, 0.05, 10.0, 0.05, 0, "B"),
            ],
        );
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1, "each IO pair reports exactly once");
        assert_eq!(v[0].kind, "clearance");
    }

    #[test]
    fn io_trace_same_net_or_far_apart_is_clear() {
        let r = result_with_io(
            Vec::new(),
            Vec::new(),
            Vec::new(),
            vec![
                io_trace(0.0, 0.0, 10.0, 0.0, 0, "A"),
                io_trace(0.0, 0.05, 10.0, 0.05, 0, "A"),
                io_trace(0.0, 1.0, 10.0, 1.0, 0, "B"),
                io_trace(0.0, 0.05, 10.0, 0.05, 1, "C"),
            ],
        );
        assert!(check_interference(&rules(), &r).is_empty());
    }

    #[test]
    fn via_pad_near_different_net_io_trace_violates() {
        // Required via-pad distance 0.35 mm; the via sits 0.1 mm from the IO
        // trace centre.
        let r = result_with_io(
            Vec::new(),
            vec![Via {
                position: Point::new(5.0, 0.9),
                from_layer: 0,
                to_layer: 1,
                net: "A".to_string(),
            }],
            Vec::new(),
            vec![io_trace(0.0, 1.0, 10.0, 1.0, 0, "B")],
        );
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "via_clearance");
        assert_eq!(v[0].net_b, "B");
    }

    #[test]
    fn io_pad_near_different_net_trace_violates() {
        // Pad radius 0.3, trace half width 0.05, space 0.1 → required 0.45 mm.
        // The pad centre sits 0.2 mm from the B trace → violation.
        let r = result_with_io(
            vec![seg(0.0, 1.0, 10.0, 1.0, 0, "B")],
            Vec::new(),
            vec![io_pad(5.0, 1.2, 0.6, 0, "A")],
            Vec::new(),
        );
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "io_pad_clearance");
        assert_eq!(v[0].net_a, "A");
        assert_eq!(v[0].net_b, "B");
        assert_eq!(v[0].layer, 0);
    }

    #[test]
    fn io_pad_checks_only_declared_layers() {
        // Pad declares layer 1 only; the offending segment is on layer 0 →
        // no violation (the pad's copper is not on layer 0).
        let r = result_with_io(
            vec![seg(0.0, 1.0, 10.0, 1.0, 0, "B")],
            Vec::new(),
            vec![io_pad(5.0, 1.2, 0.6, 1, "A")],
            Vec::new(),
        );
        assert!(check_interference(&rules(), &r).is_empty());
    }

    #[test]
    fn io_pad_without_declared_layers_is_skipped() {
        // A pad relying on the exporter's implicit default layer set cannot
        // be layer-resolved by the DFM crate — it is skipped, not guessed.
        let mut pad = io_pad(5.0, 1.2, 0.6, 0, "A");
        pad.layers = Vec::new();
        let r = result_with_io(
            vec![seg(0.0, 1.0, 10.0, 1.0, 0, "B")],
            Vec::new(),
            vec![pad],
            Vec::new(),
        );
        assert!(check_interference(&rules(), &r).is_empty());
    }

    #[test]
    fn io_pads_on_different_nets_too_close_violate() {
        // Effective pad radius = half diagonal = 0.3·√2 ≈ 0.424 mm → required
        // pad-to-pad clearance 0.948 mm; the pads sit 0.8 mm apart → violation.
        let r = result_with_io(
            Vec::new(),
            Vec::new(),
            vec![io_pad(5.0, 1.0, 0.6, 0, "A"), io_pad(5.8, 1.0, 0.6, 0, "B")],
            Vec::new(),
        );
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "io_pad_clearance");
        assert_eq!(v[0].net_a, "A");
        assert_eq!(v[0].net_b, "B");
    }

    #[test]
    fn io_pads_same_net_or_far_apart_or_other_layers_are_clear() {
        let r = result_with_io(
            Vec::new(),
            Vec::new(),
            vec![
                io_pad(5.0, 1.0, 0.6, 0, "A"),
                io_pad(6.0, 1.0, 0.6, 0, "A"),  // same net
                io_pad(20.0, 1.0, 0.6, 0, "B"), // far away
                io_pad(6.0, 1.0, 0.6, 1, "C"),  // other layer
            ],
            Vec::new(),
        );
        assert!(check_interference(&rules(), &r).is_empty());
    }

    #[test]
    fn io_pad_colliding_with_io_trace_violates() {
        // Pad radius 0.3 → required pad-to-trace-centre distance 0.45 mm; the
        // IO trace passes 0.1 mm from the pad centre.
        let r = result_with_io(
            Vec::new(),
            Vec::new(),
            vec![io_pad(5.0, 1.1, 0.6, 0, "A")],
            vec![io_trace(0.0, 1.0, 10.0, 1.0, 0, "B")],
        );
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "io_pad_clearance");
    }
}
