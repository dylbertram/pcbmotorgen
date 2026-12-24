//! Parametric two-layer linear inductive position sensor geometry.
//!
//! Based on `pcbInductionPosition/pcbSensor`. Waves remain cubic B-splines and
//! return bends remain circular arcs. Coordinates are millimetres.
//!
//! Receivers: CL1 (cosine) and CL2 (sine) each run out along `y = f(x)` and back
//! along its mirror image, once per turn. The turns are parallel curves spread
//! evenly either side of the wave. That makes the loops of opposite sign equal,
//! so the uniform part of the transmitter field cancels.
//!
//! Transmitter: OSC1 winds two turns on F.Cu, inward to the centre tap (VIN).
//! From there two turns on B.Cu wind outward to OSC2 in the same direction, so
//! all four add up. The receiver leads leave on B.Cu, so the B.Cu turns hop to
//! F.Cu where they pass the leads.

use crate::{Point, RouteCurve, RouteSegment, RouteSpline, Via};
use serde::{Deserialize, Serialize};

mod clearance;
use clearance::Piece;

const F_CU: u32 = 0;
const B_CU: u32 = 1;
const EPSILON: f64 = 1e-6;
const MAX_SAMPLES: usize = 100_000;
const TARGET_LENGTH_MM: f64 = 20.0;

fn sample_count(value: f64) -> Result<usize, String> {
    if !value.is_finite() || value > MAX_SAMPLES as f64 {
        return Err("Sensor geometry exceeds the sampling limit; increase the curve step or reduce its dimensions".into());
    }
    Ok(value.ceil().max(1.0) as usize)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", default, remote = "Self")]
pub struct SensorConfig {
    /// How far the target moves.
    pub travel_mm: f64,
    /// Length of the target along the travel.
    pub target_length_mm: f64,
    pub x_start_mm: f64,
    pub amplitude_mm: f64,
    pub turns: u32,
    pub trace_width_mm: f64,
    pub trace_gap_mm: f64,
    pub min_trace_mm: f64,
    pub min_clearance_mm: f64,
    pub via_drill_mm: f64,
    pub via_plating_um: f64,
    pub via_size_mm: f64,
    pub arc_step_mm: f64,
    pub chip_lead_in_mm: f64,
    pub bulge_apex_offset_mm: f64,
    pub tx_enabled: bool,
    pub rx_tx_gap_mm: f64,
    pub tx_strand_pitch_mm: f64,
    pub tx_corner_offset_mm: f64,
    pub tx_trace_width_mm: f64,
    pub tx_via_drill_mm: f64,
    pub tx_via_size_mm: f64,
}

impl Serialize for SensorConfig {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        Self::serialize(self, serializer)
    }
}

impl<'de> Deserialize<'de> for SensorConfig {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        struct Saved {
            /// Older files set the wavelength. Newer ones never write it.
            lambda_mm: Option<f64>,
            #[serde(flatten, with = "SensorConfig")]
            config: SensorConfig,
        }
        let Saved {
            lambda_mm,
            mut config,
        } = Saved::deserialize(deserializer)?;
        if let Some(lambda) = lambda_mm {
            // Keep the coil as it was, whatever the target.
            config.target_length_mm = TARGET_LENGTH_MM.min(lambda / 2.0);
            config.travel_mm = lambda - config.target_length_mm;
        }
        Ok(config)
    }
}

impl Default for SensorConfig {
    fn default() -> Self {
        Self {
            travel_mm: 100.0,
            target_length_mm: TARGET_LENGTH_MM,
            x_start_mm: 0.0,
            amplitude_mm: 5.66,
            turns: 2,
            trace_width_mm: 0.15,
            trace_gap_mm: 0.4,
            min_trace_mm: 0.127,
            min_clearance_mm: 0.2,
            via_drill_mm: 0.2,
            via_plating_um: 25.0,
            via_size_mm: 0.6,
            arc_step_mm: 0.25,
            chip_lead_in_mm: 22.0,
            bulge_apex_offset_mm: 2.0,
            tx_enabled: true,
            // The transmitter field is uneven near its ends. Reaching this far past
            // the receivers keeps the pickup without a target low.
            rx_tx_gap_mm: 16.0,
            tx_strand_pitch_mm: 0.45,
            tx_corner_offset_mm: 16.0,
            tx_trace_width_mm: 0.15,
            tx_via_drill_mm: 0.2,
            tx_via_size_mm: 0.6,
        }
    }
}

impl SensorConfig {
    /// Length of one sensing period. The whole target stays over it for the
    /// full travel.
    pub fn lambda_mm(&self) -> f64 {
        self.travel_mm + self.target_length_mm
    }

    fn dy(&self) -> f64 {
        self.trace_width_mm + self.trace_gap_mm
    }

    fn lead_y(&self) -> f64 {
        self.dy() / 2.0
    }

    /// Distance of a turn from the wave, along its normal. Turn 0 is outermost
    /// on both the outgoing curve and its mirror image.
    fn turn_offset(&self, turn: u32) -> f64 {
        (f64::from(turn) - f64::from(self.turns - 1) / 2.0) * self.dy()
    }

    fn max_offset(&self) -> f64 {
        f64::from(self.turns - 1) / 2.0 * self.dy()
    }

    /// Centre of a via that touches the side of its trace.
    fn side_via_offset(&self) -> f64 {
        (self.via_size_mm + self.trace_width_mm) / 2.0
    }

    /// Spacing of vias that would otherwise sit side by side.
    fn via_step(&self) -> f64 {
        self.via_size_mm + self.min_clearance_mm
    }

    /// Height of the CL1 lead. CL2 and the return are at plus and minus `lead_y`.
    /// Its via has to clear the CL2 lead.
    fn top_lead_y(&self) -> f64 {
        self.lead_y()
            + self
                .dy()
                .max(self.side_via_offset() + self.min_clearance_mm)
    }

    /// Highest receiver copper: the crests, or the vias beside them.
    fn rx_top(&self) -> f64 {
        let crest = self.amplitude_mm + self.trace_width_mm / 2.0;
        let (sin, cos) = (std::f64::consts::PI / 16.0).sin_cos();
        // The turns are offset along the normal, so more than this in y.
        let slope = std::f64::consts::TAU / self.lambda_mm() * self.amplitude_mm * sin;
        let via = self.amplitude_mm * cos
            + (self.max_offset() + self.side_via_offset()) * slope.hypot(1.0)
            + self.via_size_mm / 2.0;
        (self.max_offset() + crest).max(via)
    }

    /// From a transmitter via to a transmitter trace passing it.
    fn tx_via_offset(&self) -> f64 {
        (self.tx_via_size_mm + self.tx_trace_width_mm) / 2.0 + self.min_clearance_mm
    }
}

/// Coordinates of the transmitter. See the module comment for the winding.
struct TxLayout {
    lead_x: f64,
    /// Left verticals: the outer turn, the next turn in, the hop of the outer
    /// B.Cu turn past the leads, and the centre tap.
    outer_x: f64,
    second_x: f64,
    hop_x: f64,
    tap_x: f64,
    /// Where the CL1 lead changes layer, right of all transmitter copper.
    rx_via_x: f64,
    right_x: f64,
    inner_right_x: f64,
    outer_y: f64,
    inner_y: f64,
    /// Vias above the receiver leads.
    above_y: f64,
    /// Rows below the receiver leads, from the top.
    tap_y: f64,
    below_y: f64,
    osc1_y: f64,
    osc2_y: f64,
}

impl TxLayout {
    fn new(c: &SensorConfig) -> Self {
        let (via, gap) = (c.tx_via_size_mm, c.min_clearance_mm);
        let lead_to_via = (c.trace_width_mm + via) / 2.0 + gap;
        let outer_x = c.x_start_mm - c.rx_tx_gap_mm;
        let second_x = outer_x + c.tx_strand_pitch_mm;
        let hop_x = second_x + c.tx_strand_pitch_mm.max(c.tx_via_offset());
        let tap_x = hop_x + via + gap;
        let right_x = c.x_start_mm + c.lambda_mm() + c.tx_corner_offset_mm;
        let inner_y = c.rx_top() + gap + c.tx_trace_width_mm / 2.0;
        let tap_y = -(c.lead_y() + lead_to_via);
        let osc1_y = tap_y - (via + gap);
        Self {
            lead_x: c.x_start_mm - c.chip_lead_in_mm,
            outer_x,
            second_x,
            hop_x,
            tap_x,
            rx_via_x: tap_x + (via + c.via_size_mm) / 2.0 + gap,
            right_x,
            inner_right_x: right_x - c.tx_strand_pitch_mm,
            outer_y: inner_y + c.tx_strand_pitch_mm,
            inner_y,
            above_y: c.top_lead_y() + lead_to_via,
            tap_y,
            below_y: tap_y - c.tx_via_offset(),
            osc1_y,
            osc2_y: osc1_y - (via + gap),
        }
    }

    /// Smallest `rx_tx_gap_mm` that fits the left verticals.
    fn min_rx_tx_gap(&self, c: &SensorConfig) -> f64 {
        self.rx_via_x - self.outer_x + c.side_via_offset() + c.min_clearance_mm
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct SensorNetGeometry {
    pub name: String,
    pub segments: Vec<RouteSegment>,
    #[serde(default)]
    pub curves: Vec<RouteCurve>,
    #[serde(default)]
    pub splines: Vec<RouteSpline>,
    pub vias: Vec<Via>,
    pub via_drill_mm: f64,
    pub via_plating_um: f64,
    pub trace_width_mm: f64,
    pub via_size_mm: f64,
    /// Only used by adapters which cannot represent splines, such as KiCad.
    pub arc_step_mm: f64,
}

/// A lead to the sensor chip. CL1 and CL2 share the GND return.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct SensorTerminal {
    pub name: String,
    pub net: String,
    pub position: Point,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct SensorGeometry {
    pub nets: Vec<SensorNetGeometry>,
    /// Ends of the leads, not physical KiCad pads.
    pub terminal_markers: Vec<SensorTerminal>,
    /// Length of one sensing period.
    #[serde(default)]
    pub period_mm: f64,
    pub board_bounds_mm: [f64; 4],
}

#[derive(Clone, Copy, Debug)]
enum WaveKind {
    Sine,
    Cosine,
}

#[derive(Clone, Copy)]
enum Element {
    Connector {
        start: Point,
        end: Point,
        layer: u32,
    },
    Wave {
        kind: WaveKind,
        side: f64,
        x_start: f64,
        x_end: f64,
        layer: u32,
        strand: u32,
    },
    Bulge {
        start: Point,
        end: Point,
        apex_x: f64,
        layer: u32,
    },
}

fn point(x: f64, y: f64) -> Point {
    Point::new(x, y)
}

fn connector(start: (f64, f64), end: (f64, f64), layer: u32) -> Element {
    Element::Connector {
        start: point(start.0, start.1),
        end: point(end.0, end.1),
        layer,
    }
}

fn wave(kind: WaveKind, side: f64, x_start: f64, x_end: f64, layer: u32, strand: u32) -> Element {
    Element::Wave {
        kind,
        side,
        x_start,
        x_end,
        layer,
        strand,
    }
}

fn bulge(start: (f64, f64), end: (f64, f64), apex_x: f64, layer: u32) -> Element {
    Element::Bulge {
        start: point(start.0, start.1),
        end: point(end.0, end.1),
        apex_x,
        layer,
    }
}

fn base_and_slope(c: &SensorConfig, kind: WaveKind, t: f64) -> (f64, f64) {
    let k = std::f64::consts::TAU / c.lambda_mm();
    let u = k * (t - c.x_start_mm);
    match kind {
        WaveKind::Sine => (c.amplitude_mm * u.sin(), c.amplitude_mm * k * u.cos()),
        WaveKind::Cosine => (c.amplitude_mm * u.cos(), -c.amplitude_mm * k * u.sin()),
    }
}

fn wave_point(c: &SensorConfig, kind: WaveKind, side: f64, t: f64, strand: u32) -> Point {
    let offset = c.turn_offset(strand);
    let (f, fp) = base_and_slope(c, kind, t);
    if offset == 0.0 {
        return point(t, side * f);
    }
    let norm = fp.hypot(1.0);
    point(t + offset * fp / norm, side * (f - offset / norm))
}

fn t_for_x(c: &SensorConfig, kind: WaveKind, x: f64, strand: u32) -> f64 {
    let offset = c.turn_offset(strand);
    if offset == 0.0 {
        return x;
    }
    let k = std::f64::consts::TAU / c.lambda_mm();
    let mut t = x;
    for _ in 0..50 {
        let (f, fp) = base_and_slope(c, kind, t);
        let norm = fp.hypot(1.0);
        let error = t + offset * fp / norm - x;
        if error.abs() < 1e-13 {
            return t;
        }
        t -= error / (1.0 - offset * k * k * f / norm.powi(3));
    }

    let (mut lo, mut hi) = (x - offset.abs(), x + offset.abs());
    for _ in 0..100 {
        let mid = (lo + hi) / 2.0;
        let (_, fp) = base_and_slope(c, kind, mid);
        if mid + offset * fp / fp.hypot(1.0) < x {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    (lo + hi) / 2.0
}

fn wave_y(c: &SensorConfig, kind: WaveKind, side: f64, x: f64, strand: u32) -> f64 {
    wave_point(c, kind, side, t_for_x(c, kind, x, strand), strand).y
}

fn leg_point(c: &SensorConfig, kind: WaveKind, side: f64, x: f64, strand: u32) -> Point {
    point(x, wave_y(c, kind, side, x, strand))
}

fn wave_normal(c: &SensorConfig, kind: WaveKind, side: f64, x: f64, strand: u32) -> Point {
    let offset = c.turn_offset(strand);
    let t = t_for_x(c, kind, x, strand);
    let (f, fp) = base_and_slope(c, kind, t);
    let k = std::f64::consts::TAU / c.lambda_mm();
    let x_dot = 1.0 - offset * k * k * f / fp.hypot(1.0).powi(3);
    let y_dot = if side < 0.0 { -fp * x_dot } else { fp * x_dot };
    let norm = x_dot.hypot(y_dot);
    point(-y_dot / norm, x_dot / norm)
}

fn tangent_via(
    c: &SensorConfig,
    kind: WaveKind,
    side: f64,
    x: f64,
    strand: u32,
    sigma: f64,
) -> (Point, Point) {
    let foot = leg_point(c, kind, side, x, strand);
    let normal = wave_normal(c, kind, side, x, strand);
    let distance = c.side_via_offset();
    (
        foot,
        point(
            foot.x + sigma * distance * normal.x,
            foot.y + sigma * distance * normal.y,
        ),
    )
}

/// Where the sine curve of a turn reaches `y` near the start of the period.
fn sine_start(c: &SensorConfig, turn: u32, y: f64) -> f64 {
    bisect(
        |x| wave_y(c, WaveKind::Sine, 1.0, x, turn) - y,
        c.x_start_mm - c.lambda_mm() / 8.0,
        c.x_start_mm + c.lambda_mm() / 4.0,
    )
}

/// Where outgoing turn `turn` meets returning turn `next` at the end.
fn sine_end(c: &SensorConfig, turn: u32, next: u32) -> f64 {
    let end = c.x_start_mm + c.lambda_mm();
    bisect(
        |x| wave_y(c, WaveKind::Sine, 1.0, x, turn) - wave_y(c, WaveKind::Sine, -1.0, x, next),
        end - c.lambda_mm() / 8.0,
        end + c.lambda_mm() / 8.0,
    )
}

/// Root of a function that rises through zero between `lo` and `hi`.
fn bisect(f: impl Fn(f64) -> f64, mut lo: f64, mut hi: f64) -> f64 {
    for _ in 0..80 {
        let mid = (lo + hi) / 2.0;
        if f(mid) < 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    (lo + hi) / 2.0
}

fn other(layer: u32) -> u32 {
    if layer == F_CU {
        B_CU
    } else {
        F_CU
    }
}

/// Shift of a via that sits on its trace, so vias of neighbouring turns are not
/// side by side. The first and last turn have room beside them instead.
fn stagger(c: &SensorConfig, turn: u32) -> Option<f64> {
    (turn > 0 && turn + 1 < c.turns)
        .then(|| (f64::from(turn) - f64::from(c.turns - 1) / 2.0) * c.via_step())
}

/// One turn along a wave, changing layer near each x in `changes`.
/// Returns the layer it ends on.
fn push_turn(
    chain: &mut Vec<Element>,
    c: &SensorConfig,
    (kind, side, turn): (WaveKind, f64, u32),
    (x_start, x_end): (f64, f64),
    mut layer: u32,
    changes: &[f64],
) -> u32 {
    let mut x = x_start;
    for &change in changes {
        let at = change + stagger(c, turn).unwrap_or(0.0);
        chain.push(wave(kind, side, x, at, layer, turn));
        if stagger(c, turn).is_none() {
            // The normal points up. Turn 0 is on top going out, and at the
            // bottom coming back.
            let outward = if turn == 0 { side } else { -side };
            let (p, v) = tangent_via(c, kind, side, at, turn, outward);
            chain.push(connector((p.x, p.y), (v.x, v.y), layer));
            chain.push(connector((v.x, v.y), (p.x, p.y), other(layer)));
        }
        layer = other(layer);
        x = at;
    }
    chain.push(wave(kind, side, x, x_end, layer, turn));
    layer
}

/// How far from each end CL2 changes layer, as a fraction of the period. The
/// vias need the two sides of the wave to be far enough apart, and the change
/// has to come before CL1 crosses at 1/8.
fn sine_end_change(c: &SensorConfig) -> f64 {
    let via = c.side_via_offset() + (c.via_size_mm + c.trace_width_mm) / 2.0 + c.min_clearance_mm;
    let height = c.max_offset() + via / 2.0;
    let angle = (height / c.amplitude_mm).min(1.0).asin();
    let shift = if c.turns > 2 {
        c.max_offset() / c.dy() * c.via_step()
    } else {
        0.0
    };
    (angle / std::f64::consts::TAU + shift / c.lambda_mm()).clamp(1.0 / 32.0, 1.0 / 11.0)
}

/// The bends at the far end of CL1: circles around one centre on the axis.
struct EndBend {
    /// How far the end verticals are pulled in. The bends add area outside
    /// them, and this takes the same area away.
    pull_in: f64,
    centre_x: f64,
    /// Radius of the innermost bend.
    radius: f64,
}

impl EndBend {
    fn new(c: &SensorConfig) -> Self {
        let half = c.amplitude_mm / 2.0;
        // The apex is this far past the innermost vertical.
        let depth = c.bulge_apex_offset_mm - c.dy() / 2.0;
        let radius = (depth.powi(2) + half.powi(2)) / (2.0 * depth);
        let mut bend = Self {
            pull_in: 0.0,
            centre_x: 0.0,
            radius,
        };
        let centre = c.bulge_apex_offset_mm - radius;
        let area: f64 = (0..c.turns)
            .flat_map(|turn| [(turn, turn), (turn, (turn + 1) % c.turns)])
            .map(|(turn, side)| {
                let r = bend.radius_of(c, turn);
                let x = f64::from(c.turns - 1 - side) * c.dy();
                let u = ((x - centre) / r).clamp(-1.0, 1.0);
                r.powi(2) / 2.0 * (u.acos() - u * (1.0 - u * u).sqrt())
            })
            .sum();
        bend.pull_in = area / (2.0 * c.amplitude_mm * f64::from(c.turns));
        bend.centre_x = c.x_start_mm + c.lambda_mm() - bend.pull_in + centre;
        bend
    }

    /// The bends to the next turn in are nested. The last one goes back out to
    /// turn 0 across all of them, on the other layer.
    fn radius_of(&self, c: &SensorConfig, turn: u32) -> f64 {
        let innermost = c.turns - 1;
        let outside = if turn == innermost {
            innermost.saturating_sub(1)
        } else {
            innermost - turn - 1
        };
        self.radius + f64::from(outside) * c.dy()
    }

    /// Furthest x for the CL2 turns that end inside the B.Cu bend. The bend is
    /// round, so leave a little more than the minimum gap.
    fn sine_limit(&self, c: &SensorConfig) -> f64 {
        self.centre_x + self.radius_of(c, c.turns - 1)
            - c.trace_width_mm
            - 1.25 * c.min_clearance_mm
    }
}

/// CL2. Outgoing turns are on the opposite layer to returning ones wherever they
/// cross, and to CL1 wherever they cross that. At the left everything is on
/// B.Cu, under the CL1 verticals. At the right only the last outgoing turn and
/// the first returning turn are on F.Cu, as that pair crosses all the others.
fn make_sine_elements(c: &SensorConfig) -> Vec<Element> {
    let mut chain = Vec::new();
    let at = |fraction: f64| c.x_start_mm + fraction * c.lambda_mm();
    let (first, second) = (at(5.0 / 16.0), at(13.0 / 16.0));
    let near = sine_end_change(c);
    let (near_start, near_end) = (at(near), at(1.0 - near));
    let lead_x = c.x_start_mm - c.chip_lead_in_mm;
    let lead_y = c.lead_y();
    let limit = EndBend::new(c).sine_limit(c);
    let start = |turn: u32| sine_start(c, turn, if turn == 0 { lead_y } else { 0.0 });

    let p = leg_point(c, WaveKind::Sine, 1.0, start(0), 0);
    chain.push(connector((lead_x, lead_y), (p.x, p.y), B_CU));
    for turn in 0..c.turns {
        let next = (turn + 1) % c.turns;
        // Turns that would run on into the end bend of CL1 are cut short.
        let limit = limit - f64::from((c.turns - 1).saturating_sub(turn + 1)) * c.dy();
        let tip = sine_end(c, turn, next);
        let end = if next == 0 { tip } else { tip.min(limit) };
        let mut changes = vec![first, second];
        if next == 0 {
            changes.push(near_end);
        }
        let outgoing = (WaveKind::Sine, 1.0, turn);
        let layer = push_turn(&mut chain, c, outgoing, (start(turn), end), B_CU, &changes);
        let mut changes = vec![second, first, near_start];
        if next != 0 {
            changes.insert(0, near_end);
        }
        if end < tip {
            let from = leg_point(c, WaveKind::Sine, 1.0, end, turn);
            let to = leg_point(c, WaveKind::Sine, -1.0, end, next);
            chain.push(connector((from.x, from.y), (to.x, to.y), layer));
        }
        let returning = (WaveKind::Sine, -1.0, next);
        push_turn(
            &mut chain,
            c,
            returning,
            (end, start(next)),
            layer,
            &changes,
        );
    }
    let p = leg_point(c, WaveKind::Sine, -1.0, start(0), 0);
    chain.push(connector((p.x, p.y), (lead_x, -lead_y), B_CU));
    chain
}

/// Where CL1 joins the return lead of CL2.
fn return_joint(c: &SensorConfig) -> Point {
    if sine_start(c, 0, c.lead_y()) >= c.x_start_mm {
        point(c.x_start_mm, -c.lead_y())
    } else {
        leg_point(c, WaveKind::Sine, -1.0, c.x_start_mm, 0)
    }
}

/// CL1. The verticals at both ends are on F.Cu above the axis and B.Cu below,
/// like the wave ends they connect.
fn make_cosine_elements(c: &SensorConfig) -> Vec<Element> {
    let mut chain = Vec::new();
    let x0 = c.x_start_mm;
    let end = x0 + c.lambda_mm();
    let (crossover, near_end) = (
        x0 + 9.0 / 16.0 * c.lambda_mm(),
        x0 + 31.0 / 32.0 * c.lambda_mm(),
    );
    let half = c.amplitude_mm / 2.0;
    let side_via = c.side_via_offset();
    let innermost = c.turns - 1;
    let lead_x = x0 - c.chip_lead_in_mm;
    let top_y = c.top_lead_y();
    let bend = EndBend::new(c);
    let EndBend {
        pull_in,
        centre_x,
        radius,
    } = bend;
    let x_in = |turn: u32| x0 + f64::from(turn) * c.dy();
    let x_out = |turn: u32| end - pull_in + f64::from(innermost - turn) * c.dy();
    let height = |x: f64, turn: u32| wave_y(c, WaveKind::Cosine, 1.0, x, turn);
    // Vias of the verticals are beside the innermost one, else on the vertical.
    // Each is far enough below the next one in for the two vias to clear.
    let step = (c.via_step().powi(2) - c.dy().powi(2)).max(0.0).sqrt();
    let below = |y: f64, turn: u32| y - f64::from(innermost - turn) * step;

    if c.tx_enabled {
        let via_x = TxLayout::new(c).rx_via_x;
        let lead_y = c.lead_y();
        chain.push(connector((lead_x, top_y), (via_x, top_y), B_CU));
        chain.push(connector((via_x, top_y), (via_x, lead_y), F_CU));
        chain.push(connector((via_x, lead_y), (x0, lead_y), F_CU));
        chain.push(connector((x0, lead_y), (x0, height(x0, 0)), F_CU));
    } else {
        chain.push(connector((lead_x, top_y), (x0, top_y), F_CU));
        chain.push(connector((x0, top_y), (x0, height(x0, 0)), F_CU));
    }
    for turn in 0..c.turns {
        let next = (turn + 1) % c.turns;
        if turn > 0 {
            let (x, y) = (x_in(turn), below(-half, turn));
            chain.push(connector((x, -height(x, turn)), (x, y), B_CU));
            if turn == innermost {
                chain.push(connector((x, y), (x + side_via, y), B_CU));
                chain.push(connector((x + side_via, y), (x, y), F_CU));
            }
            chain.push(connector((x, y), (x, height(x, turn)), F_CU));
        }
        let outgoing = (WaveKind::Cosine, 1.0, turn);
        let span = (x_in(turn), x_out(turn));
        push_turn(&mut chain, c, outgoing, span, F_CU, &[crossover, near_end]);

        // The bends to the next turn in are nested on F.Cu. The last one goes
        // back out to turn 0 across all of them, so it is on B.Cu.
        let (x, x_next) = (x_out(turn), x_out(next));
        let last = next == 0 && turn > 0;
        let r = bend.radius_of(c, turn);
        let on_bend = |x: f64| (r.powi(2) - (x - centre_x).powi(2)).max(0.0).sqrt();
        let (top, bottom) = (on_bend(x), -on_bend(x_next));
        if last {
            // Low enough for the via to stay clear of the waves.
            let y = top.min(half);
            chain.push(connector((x, height(x, turn)), (x, y), F_CU));
            chain.push(connector((x, y), (x - side_via, y), F_CU));
            chain.push(connector((x - side_via, y), (x, y), B_CU));
            if y < top {
                chain.push(connector((x, y), (x, top), B_CU));
            }
            chain.push(bulge((x, top), (x_next, bottom), centre_x + r, B_CU));
            chain.push(connector(
                (x_next, bottom),
                (x_next, -height(x_next, next)),
                B_CU,
            ));
        } else {
            chain.push(connector((x, height(x, turn)), (x, top), F_CU));
            chain.push(bulge((x, top), (x_next, bottom), centre_x + r, F_CU));
            // Below the bend, and clear of the vias of the turns further in.
            let y = (next..=innermost).rev().fold(-half + step, |y, t| {
                let r = radius + f64::from(innermost - t) * c.dy();
                (y - step).min(-(r.powi(2) - (x_out(t) - centre_x).powi(2)).max(0.0).sqrt())
            });
            if next == innermost {
                chain.push(connector((x_next, bottom), (x_next - side_via, y), F_CU));
                chain.push(connector((x_next - side_via, y), (x_next, y), B_CU));
            } else {
                chain.push(connector((x_next, bottom), (x_next, y), F_CU));
            }
            chain.push(connector(
                (x_next, y),
                (x_next, -height(x_next, next)),
                B_CU,
            ));
        }
        let returning = (WaveKind::Cosine, -1.0, next);
        let span = (x_next, x_in(next));
        push_turn(&mut chain, c, returning, span, B_CU, &[near_end, crossover]);
    }
    let joint = return_joint(c);
    chain.push(connector((x0, -height(x0, 0)), (joint.x, joint.y), B_CU));
    chain
}

fn element_endpoints(c: &SensorConfig, element: Element) -> (Point, Point, u32) {
    match element {
        Element::Connector { start, end, layer }
        | Element::Bulge {
            start, end, layer, ..
        } => (start, end, layer),
        Element::Wave {
            kind,
            side,
            x_start,
            x_end,
            layer,
            strand,
        } => (
            leg_point(c, kind, side, x_start, strand),
            leg_point(c, kind, side, x_end, strand),
            layer,
        ),
    }
}

#[cfg(test)]
fn wave_segments(
    c: &SensorConfig,
    kind: WaveKind,
    side: f64,
    x_start: f64,
    x_end: f64,
    strand: u32,
    first: Point,
    last: Point,
) -> Result<Vec<(Point, Point)>, String> {
    if x_start == x_end {
        return Ok(Vec::new());
    }
    let t_start = t_for_x(c, kind, x_start, strand);
    let t_end = t_for_x(c, kind, x_end, strand);
    let delta = t_end - t_start;
    let count = sample_count(delta.abs() / c.arc_step_mm)?;
    let mut points: Vec<Point> = (0..=count)
        .map(|i| {
            wave_point(
                c,
                kind,
                side,
                t_start + delta * i as f64 / count as f64,
                strand,
            )
        })
        .collect();
    // Canonicalize adjoining endpoints. This removes inversion roundoff and
    // makes the emitted polyline exactly contiguous at every chain junction.
    points[0] = first;
    points[count] = last;
    Ok(points.windows(2).map(|pair| (pair[0], pair[1])).collect())
}

fn bulge_arc(start: Point, end: Point, apex_x: f64) -> Result<(Point, Point, Point), String> {
    let (x1, y1, x2, y2) = (start.x, start.y, end.x, end.y);
    let (a1, b1) = (x2 - x1, y2 - y1);
    let c1 = 0.5 * (x2 * x2 + y2 * y2 - x1 * x1 - y1 * y1);
    let (a2, b2) = (2.0 * (apex_x - x1), -2.0 * y1);
    let c2 = apex_x * apex_x - x1 * x1 - y1 * y1;
    let determinant = a1 * b2 - a2 * b1;
    if determinant.abs() <= 1e-9 {
        return Err("bulge arc has degenerate circle conditions".into());
    }
    let cx = (c1 * b2 - c2 * b1) / determinant;
    let cy = (a1 * c2 - a2 * c1) / determinant;
    let radius = apex_x - cx;
    if radius <= 0.0 {
        return Err("bulge arc apex lies left of the circle center".into());
    }
    let angle_start = (y1 - cy).atan2(x1 - cx);
    let angle_end = (y2 - cy).atan2(x2 - cx);
    let tau = std::f64::consts::TAU;
    let ccw = (angle_end - angle_start).rem_euclid(tau);
    let apex_sweep = (0.0 - angle_start).rem_euclid(tau);
    let sweep = if apex_sweep < ccw {
        ccw
    } else {
        -((angle_start - angle_end).rem_euclid(tau))
    };
    let mid_angle = angle_start + sweep / 2.0;
    Ok((
        start,
        point(cx + radius * mid_angle.cos(), cy + radius * mid_angle.sin()),
        end,
    ))
}

// Sine waves and their normal offsets are not polynomial curves. Fit them
// with tangent-matched cubic spans to 0.1 micrometre positional accuracy,
// retaining one editable B-spline for each uninterrupted wave/layer run.
const SPLINE_TOLERANCE_MM: f64 = 0.0001;

fn fit_wave_spline(
    c: &SensorConfig,
    kind: WaveKind,
    side: f64,
    x_start: f64,
    x_end: f64,
    strand: u32,
    first: Point,
    last: Point,
) -> Result<(Vec<Point>, Vec<f64>), String> {
    let t_start = t_for_x(c, kind, x_start, strand);
    let delta = t_for_x(c, kind, x_end, strand) - t_start;
    let evaluate = |u: f64| {
        let t = t_start + delta * u;
        let (f, fp) = base_and_slope(c, kind, t);
        let k = std::f64::consts::TAU / c.lambda_mm();
        let dx = 1.0 - c.turn_offset(strand) * k * k * f / fp.hypot(1.0).powi(3);
        (
            wave_point(c, kind, side, t, strand),
            point(delta * dx, delta * side * fp * dx),
        )
    };
    fn fit(
        evaluate: &impl Fn(f64) -> (Point, Point),
        lo: f64,
        hi: f64,
        depth: u32,
        spans: &mut Vec<(f64, [Point; 4])>,
    ) -> Result<(), String> {
        let (a, da) = evaluate(lo);
        let (b, db) = evaluate(hi);
        let h = (hi - lo) / 3.0;
        let controls = [
            a,
            point(a.x + h * da.x, a.y + h * da.y),
            point(b.x - h * db.x, b.y - h * db.y),
            b,
        ];
        let accurate = [0.25_f64, 0.5, 0.75].iter().all(|&u| {
            let v = 1.0 - u;
            let weights = [v.powi(3), 3.0 * v * v * u, 3.0 * v * u * u, u.powi(3)];
            let p = point(
                (0..4).map(|i| weights[i] * controls[i].x).sum(),
                (0..4).map(|i| weights[i] * controls[i].y).sum(),
            );
            p.distance_to(evaluate(lo + (hi - lo) * u).0) <= SPLINE_TOLERANCE_MM
        });
        if accurate {
            if spans.len() >= MAX_SAMPLES {
                return Err("Sensor spline exceeds the curve fitting limit".into());
            }
            spans.push((hi, controls));
        } else {
            if depth >= 20 {
                return Err("Sensor spline could not meet curve fitting tolerance".into());
            }
            let mid = (lo + hi) / 2.0;
            fit(evaluate, lo, mid, depth + 1, spans)?;
            fit(evaluate, mid, hi, depth + 1, spans)?;
        }
        Ok(())
    }
    let mut spans = Vec::new();
    fit(&evaluate, 0.0, 1.0, 0, &mut spans)?;
    let mut controls = vec![first];
    let mut knots = vec![0.0; 4];
    for (i, (end, span)) in spans.iter().enumerate() {
        controls.extend_from_slice(&span[1..]);
        if i + 1 < spans.len() {
            knots.extend([*end; 3]);
        }
    }
    *controls.last_mut().unwrap() = last;
    knots.extend([1.0; 4]);
    Ok((controls, knots))
}

fn same_point(a: Point, b: Point) -> bool {
    (a.x - b.x).abs() <= EPSILON && (a.y - b.y).abs() <= EPSILON
}

fn via_key(p: Point) -> (i64, i64) {
    (
        (p.x * 1_000_000.0).round() as i64,
        (p.y * 1_000_000.0).round() as i64,
    )
}

/// Copper settings of one coil.
#[derive(Clone, Copy)]
struct Copper {
    trace_width_mm: f64,
    via_size_mm: f64,
    via_drill_mm: f64,
    is_active: bool,
}

fn emit_chain(
    c: &SensorConfig,
    elements: &[Element],
    net: &str,
    copper: Copper,
) -> Result<(SensorNetGeometry, Vec<Piece>), String> {
    let is_active = copper.is_active;
    let half_width = copper.trace_width_mm / 2.0;
    // Chords of this length stay within the limit at the tightest wave crest.
    let curvature = 4.0 * std::f64::consts::PI.powi(2) * c.amplitude_mm / c.lambda_mm().powi(2);
    let step = (8.0 * clearance::CHORD_MM / curvature)
        .sqrt()
        .min(clearance::PIECE_MM);
    let mut pieces = Vec::new();
    let mut along = 0.0;
    let mut run = |pieces: &mut Vec<Piece>, a: Point, b: Point, layer: u32| {
        clearance::push_run(pieces, (a, b), layer, half_width, along)?;
        along += a.distance_to(b);
        Ok::<f64, String>(along)
    };
    let mut reached = 0.0;
    let mut segments = Vec::new();
    let mut curves = Vec::new();
    let mut splines = Vec::new();
    let mut vias = Vec::new();
    let mut seen_vias = Vec::new();
    let mut previous: Option<(Point, u32)> = None;

    for (index, element) in elements.iter().copied().enumerate() {
        let (mut start, end, layer) = element_endpoints(c, element);
        if let Some((previous_end, previous_layer)) = previous {
            if !same_point(start, previous_end) {
                return Err(format!(
                    "{net} chain is discontinuous before element {index}: ({:.9}, {:.9}) != ({:.9}, {:.9})",
                    start.x, start.y, previous_end.x, previous_end.y
                ));
            }
            // Use the previous element's endpoint as the exact shared node.
            start = previous_end;
            if layer != previous_layer {
                let key = via_key(start);
                if !seen_vias.contains(&key) {
                    seen_vias.push(key);
                    vias.push(Via {
                        position: start,
                        from_layer: previous_layer,
                        to_layer: layer,
                        net: net.to_string(),
                    });
                    pieces.extend([F_CU, B_CU].map(|layer| Piece {
                        a: start,
                        b: start,
                        layer,
                        half_width: copper.via_size_mm / 2.0,
                        along: reached,
                        branch: 0.0,
                    }));
                }
            }
        }

        match element {
            Element::Connector { .. } => {
                reached = run(&mut pieces, start, end, layer)?;
                segments.push(RouteSegment {
                    start,
                    end,
                    layer,
                    net: net.to_string(),
                    is_active,
                });
            }
            Element::Wave {
                kind,
                side,
                x_start,
                x_end,
                strand,
                ..
            } => {
                if x_start != x_end {
                    let (control_points, knots) =
                        fit_wave_spline(c, kind, side, x_start, x_end, strand, start, end)?;
                    let spline = RouteSpline {
                        degree: 3,
                        control_points,
                        knots,
                        weights: vec![],
                        layer,
                        net: net.to_string(),
                        is_active,
                    };
                    for part in spline.tessellate(step)? {
                        reached = run(&mut pieces, part.start, part.end, layer)?;
                    }
                    splines.push(spline);
                }
            }
            Element::Bulge { apex_x, .. } => {
                let (start, mid, end) = bulge_arc(start, end, apex_x)?;
                let curve = RouteCurve {
                    start,
                    mid,
                    end,
                    layer,
                    net: net.to_string(),
                    is_active,
                };
                for part in curve.tessellate(clearance::CHORD_MM) {
                    reached = run(&mut pieces, part.start, part.end, layer)?;
                }
                curves.push(curve);
            }
        }
        previous = Some((end, layer));
    }
    let geometry = SensorNetGeometry {
        name: net.to_string(),
        segments,
        curves,
        splines,
        vias,
        trace_width_mm: copper.trace_width_mm,
        via_size_mm: copper.via_size_mm,
        via_drill_mm: copper.via_drill_mm,
        via_plating_um: c.via_plating_um,
        arc_step_mm: c.arc_step_mm,
    };
    Ok((geometry, pieces))
}

/// OSC1 to the centre tap to OSC2. Clockwise throughout.
fn make_tx_elements(c: &SensorConfig) -> Vec<Element> {
    let t = TxLayout::new(c);
    let runs: [(u32, &[(f64, f64)]); 4] = [
        // Two turns inward on F.Cu, through the tap and past the leads.
        (
            F_CU,
            &[
                (t.lead_x, t.osc1_y),
                (t.outer_x, t.osc1_y),
                (t.outer_x, t.outer_y),
                (t.right_x, t.outer_y),
                (t.right_x, -t.outer_y),
                (t.second_x, -t.outer_y),
                (t.second_x, t.inner_y),
                (t.inner_right_x, t.inner_y),
                (t.inner_right_x, -t.inner_y),
                (t.tap_x, -t.inner_y),
                (t.tap_x, t.tap_y),
                (t.tap_x, t.above_y),
            ],
        ),
        // One inner turn on B.Cu, a hop past the leads, and one outer turn.
        (
            B_CU,
            &[
                (t.tap_x, t.above_y),
                (t.tap_x, t.inner_y),
                (t.inner_right_x, t.inner_y),
                (t.inner_right_x, -t.inner_y),
                (t.hop_x, -t.inner_y),
                (t.hop_x, t.below_y),
            ],
        ),
        (F_CU, &[(t.hop_x, t.below_y), (t.hop_x, t.above_y)]),
        (
            B_CU,
            &[
                (t.hop_x, t.above_y),
                (t.hop_x, t.outer_y),
                (t.right_x, t.outer_y),
                (t.right_x, -t.outer_y),
                (t.second_x, -t.outer_y),
                (t.second_x, t.osc2_y),
                (t.lead_x, t.osc2_y),
            ],
        ),
    ];
    runs.iter()
        .flat_map(|(layer, points)| points.windows(2).map(|p| connector(p[0], p[1], *layer)))
        .collect()
}

fn emit_tx(c: &SensorConfig) -> Result<(SensorNetGeometry, Vec<Piece>), String> {
    let copper = Copper {
        trace_width_mm: c.tx_trace_width_mm,
        via_size_mm: c.tx_via_size_mm,
        via_drill_mm: c.tx_via_drill_mm,
        is_active: false,
    };
    let t = TxLayout::new(c);
    let tap = point(t.tap_x, t.tap_y);
    let (mut net, mut pieces) = emit_chain(c, &make_tx_elements(c), "OSC", copper)?;
    // The centre tap leaves on B.Cu, below the receiver leads.
    let lead = [connector((tap.x, tap.y), (t.lead_x, t.tap_y), B_CU)];
    let (tap_net, tap_pieces) = emit_chain(c, &lead, "OSC", copper)?;
    let along = pieces
        .iter()
        .filter(|p| p.layer == F_CU && p.a.x == tap.x && p.b.x == tap.x)
        .min_by(|p, q| tap.distance_to(p.a).total_cmp(&tap.distance_to(q.a)))
        .map_or(0.0, |p| p.along);
    pieces.extend([F_CU, B_CU].map(|layer| Piece {
        a: tap,
        b: tap,
        layer,
        half_width: c.tx_via_size_mm / 2.0,
        along,
        branch: 0.0,
    }));
    pieces.extend(tap_pieces.into_iter().map(|p| Piece {
        along,
        branch: p.along,
        ..p
    }));
    net.segments.extend(tap_net.segments);
    net.vias.push(Via {
        position: tap,
        from_layer: F_CU,
        to_layer: B_CU,
        net: "OSC".into(),
    });
    Ok((net, pieces))
}

fn terminals(c: &SensorConfig) -> Vec<SensorTerminal> {
    let lead_x = c.x_start_mm - c.chip_lead_in_mm;
    let mut leads = vec![
        ("CL1", "CL1", c.top_lead_y()),
        ("CL2", "CL2", c.lead_y()),
        ("GND", "CL2", -c.lead_y()),
    ];
    if c.tx_enabled {
        let t = TxLayout::new(c);
        leads.extend([
            ("VIN", "OSC", t.tap_y),
            ("OSC1", "OSC", t.osc1_y),
            ("OSC2", "OSC", t.osc2_y),
        ]);
    }
    leads
        .into_iter()
        .map(|(name, net, y)| SensorTerminal {
            name: name.into(),
            net: net.into(),
            position: point(lead_x, y),
        })
        .collect()
}

/// Generate the cosine (CL1), sine (CL2), and optional transmitter (OSC).
pub fn generate_sensor(c: &SensorConfig) -> Result<SensorGeometry, String> {
    validate(c)?;
    let receiver = Copper {
        trace_width_mm: c.trace_width_mm,
        via_size_mm: c.via_size_mm,
        via_drill_mm: c.via_drill_mm,
        is_active: true,
    };
    let mut coils = vec![
        emit_chain(c, &make_cosine_elements(c), "CL1", receiver)?,
        emit_chain(c, &make_sine_elements(c), "CL2", receiver)?,
    ];
    if c.tx_enabled {
        coils.push(emit_tx(c)?);
    }
    let (nets, copper): (Vec<_>, Vec<_>) = coils
        .into_iter()
        .map(|(net, pieces)| {
            let name = match net.name.as_str() {
                "CL1" => "CL1",
                "CL2" => "CL2",
                _ => "the transmitter",
            };
            (net, (name, pieces))
        })
        .unzip();
    clearance::check(
        &copper,
        &clearance::Rules {
            min_gap_mm: c.min_clearance_mm,
            same_bend_mm: c.lambda_mm() / 8.0,
            joint: (
                return_joint(c),
                2.0 * (c.trace_width_mm + c.min_clearance_mm),
            ),
        },
    )?;
    let terminal_markers = terminals(c);

    let mut bounds = [
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];
    for net in &nets {
        for segment in &net.segments {
            for p in [segment.start, segment.end] {
                bounds[0] = bounds[0].min(p.x);
                bounds[1] = bounds[1].min(p.y);
                bounds[2] = bounds[2].max(p.x);
                bounds[3] = bounds[3].max(p.y);
            }
        }
        for via in &net.vias {
            bounds[0] = bounds[0].min(via.position.x);
            bounds[1] = bounds[1].min(via.position.y);
            bounds[2] = bounds[2].max(via.position.x);
            bounds[3] = bounds[3].max(via.position.y);
        }
        // Control hulls bound splines without flattening the stored geometry.
        for p in net
            .splines
            .iter()
            .flat_map(|s| &s.control_points)
            .chain(net.curves.iter().flat_map(|a| [&a.start, &a.mid, &a.end]))
        {
            bounds[0] = bounds[0].min(p.x);
            bounds[1] = bounds[1].min(p.y);
            bounds[2] = bounds[2].max(p.x);
            bounds[3] = bounds[3].max(p.y);
        }
    }
    for p in terminal_markers.iter().map(|t| &t.position) {
        bounds[0] = bounds[0].min(p.x);
        bounds[1] = bounds[1].min(p.y);
        bounds[2] = bounds[2].max(p.x);
        bounds[3] = bounds[3].max(p.y);
    }

    Ok(SensorGeometry {
        nets,
        terminal_markers,
        period_mm: c.lambda_mm(),
        board_bounds_mm: bounds,
    })
}

fn validate_copper(
    c: &SensorConfig,
    label: &str,
    width: f64,
    gap: f64,
    drill: f64,
    diameter: f64,
) -> Result<(), String> {
    if width < c.min_trace_mm {
        return Err(format!(
            "{label} trace width is below the minimum trace width"
        ));
    }
    if gap + 1e-9 < c.min_clearance_mm {
        return Err(format!("{label} trace gap is below the minimum trace gap"));
    }
    if !drill.is_finite() || drill <= 0.0 {
        return Err(format!("{label} via hole must be positive and finite"));
    }
    if diameter <= drill {
        return Err(format!("{label} via diameter must exceed the hole size"));
    }
    // The motor model also measures plating outward from the finished hole.
    if drill + 2.0 * c.via_plating_um / 1000.0 > diameter + 1e-9 {
        return Err(format!(
            "{label} via plating exceeds the annular ring width"
        ));
    }
    Ok(())
}

fn validate(c: &SensorConfig) -> Result<(), String> {
    let positive = [
        ("travel", c.travel_mm),
        ("target length", c.target_length_mm),
        ("amplitude", c.amplitude_mm),
        ("trace width", c.trace_width_mm),
        ("minimum trace width", c.min_trace_mm),
        ("via size", c.via_size_mm),
        ("curve sampling step", c.arc_step_mm),
        ("chip lead-in", c.chip_lead_in_mm),
    ];
    for (name, value) in positive {
        if !value.is_finite() || value <= 0.0 {
            return Err(format!("Sensor {name} must be positive and finite"));
        }
    }
    if !c.x_start_mm.is_finite()
        || !c.trace_gap_mm.is_finite()
        || c.trace_gap_mm < 0.0
        || !c.min_clearance_mm.is_finite()
        || c.min_clearance_mm <= 0.0
        || !c.bulge_apex_offset_mm.is_finite()
    {
        return Err(
            "Check sensor coordinates and offsets. Minimum trace gap must be positive.".into(),
        );
    }
    if !(5.0..=100.0).contains(&c.via_plating_um) {
        return Err("Sensor via plating must be between 5 and 100 µm".into());
    }
    validate_copper(
        c,
        "RX",
        c.trace_width_mm,
        c.trace_gap_mm,
        c.via_drill_mm,
        c.via_size_mm,
    )?;
    if c.turns == 0 || c.turns > 8 {
        return Err("Sensor turns must be between 1 and 8".into());
    }

    sample_count(c.lambda_mm() / 0.01)?;
    let max_offset = c.max_offset();
    let min_radius = c.lambda_mm().powi(2) / (4.0 * std::f64::consts::PI.powi(2) * c.amplitude_mm);
    if max_offset >= min_radius {
        return Err(format!(
            "Sensor turn offset ({max_offset:.3} mm) reaches the minimum wave curvature radius ({min_radius:.3} mm)"
        ));
    }
    if max_offset + c.dy() >= c.amplitude_mm / 2.0 {
        return Err("The turns do not fit within the amplitude. Use fewer turns, a smaller trace gap or a larger amplitude.".into());
    }
    // A turn with neighbours on both sides has its vias on the trace itself.
    let via_gap = (c.via_size_mm - c.trace_width_mm) / 2.0 + c.min_clearance_mm;
    if c.turns > 2 && c.trace_gap_mm + EPSILON < via_gap {
        return Err(format!(
            "More than 2 turns need an RX trace gap of at least {via_gap:.3} mm, so the vias of the middle turns clear the turns beside them. Increase the gap or use smaller vias."
        ));
    }
    if c.bulge_apex_offset_mm <= c.dy() {
        return Err(format!(
            "The bulge apex offset must be more than {:.3} mm to go around the last vertical trace",
            c.dy()
        ));
    }

    if c.tx_enabled {
        let tx_positive = [
            ("RX/TX gap", c.rx_tx_gap_mm),
            ("TX strand pitch", c.tx_strand_pitch_mm),
            ("TX trace width", c.tx_trace_width_mm),
            ("TX via size", c.tx_via_size_mm),
        ];
        for (name, value) in tx_positive {
            if !value.is_finite() || value <= 0.0 {
                return Err(format!("Sensor {name} must be positive and finite"));
            }
        }
        validate_copper(
            c,
            "TX",
            c.tx_trace_width_mm,
            c.tx_strand_pitch_mm - c.tx_trace_width_mm,
            c.tx_via_drill_mm,
            c.tx_via_size_mm,
        )?;
        if !c.tx_corner_offset_mm.is_finite() || c.tx_corner_offset_mm <= 0.0 {
            return Err("TX corner offset must be positive and finite".into());
        }
        let layout = TxLayout::new(c);
        let min_gap = layout.min_rx_tx_gap(c);
        if c.rx_tx_gap_mm + EPSILON < min_gap {
            return Err(format!(
                "RX/TX gap must be at least {min_gap:.2} mm to fit the transmitter vias"
            ));
        }
        if c.rx_tx_gap_mm + c.min_clearance_mm + c.tx_trace_width_mm >= c.chip_lead_in_mm {
            return Err("RX/TX gap must stay below chip lead-in length".into());
        }
        if layout.above_y + c.tx_via_offset() > layout.inner_y
            || c.tx_via_offset() - layout.osc2_y > layout.inner_y
        {
            return Err("The leads do not fit inside the transmitter. Use a larger amplitude, smaller vias or a smaller trace gap.".into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sensor_fabrication_limits_apply_only_to_active_copper() {
        let mut c = SensorConfig {
            via_drill_mm: 0.3,
            tx_via_drill_mm: 0.4,
            via_plating_um: 35.0,
            ..Default::default()
        };
        let geometry = generate_sensor(&c).unwrap();
        for net in geometry.nets {
            assert_eq!(net.via_drill_mm, if net.name == "OSC" { 0.4 } else { 0.3 });
            assert_eq!(net.via_plating_um, 35.0);
        }
        c.min_trace_mm = 0.16;
        assert!(generate_sensor(&c).unwrap_err().contains("RX trace width"));
        c.min_trace_mm = 0.15;
        c.trace_gap_mm = 0.19;
        assert!(generate_sensor(&c).unwrap_err().contains("RX trace gap"));
        c.trace_gap_mm = 0.2;
        c.tx_strand_pitch_mm = 0.34;
        assert!(generate_sensor(&c).unwrap_err().contains("TX trace gap"));
        c.tx_strand_pitch_mm = 0.35;
        c.tx_via_drill_mm = 0.6;
        assert!(generate_sensor(&c).unwrap_err().contains("TX via diameter"));
        c.tx_enabled = false;
        generate_sensor(&c).unwrap();
        c.via_drill_mm = 0.53;
        generate_sensor(&c).unwrap();
        c.via_drill_mm = 0.54;
        assert!(generate_sensor(&c).unwrap_err().contains("plating"));
    }

    fn assert_point_near(actual: Point, expected: Point) {
        assert!(
            (actual.x - expected.x).abs() < 1e-10,
            "x: {actual:?} != {expected:?}"
        );
        assert!(
            (actual.y - expected.y).abs() < 1e-10,
            "y: {actual:?} != {expected:?}"
        );
    }

    /// Signed area of a coil, closed by a straight line between its terminals.
    fn signed_area(pieces: &[Piece], extra: &[Point]) -> f64 {
        let mut path: Vec<Point> = pieces
            .iter()
            .filter(|p| p.branch == 0.0 && p.a != p.b)
            .flat_map(|p| [p.a, p.b])
            .collect();
        path.extend(extra);
        let next = path.iter().cycle().skip(1);
        path.iter()
            .zip(next)
            .map(|(a, b)| (a.x * b.y - b.x * a.y) / 2.0)
            .sum()
    }

    #[test]
    fn older_files_keep_their_wavelength() {
        let load = |json: &str| serde_json::from_str::<SensorConfig>(json).unwrap();
        for (lambda, travel, target) in [(240.0, 220.0, 20.0), (30.0, 15.0, 15.0)] {
            let c = load(&format!(
                r#"{{"lambda_mm": {lambda}, "turns": 1, "end_inset_mm": 1}}"#
            ));
            assert_eq!(
                (c.travel_mm, c.target_length_mm, c.turns),
                (travel, target, 1)
            );
            assert_eq!(c.lambda_mm(), lambda);
            let saved = serde_json::to_string(&c).unwrap();
            assert!(!saved.contains("lambda_mm"));
            assert_eq!(load(&saved), c);
        }
        assert_eq!(load("{}"), SensorConfig::default());
    }

    #[test]
    fn the_period_covers_the_target_over_the_whole_travel() {
        let c = SensorConfig {
            travel_mm: 60.0,
            target_length_mm: 25.0,
            ..Default::default()
        };
        assert_eq!(generate_sensor(&c).unwrap().period_mm, 85.0);
        for (travel_mm, target_length_mm, name) in
            [(0.0, 20.0, "travel"), (60.0, 0.0, "target length")]
        {
            let c = SensorConfig {
                travel_mm,
                target_length_mm,
                ..Default::default()
            };
            assert!(generate_sensor(&c).unwrap_err().contains(name));
        }
    }

    fn receiver(c: &SensorConfig) -> Copper {
        Copper {
            trace_width_mm: c.trace_width_mm,
            via_size_mm: c.via_size_mm,
            via_drill_mm: c.via_drill_mm,
            is_active: true,
        }
    }

    #[test]
    fn default_geometry_keeps_waves_and_bends_as_curves() {
        let config = SensorConfig::default();
        let geometry = generate_sensor(&config).unwrap();
        assert_eq!(
            geometry
                .nets
                .iter()
                .map(|net| net.name.as_str())
                .collect::<Vec<_>>(),
            ["CL1", "CL2", "OSC"]
        );
        for (net, segments, curves, splines, vias) in [
            (&geometry.nets[0], 34, 2, 12, 12),
            (&geometry.nets[1], 26, 0, 16, 12),
            (&geometry.nets[2], 24, 0, 0, 4),
        ] {
            assert_eq!(net.segments.len(), segments, "{}", net.name);
            assert_eq!(net.curves.len(), curves, "{}", net.name);
            assert_eq!(net.splines.len(), splines, "{}", net.name);
            assert_eq!(net.vias.len(), vias, "{}", net.name);
        }
        for net in &geometry.nets[..2] {
            assert_eq!(net.trace_width_mm, config.trace_width_mm);
            assert_eq!(net.via_size_mm, config.via_size_mm);
            assert_eq!(net.arc_step_mm, config.arc_step_mm);
            assert!(net
                .segments
                .iter()
                .all(|part| part.is_active && part.net == net.name));
            assert!(net
                .curves
                .iter()
                .all(|part| part.is_active && part.net == net.name));
            assert!(net
                .splines
                .iter()
                .all(|part| part.is_active && part.net == net.name));
            assert!(net.vias.iter().all(|part| part.net == net.name));
        }
        assert!(geometry.nets[2].segments.iter().all(|part| !part.is_active));
    }

    #[test]
    fn every_receiver_chain_is_point_aligned_and_layer_changes_have_vias() {
        assert_receiver_chains(&SensorConfig::default());
    }

    fn assert_receiver_chains(config: &SensorConfig) {
        let geometry = generate_sensor(config).unwrap();
        for (net, elements) in geometry
            .nets
            .iter()
            .zip([make_cosine_elements(config), make_sine_elements(config)])
        {
            let mut segments = net.segments.iter();
            let mut arcs = net.curves.iter();
            let mut splines = net.splines.iter();
            let mut previous: Option<(Point, u32)> = None;
            for element in elements {
                let (a, b, layer) = match element {
                    Element::Connector { .. } => {
                        let s = segments.next().unwrap();
                        (s.start, s.end, s.layer)
                    }
                    Element::Bulge { .. } => {
                        let c = arcs.next().unwrap();
                        (c.start, c.end, c.layer)
                    }
                    Element::Wave { x_start, x_end, .. } => {
                        if x_start == x_end {
                            continue;
                        }
                        let s = splines.next().unwrap();
                        s.validate().unwrap();
                        (s.point_at(0.0), s.point_at(1.0), s.layer)
                    }
                };
                if let Some((p, old_layer)) = previous {
                    assert_eq!(a, p, "{} chain", net.name);
                    if old_layer != layer {
                        assert!(net.vias.iter().any(|v| v.position == a));
                    }
                }
                previous = Some((b, layer));
            }
            assert!(segments.next().is_none() && arcs.next().is_none() && splines.next().is_none());
        }
    }

    /// Copper settings of the Microchip reference boards, two layers each.
    fn reference_boards() -> [SensorConfig; 3] {
        let fine = SensorConfig {
            min_trace_mm: 0.12,
            min_clearance_mm: 0.13,
            trace_width_mm: 0.127,
            via_drill_mm: 0.203,
            via_size_mm: 0.406,
            tx_trace_width_mm: 0.203,
            tx_strand_pitch_mm: 0.38,
            tx_via_drill_mm: 0.203,
            tx_via_size_mm: 0.406,
            ..Default::default()
        };
        [
            SensorConfig {
                travel_mm: 100.18,
                trace_gap_mm: 0.143,
                ..fine.clone()
            },
            SensorConfig {
                travel_mm: 220.0,
                amplitude_mm: 2.2,
                trace_width_mm: 0.152,
                trace_gap_mm: 0.158,
                ..fine.clone()
            },
            // The 14W50 has three turns. Ours need a wider gap for the vias.
            SensorConfig {
                travel_mm: 50.0,
                amplitude_mm: 5.62,
                turns: 3,
                trace_gap_mm: 0.27,
                ..fine
            },
        ]
    }

    fn working_configs() -> Vec<SensorConfig> {
        let mut configs = reference_boards().to_vec();
        configs.push(SensorConfig::default());
        for turns in [1, 3, 4, 5] {
            let mut c = SensorConfig {
                turns,
                trace_gap_mm: 0.45,
                ..Default::default()
            };
            if turns == 5 {
                c.amplitude_mm = 8.0;
            }
            configs.push(c);
        }
        configs
    }

    #[test]
    fn transmitter_turns_all_wind_the_same_way() {
        for c in working_configs() {
            let t = TxLayout::new(&c);
            let area = signed_area(&emit_tx(&c).unwrap().1, &[]);
            let turn = |x: f64, right: f64, y: f64| (right - x) * 2.0 * y;
            let turns = 2.0 * turn(t.second_x, t.right_x, t.outer_y)
                + 2.0 * turn(t.tap_x, t.inner_right_x, t.inner_y);
            // Clockwise, so negative. The leads and side steps add a little.
            assert!((area + turns).abs() < 0.01 * turns, "{area} for {turns}");
        }
    }

    #[test]
    fn the_centre_tap_splits_the_transmitter_evenly() {
        let c = SensorConfig::default();
        let geometry = generate_sensor(&c).unwrap();
        let find = |name: &str| {
            geometry
                .terminal_markers
                .iter()
                .find(|t| t.name == name)
                .unwrap()
        };
        for name in ["OSC1", "VIN", "OSC2"] {
            let terminal = find(name);
            assert_eq!(terminal.net, "OSC");
            assert!(geometry.nets[2]
                .segments
                .iter()
                .any(|s| s.start == terminal.position || s.end == terminal.position));
        }
        let (_, pieces) = emit_tx(&c).unwrap();
        let end = pieces
            .iter()
            .filter(|p| p.branch == 0.0)
            .map(|p| p.along)
            .fold(0.0, f64::max);
        let tap = pieces.iter().find(|p| p.branch > 0.0).unwrap().along;
        assert!((tap / end - 0.5).abs() < 0.01, "{tap} of {end}");
    }

    #[test]
    fn receiver_loops_of_opposite_sign_are_equal() {
        for c in working_configs() {
            let joint = return_joint(&c);
            for (elements, extra) in [
                (
                    make_cosine_elements(&c),
                    vec![
                        joint,
                        point(joint.x, -c.lead_y()),
                        terminals(&c)[2].position,
                    ],
                ),
                (make_sine_elements(&c), vec![]),
            ] {
                let (_, pieces) = emit_chain(&c, &elements, "test", receiver(&c)).unwrap();
                let area = signed_area(&pieces, &extra).abs();
                let leads = c.chip_lead_in_mm * (c.top_lead_y() + c.lead_y());
                let one_loop = 2.0 / std::f64::consts::PI * c.amplitude_mm * c.lambda_mm();
                assert!(
                    area < leads + 0.05 * one_loop,
                    "{area} mm2 left over, leads {leads}, one loop {one_loop}"
                );
            }
        }
    }

    #[test]
    fn every_turn_count_keeps_its_clearance_or_says_why_not() {
        for c in working_configs() {
            assert_receiver_chains(&c);
        }
        let error = |c: SensorConfig| generate_sensor(&c).unwrap_err();
        assert!(error(SensorConfig {
            turns: 3,
            ..Default::default()
        })
        .contains("at least 0.425 mm"));
        assert!(error(SensorConfig {
            travel_mm: 10.0,
            ..Default::default()
        })
        .contains("near x ="));
        assert!(error(SensorConfig {
            rx_tx_gap_mm: 2.0,
            ..Default::default()
        })
        .contains("at least"));
        assert!(error(SensorConfig {
            amplitude_mm: 1.2,
            turns: 1,
            ..Default::default()
        })
        .contains("leads do not fit"));
        // Flat waves with many turns, whose ends have to be cut short.
        generate_sensor(&SensorConfig {
            turns: 4,
            trace_gap_mm: 0.45,
            travel_mm: 220.0,
            ..Default::default()
        })
        .unwrap();
        // Turns spaced at exactly the minimum gap are allowed.
        let limit = SensorConfig {
            trace_gap_mm: 0.2,
            ..Default::default()
        };
        generate_sensor(&limit).unwrap();
        // Short periods must not make the check compare a lead with itself.
        for travel_mm in [30.0, 50.0] {
            generate_sensor(&SensorConfig {
                travel_mm,
                via_size_mm: 0.4,
                tx_via_size_mm: 0.4,
                ..Default::default()
            })
            .unwrap();
        }
    }

    #[test]
    fn copper_that_touches_itself_or_another_coil_is_reported() {
        let run = |points: &[(f64, f64)], from: f64| {
            let mut pieces = Vec::new();
            let mut along = from;
            for p in points.windows(2) {
                let (a, b) = (point(p[0].0, p[0].1), point(p[1].0, p[1].1));
                clearance::push_run(&mut pieces, (a, b), F_CU, 0.1, along).unwrap();
                along += a.distance_to(b);
            }
            pieces
        };
        let rules = clearance::Rules {
            min_gap_mm: 0.2,
            same_bend_mm: 10.0,
            joint: (point(0.0, 50.0), 1.0),
        };
        let check = |coils: &[(&str, Vec<Piece>)]| clearance::check(coils, &rules);
        // A coil that comes back over its own start, like the old transmitter.
        let ring = [
            (0.0, 0.0),
            (0.0, 20.0),
            (30.0, 20.0),
            (30.0, -20.0),
            (0.0, -20.0),
            (0.0, 5.0),
        ];
        assert!(check(&[("OSC", run(&ring, 0.0))])
            .unwrap_err()
            .contains("Two turns of OSC touch"));
        let open = [
            (0.0, 0.0),
            (0.0, 20.0),
            (30.0, 20.0),
            (30.0, -20.0),
            (0.0, -20.0),
            (0.0, -1.0),
        ];
        check(&[("OSC", run(&open, 0.0))]).unwrap();
        // Two coils: crossing, too close, and joined on purpose.
        let line = |y: f64| run(&[(-20.0, y), (20.0, y)], 0.0);
        let across = run(&[(0.3, -20.0), (0.3, 20.0)], 0.0);
        assert!(check(&[("A", line(0.0)), ("B", across)])
            .unwrap_err()
            .contains("A and B touch near x = 0.3, y = 0.0"));
        assert!(check(&[("A", line(0.0)), ("B", line(0.3))])
            .unwrap_err()
            .contains("only 0.100 mm apart"));
        check(&[("A", line(0.0)), ("B", line(0.4))]).unwrap();
        check(&[
            ("A", line(50.0)),
            ("B", run(&[(0.0, 50.0), (0.0, 60.0)], 0.0)),
        ])
        .unwrap();
    }

    #[test]
    fn tx_can_be_disabled_without_changing_rx_dimension_contract() {
        let mut config = SensorConfig::default();
        config.tx_enabled = false;
        let geometry = generate_sensor(&config).unwrap();
        assert_eq!(geometry.nets.len(), 2);
        let names: Vec<_> = geometry
            .terminal_markers
            .iter()
            .map(|t| t.name.as_str())
            .collect();
        assert_eq!(names, ["CL1", "CL2", "GND"]);
        let ends = |net: usize, p: Point| {
            geometry.nets[net]
                .segments
                .iter()
                .any(|s| s.start == p || s.end == p)
        };
        for (marker, net) in geometry.terminal_markers.iter().zip([0, 1, 1]) {
            assert!(ends(net, marker.position), "{}", marker.name);
        }
    }

    #[test]
    fn rejects_offset_curve_self_intersection() {
        let mut config = SensorConfig::default();
        config.turns = 8;
        config.trace_gap_mm = 0.8;
        config.travel_mm = 10.0;
        config.amplitude_mm = 8.0;
        assert!(generate_sensor(&config)
            .unwrap_err()
            .contains("curvature radius"));
    }

    #[test]
    fn rejects_unbounded_sampling_from_project_inputs() {
        let geometry = generate_sensor(&SensorConfig {
            arc_step_mm: 1e-300,
            ..SensorConfig::default()
        })
        .unwrap();
        assert!(geometry.nets[0].splines[0]
            .tessellate(1e-300)
            .unwrap_err()
            .contains("sampling limit"));
        assert!(generate_sensor(&SensorConfig {
            travel_mm: 1e300,
            ..SensorConfig::default()
        })
        .unwrap_err()
        .contains("sampling limit"));
    }

    #[test]
    fn wave_splines_match_analytic_offsets_and_ignore_export_sampling_step() {
        let c = SensorConfig::default();
        for kind in [WaveKind::Sine, WaveKind::Cosine] {
            for side in [-1.0, 1.0] {
                for strand in [0, 1] {
                    for (start, end) in [(0.0, c.lambda_mm()), (c.lambda_mm(), 0.0)] {
                        let first = leg_point(&c, kind, side, start, strand);
                        let last = leg_point(&c, kind, side, end, strand);
                        let (control_points, knots) =
                            fit_wave_spline(&c, kind, side, start, end, strand, first, last)
                                .unwrap();
                        let s = RouteSpline {
                            degree: 3,
                            knots,
                            control_points,
                            weights: vec![],
                            layer: 0,
                            net: "test".into(),
                            is_active: true,
                        };
                        s.validate().unwrap();
                        let ta = t_for_x(&c, kind, start, strand);
                        let tb = t_for_x(&c, kind, end, strand);
                        for i in 0..=2000 {
                            let u = i as f64 / 2000.0;
                            let exact = wave_point(&c, kind, side, ta + (tb - ta) * u, strand);
                            assert!(s.point_at(u).distance_to(exact) < SPLINE_TOLERANCE_MM * 1.05);
                        }
                        // Compare the prototype's original samples, too.
                        let samples =
                            wave_segments(&c, kind, side, start, end, strand, first, last).unwrap();
                        for (i, (p, _)) in samples.iter().enumerate() {
                            assert!(
                                s.point_at(i as f64 / samples.len() as f64).distance_to(*p)
                                    < SPLINE_TOLERANCE_MM * 1.05
                            );
                        }
                    }
                }
            }
        }
        let a = generate_sensor(&c).unwrap();
        let b = generate_sensor(&SensorConfig {
            arc_step_mm: 5.0,
            ..c
        })
        .unwrap();
        for (a, b) in a.nets.iter().zip(b.nets) {
            assert_eq!(a.splines, b.splines);
            assert_eq!(a.curves, b.curves);
        }
    }

    #[test]
    fn x_start_translates_tracks_vias_and_terminals_without_resizing_sensor() {
        let original = generate_sensor(&SensorConfig::default()).unwrap();
        let offset = -37.5;
        let shifted = generate_sensor(&SensorConfig {
            x_start_mm: offset,
            ..SensorConfig::default()
        })
        .unwrap();
        for (before, after) in original.nets.iter().zip(&shifted.nets) {
            assert_eq!(before.segments.len(), after.segments.len());
            assert_eq!(before.vias.len(), after.vias.len());
            for (a, b) in before.segments.iter().zip(&after.segments) {
                assert_point_near(b.start, point(a.start.x + offset, a.start.y));
                assert_point_near(b.end, point(a.end.x + offset, a.end.y));
                assert_eq!(a.layer, b.layer);
            }
            for (a, b) in before.vias.iter().zip(&after.vias) {
                assert_point_near(b.position, point(a.position.x + offset, a.position.y));
            }
        }
        for (a, b) in original
            .terminal_markers
            .iter()
            .zip(&shifted.terminal_markers)
        {
            assert_point_near(b.position, point(a.position.x + offset, a.position.y));
        }
    }
}
