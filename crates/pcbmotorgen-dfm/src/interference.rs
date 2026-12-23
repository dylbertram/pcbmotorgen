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

/// Largest distance between a drawn arc and the chords that stand in for it [mm].
const ARC_ERROR_MM: f64 = 0.000_5;
/// Spline sampling step [mm]; longer splines use proportionally longer steps.
const SPLINE_STEP_MM: f64 = 0.02;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Source {
    Segment(usize),
    Curved,
    Io,
}

/// One straight piece of drawn copper. Arcs and splines contribute several
/// pieces with the same `owner`, and are reported as one item.
/// `label` renders into violation messages (`3` for `segments[3]`).
pub(crate) struct CopperRun<'a> {
    pub(crate) owner: usize,
    source: Source,
    label: String,
    start: Point,
    end: Point,
    /// Ends of the drawn item, not of this piece.
    ends: (Point, Point),
    net: &'a str,
}

impl CopperRun<'_> {
    pub(crate) fn net(&self) -> &str {
        self.net
    }
    pub(crate) fn distance_to(&self, point: Point) -> f64 {
        point.distance_to_segment(self.start, self.end)
    }
    pub(crate) fn ends_at(&self, point: Point) -> bool {
        self.ends.0.distance_to(point) < 1e-6 || self.ends.1.distance_to(point) < 1e-6
    }
    /// Cheap bounding-box test before an exact distance.
    pub(crate) fn may_be_within(&self, point: Point, reach: f64) -> bool {
        point.x >= self.start.x.min(self.end.x) - reach
            && point.x <= self.start.x.max(self.end.x) + reach
            && point.y >= self.start.y.min(self.end.y) - reach
            && point.y <= self.start.y.max(self.end.y) + reach
    }
}

pub(crate) type RunsByLayer<'a> = BTreeMap<u32, Vec<CopperRun<'a>>>;

/// Every drawn trace by layer. Copper that cannot be flattened is reported,
/// because leaving it out would make an unchecked board look clear.
fn collect_runs<'a>(
    result: &'a RoutingResult,
    violations: &mut Vec<InterferenceViolation>,
) -> RunsByLayer<'a> {
    let mut runs: RunsByLayer = BTreeMap::new();
    let mut owner = 0;
    let mut add = |layer: u32, net: &'a str, source: Source, label: String, points: Vec<(Point, Point)>| {
        if let (Some(first), Some(last)) = (points.first(), points.last()) {
            let ends = (first.0, last.1);
            runs.entry(layer).or_default().extend(points.iter().map(|&(start, end)| CopperRun {
                owner, source, label: label.clone(), start, end, ends, net,
            }));
        }
        owner += 1;
    };
    let pieces = |s: Vec<RouteSegment>| s.iter().map(|s| (s.start, s.end)).collect::<Vec<_>>();
    for (i, s) in result.segments.iter().enumerate() {
        add(s.layer, &s.net, Source::Segment(i), i.to_string(), vec![(s.start, s.end)]);
    }
    for (i, c) in result.curves.iter().enumerate() {
        add(c.layer, &c.net, Source::Curved, format!("curves[{i}]"), pieces(c.tessellate(ARC_ERROR_MM)));
    }
    for (i, s) in result.splines.iter().enumerate() {
        let length: f64 = s.control_points.windows(2).map(|p| p[0].distance_to(p[1])).sum();
        match s.tessellate(SPLINE_STEP_MM.max(length / 50_000.0)) {
            Ok(parts) => add(s.layer, &s.net, Source::Curved, format!("splines[{i}]"), pieces(parts)),
            Err(reason) => violations.push(InterferenceViolation {
                layer: s.layer,
                net_a: s.net.clone(),
                net_b: s.net.clone(),
                kind: "not_checked",
                gap_mm: 0.0,
                message: format!("splines[{i}] (net {}) could not be checked: {reason}", s.net),
            }),
        }
    }
    for (i, t) in result.io_traces.iter().enumerate() {
        add(t.layer, &t.net, Source::Io, format!("io_traces[{i}]"), vec![(t.start, t.end)]);
    }
    runs
}

/// Closest approach of every different-net pair of drawn items on one layer
/// that comes nearer than `reach`. A sweep along x visits only neighbours, so
/// every pair is covered without comparing distant copper.
fn close_pairs<'r, 'a>(runs: &'r [CopperRun<'a>], reach: f64) -> Vec<(&'r CopperRun<'a>, &'r CopperRun<'a>, f64)> {
    let mut order: Vec<_> = runs.iter().map(|r| {
        (r.start.x.min(r.end.x), r.start.x.max(r.end.x), r.start.y.min(r.end.y), r.start.y.max(r.end.y), r)
    }).collect();
    order.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut found: BTreeMap<(usize, usize), (&CopperRun, &CopperRun, f64)> = BTreeMap::new();
    for (i, &(_, max_x, min_y, max_y, a)) in order.iter().enumerate() {
        for &(b_min_x, _, b_min_y, b_max_y, b) in &order[i + 1..] {
            if b_min_x > max_x + reach {
                break;
            }
            if a.net == b.net || b_min_y > max_y + reach || b_max_y < min_y - reach {
                continue;
            }
            let distance = seg_seg_distance(a, b);
            if distance < reach {
                // Fanout traces lead a mixed pair, otherwise drawing order does.
                let (first, second) = match (a.source == Source::Io, b.source == Source::Io) {
                    (true, false) => (a, b),
                    (false, true) => (b, a),
                    _ if a.owner < b.owner => (a, b),
                    _ => (b, a),
                };
                let entry = found.entry((first.owner, second.owner)).or_insert((first, second, distance));
                if distance < entry.2 {
                    *entry = (first, second, distance);
                }
            }
        }
    }
    found.into_values().collect()
}

/// Nearest different-net piece of each drawn item closer than `reach` to `point`.
fn near_point<'r, 'a>(runs: &'r [CopperRun<'a>], point: Point, net: &str, reach: f64) -> Vec<(&'r CopperRun<'a>, f64)> {
    let mut found: Vec<(&CopperRun, f64)> = Vec::new();
    for run in runs {
        if run.net == net || !run.may_be_within(point, reach) {
            continue;
        }
        let distance = run.distance_to(point);
        if distance >= reach {
            continue;
        }
        // Pieces of one item are adjacent in the list.
        match found.last_mut() {
            Some(last) if last.0.owner == run.owner => if distance < last.1 { *last = (run, distance) },
            _ => found.push((run, distance)),
        }
    }
    found
}

/// The declared star point joins phases on purpose: its bus may touch the bus
/// and the phase leads, but nothing else, and leads may not touch each other.
fn is_star_join(result: &RoutingResult, a: &CopperRun, b: &CopperRun) -> bool {
    let (Some(star), Source::Segment(a), Source::Segment(b)) = (&result.star_junction, a.source, b.source) else {
        return false;
    };
    let member = |i| star.bus.contains(&i) || star.leads.contains(&i);
    (star.bus.contains(&a) || star.bus.contains(&b)) && member(a) && member(b)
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
/// Arcs and splines are checked as closely fitted chords. Every pair is
/// covered; copper that cannot be checked is reported as `not_checked`, so an
/// empty result means the whole layout was compared.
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

    let runs_by_layer = collect_runs(result, &mut violations);

    for (&layer, runs) in &runs_by_layer {
        for (run_a, run_b, d) in close_pairs(runs, copper_pitch * 0.999) {
            if is_star_join(result, run_a, run_b) {
                continue;
            }
            let label = match (run_a.source, run_b.source) {
                (Source::Io, _) => "IO trace",
                (Source::Segment(_), Source::Segment(_)) => "segments",
                _ => "copper",
            };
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
            for (run, d) in near_point(runs, v.position, &v.net, via_min_distance * 0.999) {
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

    // --- IO pad clearance on the layers the pads declare ---
    check_io_pad_clearance(rules, result, &runs_by_layer, &mut violations);
    violations.extend(crate::series_vias::check_clearance(
        rules,
        result,
        &series_vias,
        &runs_by_layer,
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
    runs_by_layer: &RunsByLayer,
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
            for (run, d) in near_point(runs, pad.position, &pad.net, pad_min_distance * 0.999) {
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

    /// Parallel traces 1 mm apart, enough that all pairs exceed any small budget.
    fn large_clear_board(per_layer: usize, layers: u32) -> RoutingResult {
        let mut segments = Vec::new();
        for layer in 0..layers {
            for i in 0..per_layer {
                let net = if i % 2 == 0 { "A" } else { "B" };
                segments.push(seg(i as f64, 0.0, i as f64, 10.0, layer, net));
            }
        }
        result(segments, Vec::new())
    }

    #[test]
    fn short_on_the_last_layer_of_a_large_board_is_reported() {
        let mut r = large_clear_board(900, 4);
        assert!(check_interference(&rules(), &r).is_empty());
        r.segments.push(seg(850.0, 4.0, 850.0, 5.0, 3, "C"));
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!((v[0].layer, v[0].kind, v[0].gap_mm), (3, "clearance", 0.0));
    }

    fn half_circle(net: &str) -> pcbmotorgen_routing::RouteCurve {
        pcbmotorgen_routing::RouteCurve {
            start: Point::new(0.0, 0.0),
            mid: Point::new(5.0, 5.0),
            end: Point::new(10.0, 0.0),
            layer: 0,
            net: net.into(),
            is_active: false,
        }
    }

    #[test]
    fn trace_crossing_an_arc_is_reported_once() {
        let mut r = result(vec![seg(5.0, 4.0, 5.0, 6.0, 0, "B")], Vec::new());
        r.curves.push(half_circle("A"));
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "clearance");
        assert!(v[0].gap_mm < 1e-3);
        assert!(v[0].message.contains("curves[0]"));
    }

    #[test]
    fn trace_under_an_arc_but_clear_of_it_passes() {
        let mut r = result(vec![seg(2.0, 1.0, 8.0, 1.0, 0, "B")], Vec::new());
        r.curves.push(half_circle("A"));
        assert!(check_interference(&rules(), &r).is_empty());
    }

    #[test]
    fn via_pad_on_an_arc_is_reported_once() {
        let mut r = result(Vec::new(), vec![Via {
            position: Point::new(5.0, 5.1), from_layer: 0, to_layer: 1, net: "B".into(),
        }]);
        r.curves.push(half_circle("A"));
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "via_clearance");
    }

    fn line_spline(control_points: Vec<Point>) -> pcbmotorgen_routing::RouteSpline {
        pcbmotorgen_routing::RouteSpline {
            degree: 2,
            knots: vec![0.0, 0.0, 0.0, 1.0, 1.0, 1.0],
            control_points,
            weights: Vec::new(),
            layer: 0,
            net: "A".into(),
            is_active: false,
        }
    }

    #[test]
    fn trace_crossing_a_spline_is_reported_once() {
        let mut r = result(vec![seg(5.0, 4.0, 5.0, 6.0, 0, "B")], Vec::new());
        r.splines.push(line_spline(vec![Point::new(0.0, 0.0), Point::new(5.0, 10.0), Point::new(10.0, 0.0)]));
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert!(v[0].message.contains("splines[0]"));
    }

    #[test]
    fn a_spline_that_cannot_be_checked_is_never_reported_as_clear() {
        let mut r = result(Vec::new(), Vec::new());
        r.splines.push(line_spline(vec![Point::new(0.0, 0.0)]));
        let v = check_interference(&rules(), &r);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].kind, "not_checked");
    }

    fn star() -> RoutingResult {
        let mut r = result(
            vec![
                seg(0.0, 5.0, 0.0, 0.0, 0, "A"),
                seg(2.0, 5.0, 2.0, 0.0, 0, "B"),
                seg(4.0, 5.0, 4.0, 0.0, 0, "C"),
                seg(0.0, 0.0, 2.0, 0.0, 0, "A"),
                seg(2.0, 0.0, 4.0, 0.0, 0, "C"),
            ],
            Vec::new(),
        );
        r.star_junction = Some(pcbmotorgen_routing::model::StarJunction {
            driver_leads: Vec::new(), leads: vec![0, 1, 2], bus: vec![3, 4],
        });
        r
    }

    #[test]
    fn declared_star_junction_is_not_a_short() {
        let mut r = star();
        assert!(check_interference(&rules(), &r).is_empty());
        r.star_junction = None;
        assert_eq!(check_interference(&rules(), &r).len(), 3, "undeclared joins stay violations");
    }

    #[test]
    fn star_junction_still_checks_other_copper_and_lead_pairs() {
        let mut r = star();
        r.segments.push(seg(1.0, -1.0, 1.0, 1.0, 0, "B"));
        assert_eq!(check_interference(&rules(), &r).len(), 1, "foreign copper on the bus");
        let mut r = star();
        r.segments[1].start = Point::new(0.0, 5.0);
        assert_eq!(check_interference(&rules(), &r).len(), 1, "two phase leads touching away from the bus");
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
