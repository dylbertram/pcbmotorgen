//! Per-layer segment builders for the infinity braid (ported from pcbBraid).

use crate::model::Point;

use super::diamonds::PeriodEndpoints;
use super::peaks_valleys::mirrored_pairs;

fn internal_segments(period: &PeriodEndpoints) -> impl Iterator<Item = (Point, Point)> + '_ {
    // The final peak belongs to an end or inter-period connection.
    let peaks = &period.peaks[..period.peaks.len().saturating_sub(1)];
    mirrored_pairs(peaks).chain(mirrored_pairs(&period.valleys))
}

pub(crate) fn compute_top_layer_segments(obj: &[PeriodEndpoints]) -> Vec<(Point, Point)> {
    let mut segs = Vec::new();
    for (n, period) in obj.iter().enumerate() {
        let peaks = &period.peaks;
        let valleys = &period.valleys;
        segs.extend(internal_segments(period));
        if n == 0 {
            segs.extend(period.left.iter().copied().zip(valleys.iter().copied()));
        }
        if let Some(next) = obj.get(n + 1) {
            segs.extend(peak_to_next_valley(peaks, &next.valleys));
        } else {
            segs.extend(to_right(peaks, &period.right));
        }
    }
    segs
}

pub(crate) fn compute_bottom_layer_segments(obj: &[PeriodEndpoints]) -> Vec<(Point, Point)> {
    let mut segs = Vec::new();
    for (n, period) in obj.iter().enumerate() {
        let peaks = &period.peaks;
        let valleys = &period.valleys;
        segs.extend(internal_segments(period));
        if n == 0 {
            segs.extend(left_to_peak(&period.left, peaks));
        }
        if let Some(next) = obj.get(n + 1) {
            segs.extend(valley_to_next_peak(valleys, &next.peaks));
        } else {
            segs.extend(to_right(valleys, &period.right));
        }
    }
    segs
}

fn peak_to_next_valley(peaks: &[Point], next_valleys: &[Point]) -> Vec<(Point, Point)> {
    let half = peaks.len() / 2;
    peaks[half - 1..]
        .iter()
        .copied()
        .zip(next_valleys[..=half].iter().copied())
        .collect()
}

fn valley_to_next_peak(valleys: &[Point], next_peaks: &[Point]) -> Vec<(Point, Point)> {
    let n = valleys.len();
    let mut segs: Vec<_> = valleys[n / 2..]
        .iter()
        .copied()
        .zip(next_peaks[..n / 2].iter().copied())
        .collect();
    // Python used `valleys[-1], next_peaks[-1]` — the LAST element of each,
    // regardless of differing lengths.
    segs.push((valleys[n - 1], next_peaks[next_peaks.len() - 1]));
    segs
}

fn left_to_peak(left: &[Point], peaks: &[Point]) -> Vec<(Point, Point)> {
    let mut segs = Vec::new();
    let n = left.len();
    for i in 0..(n - 1) {
        segs.push((left[i], peaks[i]));
    }
    // Python: `left[-1], peaks[-1]` — the LAST left point connects to the LAST
    // peak (peaks is longer than left, e.g. len(peaks) == 2*(n-1)), not the
    // nth peak which would be "next in line".
    segs.push((left[n - 1], peaks[peaks.len() - 1]));
    segs
}

fn to_right<'a>(
    points: &'a [Point],
    right: &'a [Point],
) -> impl Iterator<Item = (Point, Point)> + 'a {
    points
        .iter()
        .rev()
        .copied()
        .zip(right.iter().rev().copied())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::context::RoutingContext;
    use crate::model::Point;
    use crate::patterns::infinity::diamonds::{compute_diamonds, compute_endpoints};
    use std::collections::HashMap;

    fn ctx() -> RoutingContext {
        let mut params = HashMap::new();
        params.insert("num_strands".to_string(), 5.0);
        params.insert("n_periods".to_string(), 4.0);
        RoutingContext {
            active_area_length_mm: 600.0,
            board_width_mm: 20.0,
            num_layers: 2,
            phases: 3,
            min_trace_mm: 0.1,
            min_space_mm: 0.1,
            expects_continuous: false,
            params,
            ..RoutingContext::default()
        }
    }

    #[test]
    fn single_period_connects_both_ends_on_each_layer() {
        let diamonds = compute_diamonds(0.0, 15.0, 1, 5, -1.0, 10.0);
        let (periods, _) = compute_endpoints(&diamonds);
        for runs in [
            compute_top_layer_segments(&periods),
            compute_bottom_layer_segments(&periods),
        ] {
            for left in &periods[0].left {
                assert!(runs.iter().any(|(start, _)| start == left));
            }
            for right in &periods[0].right {
                assert!(runs.iter().any(|(_, end)| end == right));
            }
        }
    }

    #[test]
    fn left_to_peak_connects_last_left_to_last_peak() {
        // Regression: the last left point (P3 of the last first-period diamond)
        // must connect to the LAST peak, not the "next in line" peak at index
        // left.len()-1. peaks is longer than left (len(peaks) = 2*(n-1)).
        let left = vec![
            Point::new(0.0, 0.0),
            Point::new(0.0, 0.25),
            Point::new(0.0, 0.5),
            Point::new(0.0, 0.75),
        ];
        let peaks = vec![
            Point::new(1.0, 0.0),
            Point::new(1.0, 0.1),
            Point::new(1.0, 0.2),
            Point::new(1.0, 0.3),
            Point::new(1.0, 0.4),
            Point::new(1.0, 0.5),
            Point::new(1.0, 0.6),
        ];
        let segs = left_to_peak(&left, &peaks);
        assert_eq!(segs.len(), left.len());
        for i in 0..left.len() - 1 {
            assert_eq!(segs[i], (left[i], peaks[i]));
        }
        // The last segment must end at the final peak, not peaks[n-1].
        let last = segs.last().unwrap();
        assert_eq!(last.0, left[3]);
        assert_eq!(last.1, *peaks.last().unwrap());
        assert_eq!(last.1, Point::new(1.0, 0.6));
    }

    #[test]
    fn first_period_last_left_connects_to_last_peak() {
        // Structural check against the Python reference (`compute_traces.py` +
        // `segments/calc_segments.py::left_to_peak`): for the first period, the
        // last bottom-layer segment leaving the last left point must land on the
        // very LAST peak of the period, not peaks[n-1].
        let ctx = ctx();
        let phases = ctx.phases.max(1) as i64;
        let num_strands = (ctx.param("num_strands", 5.0) as i64).max(2);
        let n_periods = (ctx.param("n_periods", 4.0) as i64).max(1);
        let d_tot = ctx.active_area_length_mm;
        let a = ctx.board_width_mm / 2.0;

        let o = d_tot / ((n_periods + 1) * num_strands * phases - 1) as f64 * -1.0;
        let offset_step = o * num_strands as f64 * -1.0;
        let d_phase = d_tot - (offset_step * phases as f64) - o;

        // Phase 0, first period — where the left points live.
        let diamonds = compute_diamonds(0.0, d_phase, n_periods, num_strands, o, a);
        let (obj, _) = compute_endpoints(&diamonds);

        let left = &obj[0].left;
        let peaks = &obj[0].peaks;

        let segs = left_to_peak(left, peaks);
        assert_eq!(segs.len(), left.len());
        let last = segs.last().unwrap();
        assert_eq!(last.0, *left.last().unwrap());
        assert_eq!(last.1, *peaks.last().unwrap());
        assert_ne!(last.1, peaks[left.len() - 1]);
        // The preceding segments still pair left[i] → peaks[i].
        for (i, s) in segs[..segs.len() - 1].iter().enumerate() {
            assert_eq!(s.0, left[i]);
            assert_eq!(s.1, peaks[i]);
        }
    }
}
