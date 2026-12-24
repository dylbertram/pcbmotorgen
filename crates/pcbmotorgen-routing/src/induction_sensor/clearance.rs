//! Clearance check on the finished sensor copper.
//!
//! KiCad only checks between nets, and each coil is a single net, so turns
//! that touch would short the coil without a design-rule error. This check
//! follows each coil along its length and also compares it with itself.

use super::{sample_count, MAX_SAMPLES};
use crate::Point;
use std::collections::HashMap;

/// Pieces are at most this long, so a piece's midpoint locates it well.
pub(super) const PIECE_MM: f64 = 1.0;
/// Curves are checked as chords this close to them.
pub(super) const CHORD_MM: f64 = 0.002;
/// Two chords and the fitted splines can each be off a little, so turns spaced
/// at exactly the minimum gap must not fail.
const TOLERANCE_MM: f64 = 2.5 * CHORD_MM;

/// A short straight run of copper, or a via pad on one layer.
#[derive(Clone, Copy, Debug)]
pub(super) struct Piece {
    pub a: Point,
    pub b: Point,
    pub layer: u32,
    pub half_width: f64,
    /// Distance along the coil from its first terminal.
    pub along: f64,
    /// Extra distance along a branch that leaves the coil at `along`.
    pub branch: f64,
}

pub(super) fn push_run(
    pieces: &mut Vec<Piece>,
    (a, b): (Point, Point),
    layer: u32,
    half_width: f64,
    along: f64,
) -> Result<(), String> {
    let length = a.distance_to(b);
    let count = sample_count(length / PIECE_MM)?;
    if pieces.len() + count > MAX_SAMPLES {
        return Err("Sensor geometry exceeds the sampling limit; reduce its dimensions".into());
    }
    let at = |i: usize| {
        let u = i as f64 / count as f64;
        Point::new(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u)
    };
    pieces.extend((0..count).map(|i| Piece {
        a: at(i),
        b: at(i + 1),
        layer,
        half_width,
        along: along + length * (i as f64 + 0.5) / count as f64,
        branch: 0.0,
    }));
    Ok(())
}

/// Length of copper between two pieces of one coil.
fn copper_between(p: &Piece, q: &Piece) -> f64 {
    if p.branch > 0.0 && q.branch > 0.0 {
        return (p.branch - q.branch).abs();
    }
    (p.along - q.along).abs() + p.branch + q.branch
}

fn cross(o: Point, a: Point, b: Point) -> f64 {
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}

/// Distance between two pieces, and the point of `p` where they are closest.
fn closest(p: &Piece, q: &Piece) -> (f64, Point) {
    let (from, to) = (cross(q.a, q.b, p.a), cross(q.a, q.b, p.b));
    if from * to < 0.0 && cross(p.a, p.b, q.a) * cross(p.a, p.b, q.b) < 0.0 {
        let u = from / (from - to);
        return (
            0.0,
            Point::new(p.a.x + (p.b.x - p.a.x) * u, p.a.y + (p.b.y - p.a.y) * u),
        );
    }
    let project = |point: Point| {
        let (dx, dy) = (p.b.x - p.a.x, p.b.y - p.a.y);
        let square = dx * dx + dy * dy;
        let u = if square == 0.0 {
            0.0
        } else {
            (((point.x - p.a.x) * dx + (point.y - p.a.y) * dy) / square).clamp(0.0, 1.0)
        };
        Point::new(p.a.x + dx * u, p.a.y + dy * u)
    };
    [
        (p.a.distance_to_segment(q.a, q.b), p.a),
        (p.b.distance_to_segment(q.a, q.b), p.b),
        (q.a.distance_to_segment(p.a, p.b), project(q.a)),
        (q.b.distance_to_segment(p.a, p.b), project(q.b)),
    ]
    .into_iter()
    .min_by(|a, b| a.0.total_cmp(&b.0))
    .unwrap()
}

pub(super) struct Rules {
    pub min_gap_mm: f64,
    /// Copper of one coil closer than this along its length belongs to the
    /// same bend and may touch itself.
    pub same_bend_mm: f64,
    /// Where the receivers share their return, and how far that joint reaches.
    pub joint: (Point, f64),
}

/// Pieces with the number of their coil, by layer and cell.
type Grid<'a> = HashMap<(u32, i64, i64), Vec<(usize, &'a Piece)>>;

/// Check every coil against the others and against itself.
pub(super) fn check(coils: &[(&str, Vec<Piece>)], rules: &Rules) -> Result<(), String> {
    let reach = coils
        .iter()
        .flat_map(|(_, pieces)| pieces)
        .fold(0.0_f64, |m, p| m.max(p.half_width));
    let cell = PIECE_MM + 2.0 * reach + rules.min_gap_mm;
    let middle = |p: &Piece| Point::new((p.a.x + p.b.x) / 2.0, (p.a.y + p.b.y) / 2.0);
    let key = |p: Point| ((p.x / cell).floor() as i64, (p.y / cell).floor() as i64);
    let mut grid = Grid::new();
    let mut worst: Option<(f64, usize, usize, Point)> = None;

    for (coil, (_, pieces)) in coils.iter().enumerate() {
        for piece in pieces {
            let (cx, cy) = key(middle(piece));
            for (x, y) in (-1..=1).flat_map(|i| (-1..=1).map(move |j| (cx + i, cy + j))) {
                for &(other, near) in grid.get(&(piece.layer, x, y)).into_iter().flatten() {
                    if other == coil && copper_between(piece, near) <= rules.same_bend_mm {
                        continue;
                    }
                    let (distance, at) = closest(piece, near);
                    let gap = distance - piece.half_width - near.half_width;
                    let joined = other != coil && at.distance_to(rules.joint.0) < rules.joint.1;
                    if gap + TOLERANCE_MM < rules.min_gap_mm
                        && !joined
                        && worst.map_or(true, |w| gap < w.0)
                    {
                        worst = Some((gap, other, coil, at));
                    }
                }
            }
            grid.entry((piece.layer, cx, cy))
                .or_default()
                .push((coil, piece));
        }
    }

    let Some((gap, a, b, at)) = worst else {
        return Ok(());
    };
    let who = if a == b {
        format!("Two turns of {}", coils[a].0)
    } else {
        format!("{} and {}", coils[a].0, coils[b].0)
    };
    let what = if gap <= 0.0 {
        "touch".to_string()
    } else {
        format!("are only {gap:.3} mm apart")
    };
    Err(format!(
        "{who} {what} near x = {:.1}, y = {:.1} mm (minimum gap {} mm). Try fewer turns, smaller vias, a larger amplitude or a longer wavelength.",
        at.x, at.y, rules.min_gap_mm
    ))
}
