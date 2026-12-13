//! Coil-writing orchestration on [`super::BoardHandle`].
//!
//! [`write_coils`](super::BoardHandle::write_coils) converts the coil
//! geometry to KiCad board items via [`coils_to_board_items`], opens a
//! [`Commit`], creates the items, ends the commit, and tallies the per-item
//! outcomes via [`super::tally::tally_item_results`]. The dry-run variant
//! skips all IPC traffic.

use pcbmotorgen_dfm::DesignRules;
use pcbmotorgen_routing::{PhaseCoil, RoutingResult, SensorGeometry};
use prost::Message;
use prost_types::Any;

use super::tally::tally_item_results;
use super::{BoardHandle, WriteCoilsResult, ITEM_STATUS_OK};
use crate::commit::Commit;
use crate::errors::KiCadError;
use crate::layer_map::is_partial_via;
use crate::proto::common::commands::ItemCreationResult;
use crate::writer::{
    coils_to_board_items, io_elements_to_board_items, sensor_geometry_to_board_items,
    star_winding_items,
};

fn validate_via_spans(coils: &[PhaseCoil], num_layers: u32) -> Result<bool, KiCadError> {
    let mut partial_vias = false;
    for via in coils.iter().flat_map(|c| &c.routed_vias) {
        if via.from_layer == via.to_layer || via.from_layer.max(via.to_layer) >= num_layers {
            return Err(KiCadError::Protocol(format!(
                "Via for {} has an invalid span (layer indices {}–{}) for a {num_layers}-layer stack.",
                via.net, via.from_layer, via.to_layer
            )));
        }
        partial_vias |= is_partial_via(via, num_layers);
    }
    Ok(partial_vias)
}

fn verify_created_vias(items: &[Any], results: &[ItemCreationResult]) -> Result<(), KiCadError> {
    if results.len() != items.len() {
        return Err(KiCadError::Protocol(
            "KiCad returned an incomplete coil write response.".into(),
        ));
    }
    for (index, (requested, result)) in items.iter().zip(results).enumerate() {
        let status = result
            .status
            .as_ref()
            .filter(|status| status.code == ITEM_STATUS_OK);
        if status.is_none() {
            let reason = result
                .status
                .as_ref()
                .map(|status| status.error_message.as_str())
                .filter(|message| !message.is_empty())
                .unwrap_or("no rejection details");
            return Err(KiCadError::Protocol(format!(
                "KiCad rejected coil item {index}: {reason}."
            )));
        }
        if !requested.type_url.ends_with("/kiapi.board.types.Via") {
            continue;
        }
        let via_signature = |item: &Any| {
            if !item.type_url.ends_with("/kiapi.board.types.Via") {
                return None;
            }
            let via = crate::Via::decode(item.value.as_slice()).ok()?;
            let drill = via.pad_stack?.drill?;
            Some((
                via.position?,
                via.r#type,
                drill.start_layer,
                drill.end_layer,
            ))
        };
        let expected = via_signature(requested);
        if expected.is_none() || result.item.as_ref().and_then(via_signature) != expected {
            return Err(KiCadError::Protocol(format!(
                "KiCad did not confirm the requested via type and span for coil item {index}."
            )));
        }
    }
    Ok(())
}

fn abort_coil_write(commit: Commit<'_>, error: KiCadError) -> KiCadError {
    match commit.abort() {
        Ok(()) => KiCadError::Protocol(format!("{error} The coil write was rolled back.")),
        Err(abort_error) => KiCadError::Protocol(format!(
            "{error} KiCad did not confirm rollback ({abort_error}); inspect the board before retrying."
        )),
    }
}

fn verify_star_item_nets(items: &[Any], results: &[ItemCreationResult]) -> Result<(), KiCadError> {
    use crate::proto::board::types::BoardGraphicShape;
    use crate::proto::common::types::graphic_shape::Geometry;
    use crate::{Arc, FootprintInstance, Pad, Track, Via};
    use std::collections::BTreeMap;

    #[derive(PartialEq)]
    enum Signature {
        Net(String),
        Junction {
            pads: BTreeMap<String, (String, crate::Vector2, Vec<i32>)>,
            copper: Vec<BusTrace>,
        },
    }

    #[derive(PartialEq, Eq, PartialOrd, Ord)]
    struct BusTrace {
        layer: i32,
        width_nm: i64,
        ends: [(i64, i64); 2],
    }

    fn signature(item: &Any) -> Option<Signature> {
        let payload = item.value.as_slice();
        let kind = item.type_url.rsplit('.').next()?;
        let net = match kind {
            "Track" => Track::decode(payload).ok()?.net?,
            "Arc" => Arc::decode(payload).ok()?.net?,
            "Via" => Via::decode(payload).ok()?.net?,
            "FootprintInstance" => {
                let footprint = FootprintInstance::decode(payload).ok()?.definition?;
                let mut pads = BTreeMap::new();
                let mut copper = Vec::new();
                for child in footprint.items {
                    if child.type_url.ends_with(".Pad") {
                        let pad = Pad::decode(child.value.as_slice()).ok()?;
                        let stack = pad.pad_stack?;
                        pads.insert(pad.number, (pad.net?.name, pad.position?, stack.layers));
                    } else if child.type_url.ends_with(".BoardGraphicShape") {
                        let shape = BoardGraphicShape::decode(child.value.as_slice()).ok()?;
                        let graphic = shape.shape?;
                        let Geometry::Segment(segment) = graphic.geometry? else {
                            return None;
                        };
                        let start = segment.start?;
                        let end = segment.end?;
                        let mut ends = [(start.x_nm, start.y_nm), (end.x_nm, end.y_nm)];
                        ends.sort_unstable();
                        copper.push(BusTrace {
                            layer: shape.layer,
                            width_nm: graphic.attributes?.stroke?.width?.value_nm,
                            ends,
                        });
                    }
                }
                let [tie] = footprint.net_ties.as_slice() else {
                    return None;
                };
                if tie
                    .pad_number
                    .iter()
                    .collect::<std::collections::BTreeSet<_>>()
                    != pads.keys().collect()
                {
                    return None;
                }
                copper.sort_unstable();
                return Some(Signature::Junction { pads, copper });
            }
            _ => return None,
        };
        Some(Signature::Net(net.name))
    }

    for (index, (requested, result)) in items.iter().zip(results).enumerate() {
        let expected = signature(requested);
        if expected.is_none() || result.item.as_ref().and_then(signature) != expected {
            return Err(KiCadError::Protocol(format!(
                "KiCad did not preserve the phase net or net-tie pads for coil item {index}."
            )));
        }
    }
    Ok(())
}

#[derive(Clone, Copy)]
enum WritePolicy {
    Tally,
    ExactSpans(u32),
    Star(u32),
}

impl<'a> BoardHandle<'a> {
    /// Write generated star windings with separate phase nets and an explicit
    /// board-only net tie carrying the neutral copper.
    pub fn write_star_winding(
        &mut self,
        routing: RoutingResult,
        pattern: &str,
        num_layers: u32,
        rules: &DesignRules,
        length_mm: f64,
        dry_run: bool,
    ) -> Result<WriteCoilsResult, KiCadError> {
        let items = star_winding_items(routing, pattern, num_layers, rules, length_mm)
            .map_err(KiCadError::Protocol)?;
        self.write_items(&items, dry_run, WritePolicy::Star(num_layers))
    }

    fn write_items(
        &mut self,
        items: &[Any],
        dry_run: bool,
        policy: WritePolicy,
    ) -> Result<WriteCoilsResult, KiCadError> {
        let items_attempted = items.len() as u32;
        if dry_run {
            return Ok(WriteCoilsResult {
                items_attempted,
                items_created: 0,
                failures: vec![],
                failure_summary: vec![],
            });
        }
        if let WritePolicy::ExactSpans(num_layers) | WritePolicy::Star(num_layers) = policy {
            let board_layers = self.get_copper_layer_count()?;
            if board_layers != num_layers {
                return Err(KiCadError::Protocol(format!(
                    "This winding needs a {num_layers}-layer KiCad board to preserve via spans. The open board has {board_layers} copper layers."
                )));
            }
        }
        let mut commit = Commit::begin(self.client)?;
        let response = match commit.create_items(items, &self.document) {
            Ok(response) => response,
            Err(error) if matches!(policy, WritePolicy::Tally) => return Err(error),
            Err(error) => return Err(abort_coil_write(commit, error)),
        };
        let results = &response.created_items;
        let verified = match policy {
            WritePolicy::Tally => Ok(()),
            WritePolicy::ExactSpans(_) => verify_created_vias(items, results),
            WritePolicy::Star(_) => verify_created_vias(items, results)
                .and_then(|_| verify_star_item_nets(items, results)),
        };
        if let Err(error) = verified {
            return Err(abort_coil_write(commit, error));
        }
        commit.end()?;
        let (items_created, failures, failure_summary) = tally_item_results(results);
        eprintln!(
            "[pcbmotorgen::write_items] done: items_attempted={items_attempted} items_created={items_created} failures={} failure_codes={failure_summary:?}",
            failures.len(),
        );
        Ok(WriteCoilsResult {
            items_attempted,
            items_created,
            failures,
            failure_summary,
        })
    }

    /// Write coils to the board atomically.
    ///
    /// Converts the coil geometry to KiCad board items via
    /// [`coils_to_board_items`], then opens a [`Commit`], creates the items,
    /// and ends the commit so all items appear as a single Ctrl+Z undo step.
    ///
    /// Returns a [`WriteCoilsResult`] with the per-item creation counts. The
    /// overall request may succeed (IRS_OK) even if KiCad rejected some
    /// individual items — those rejections are surfaced in `failures` rather
    /// than being turned into an `Err`, since the user can see them in the
    /// UI. For partial vias, any rejection or span mismatch aborts the write.
    ///
    /// ## Logging
    /// Diagnostic lines are emitted to **stderr** via `eprintln!` so they
    /// surface in the Tauri dev console and the OS console. The lines are
    /// tagged with the prefix `[pcbmotorgen::write_coils]` and include the
    /// coil count, the per-layer breakdown, the items-attempted count, and
    /// the items-created count. This is the diagnostic channel the user
    /// needs to debug "0 of 0 written" issues — if you see
    /// `[pcbmotorgen::write_coils] coils=0` in the console, the bug is
    /// upstream (in coil generation), not in the KiCad IPC layer.
    ///
    /// ## Dry-run
    /// For a dry-run path that does NOT touch KiCad, see
    /// [`BoardHandle::write_coils_dry_run`]. The Tauri command layer
    /// dispatches to the dry-run method when the user passes
    /// `dry_run: true`, so the public signature of `write_coils` remains
    /// stable for callers that always want a real write.
    pub fn write_coils(
        &mut self,
        coils: &[PhaseCoil],
        num_layers: u32,
        rules: &DesignRules,
        active_area_length_mm: f64,
    ) -> Result<WriteCoilsResult, KiCadError> {
        self.write_coils_inner(
            coils,
            num_layers,
            rules,
            active_area_length_mm,
            /* dry_run = */ false,
        )
    }

    /// Dry-run path: convert the coil geometry to items and return a
    /// synthetic [`WriteCoilsResult`] reporting `items_attempted = items.len()`
    /// and `items_created = 0`. The KiCad commit / create flow is **not**
    /// executed, so no tracks land on the board.
    ///
    /// This is used by the UI's "preview" workflow so the user can see what
    /// *would* be written before clicking the real "Write" button. The
    /// [`crate::diagnostics::preview_coils`] function is the full-fidelity
    /// preview (with per-layer breakdown) — this method is the lightweight
    /// "I just want the item count" path that reuses the writer.
    pub fn write_coils_dry_run(
        &mut self,
        coils: &[PhaseCoil],
        num_layers: u32,
        rules: &DesignRules,
        active_area_length_mm: f64,
    ) -> Result<WriteCoilsResult, KiCadError> {
        self.write_coils_inner(
            coils,
            num_layers,
            rules,
            active_area_length_mm,
            /* dry_run = */ true,
        )
    }

    /// Atomically write induction-sensor tracks and vias. Sensor copper is
    /// authored for a two-layer board; terminal markers are never converted
    /// to pads or footprints.
    pub fn write_sensor_geometry(
        &mut self,
        geometry: &SensorGeometry,
        rules: &DesignRules,
        dry_run: bool,
    ) -> Result<WriteCoilsResult, KiCadError> {
        let items =
            sensor_geometry_to_board_items(geometry, rules).map_err(KiCadError::Protocol)?;
        self.write_items(&items, dry_run, WritePolicy::Tally)
    }

    /// Shared body for [`write_coils`](Self::write_coils) and
    /// [`write_coils_dry_run`](Self::write_coils_dry_run). The `dry_run`
    /// flag short-circuits before the commit/create IPC calls.
    fn write_coils_inner(
        &mut self,
        coils: &[PhaseCoil],
        num_layers: u32,
        rules: &DesignRules,
        active_area_length_mm: f64,
        dry_run: bool,
    ) -> Result<WriteCoilsResult, KiCadError> {
        let partial_vias = validate_via_spans(coils, num_layers)?;
        let items = coils_to_board_items(coils, num_layers, rules, active_area_length_mm);
        let items_attempted = items.len() as u32;

        // --- Diagnostic logging -------------------------------------------
        // Per-layer breakdown so the user can see WHY coils are empty (or
        // not). Tagged with the writer name so it's easy to grep in the
        // Tauri dev console output.
        let mut per_layer: Vec<(u32, usize, usize)> = Vec::new(); // (layer, phases, segs)
        for layer_idx in 0..num_layers {
            let layer_coils: Vec<&PhaseCoil> =
                coils.iter().filter(|c| c.layer_idx == layer_idx).collect();
            let segs: usize = layer_coils.iter().map(|c| c.segments.len()).sum();
            if !layer_coils.is_empty() {
                per_layer.push((layer_idx, layer_coils.len(), segs));
            }
        }
        let board_name = self.name().unwrap_or_else(|_| "<unknown>".to_string());
        eprintln!(
            "[pcbmotorgen::write_coils] coils={} board={} num_layers={} \
             items_attempted={} dry_run={}",
            coils.len(),
            board_name,
            num_layers,
            items_attempted,
            dry_run,
        );
        if per_layer.is_empty() {
            eprintln!(
                "[pcbmotorgen::write_coils] WARNING: per_layer breakdown is empty — \
                 coil set produced 0 coils. Check num_layers / active_area_length_mm."
            );
        } else {
            for (l, n, s) in &per_layer {
                eprintln!("[pcbmotorgen::write_coils]   layer {l}: {n} phase(s), {s} segment(s)");
            }
        }

        let policy = if partial_vias {
            WritePolicy::ExactSpans(num_layers)
        } else {
            WritePolicy::Tally
        };
        self.write_items(&items, dry_run, policy)
    }

    /// Write the IO elements of a [`RoutingResult`] (connector/IC pads +
    /// terminal fanout traces) to the board atomically — the additive
    /// counterpart of [`write_coils`](Self::write_coils).
    ///
    /// Items are produced by [`io_elements_to_board_items`]: one
    /// `FootprintInstance` per IO pad and one `Track` per IO fanout trace,
    /// all inside a single [`Commit`] (one Ctrl+Z undo step). A result
    /// without IO elements attempts zero items and succeeds trivially.
    pub fn write_io_elements(
        &mut self,
        result: &RoutingResult,
        num_layers: u32,
        rules: &DesignRules,
        active_area_length_mm: f64,
    ) -> Result<WriteCoilsResult, KiCadError> {
        self.write_io_inner(
            result,
            num_layers,
            rules,
            active_area_length_mm,
            /* dry_run = */ false,
        )
    }

    /// Dry-run path for [`write_io_elements`](Self::write_io_elements):
    /// converts the IO elements to items and returns a synthetic
    /// [`WriteCoilsResult`] with `items_created = 0`, without touching KiCad.
    pub fn write_io_elements_dry_run(
        &mut self,
        result: &RoutingResult,
        num_layers: u32,
        rules: &DesignRules,
        active_area_length_mm: f64,
    ) -> Result<WriteCoilsResult, KiCadError> {
        self.write_io_inner(
            result,
            num_layers,
            rules,
            active_area_length_mm,
            /* dry_run = */ true,
        )
    }

    /// Shared body for [`write_io_elements`](Self::write_io_elements) and
    /// [`write_io_elements_dry_run`](Self::write_io_elements_dry_run).
    fn write_io_inner(
        &mut self,
        result: &RoutingResult,
        num_layers: u32,
        rules: &DesignRules,
        active_area_length_mm: f64,
        dry_run: bool,
    ) -> Result<WriteCoilsResult, KiCadError> {
        let items = io_elements_to_board_items(result, num_layers, rules, active_area_length_mm);
        let items_attempted = items.len() as u32;

        let board_name = self.name().unwrap_or_else(|_| "<unknown>".to_string());
        eprintln!(
            "[pcbmotorgen::write_io_elements] io_pads={} io_traces={} board={} \
             num_layers={} items_attempted={} dry_run={}",
            result.io_pads.len(),
            result.io_traces.len(),
            board_name,
            num_layers,
            items_attempted,
            dry_run,
        );

        self.write_items(&items, dry_run || items.is_empty(), WritePolicy::Tally)
    }
}

#[cfg(test)]
mod via_span_tests {
    use super::*;

    #[test]
    fn via_span_validation_accepts_layer_pairs_and_rejects_invalid_endpoints() {
        let mut coil = PhaseCoil {
            routed_vias: vec![pcbmotorgen_routing::Via {
                position: pcbmotorgen_routing::Point::new(1.0, 2.0),
                from_layer: 0,
                to_layer: 1,
                net: "A".into(),
            }],
            ..Default::default()
        };
        assert!(!validate_via_spans(&[coil.clone()], 2).unwrap());
        assert!(validate_via_spans(&[coil.clone()], 4).unwrap());
        coil.routed_vias[0].to_layer = 3;
        assert!(!validate_via_spans(&[coil.clone()], 4).unwrap());
        coil.routed_vias[0].from_layer = 2;
        assert!(validate_via_spans(&[coil.clone()], 4).unwrap());
        assert!(validate_via_spans(&[coil.clone()], 3).is_err());
        coil.routed_vias[0].from_layer = 3;
        assert!(validate_via_spans(&[coil], 4).is_err());
    }
}
