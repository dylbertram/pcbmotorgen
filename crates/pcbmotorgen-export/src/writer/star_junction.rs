use std::collections::BTreeSet;

use pcbmotorgen_dfm::DesignRules;
use pcbmotorgen_routing::io::PadSize;
use pcbmotorgen_routing::{IoPadKind, Point, RoutingResult};
use prost_types::Any;

use super::any_pack::pack_any;
use super::pad_writer::{board_footprint, pad_item, pad_stack};
use crate::layer_map::{coil_board_layer, is_partial_via, mm_to_nm};
use crate::proto::board::types::{BoardGraphicShape, NetTieDefinition};
use crate::proto::common::types::{
    graphic_shape::Geometry, GraphicAttributes, GraphicFillAttributes, GraphicFillType,
    GraphicSegmentAttributes, GraphicShape, StrokeAttributes, StrokeLineStyle,
};
use crate::{Distance, Kiid, LockedState, Vector2};

pub(crate) fn star_winding_items(
    mut routing: RoutingResult,
    pattern: &str,
    num_layers: u32,
    rules: &DesignRules,
    length_mm: f64,
) -> Result<Vec<Any>, String> {
    let junction = routing
        .star_junction
        .as_ref()
        .ok_or("Missing star-junction geometry.")?;
    let mut leads = junction
        .leads
        .iter()
        .map(|&index| {
            routing
                .segments
                .get(index)
                .ok_or("Invalid star-junction lead index.")
        })
        .collect::<Result<Vec<_>, _>>()?;
    if leads.len() < 2
        || junction.bus.len() + 1 != leads.len()
        || junction.driver_leads.len() != leads.len()
    {
        return Err("The star junction must connect every phase lead.".into());
    }
    let layer = leads[0].layer;
    if !(2..=32).contains(&num_layers) || (layer != 0 && layer != num_layers - 1) {
        return Err("The star junction must be on an outer copper layer.".into());
    }
    if routing
        .vias
        .iter()
        .any(|via| via.from_layer == via.to_layer || via.from_layer.max(via.to_layer) >= num_layers)
    {
        return Err(
            "The star winding contains a via outside its copper stack or with identical endpoints."
                .into(),
        );
    }
    let partial = routing
        .vias
        .iter()
        .any(|via| is_partial_via(via, num_layers));
    let board_layer = coil_board_layer(layer, num_layers, partial) as i32;
    let bus_indices: BTreeSet<_> = junction.bus.iter().copied().collect();
    for (&index, pair) in junction.bus.iter().zip(leads.windows(2)) {
        let segment = routing
            .segments
            .get(index)
            .ok_or("Invalid star-junction bus index.")?;
        if segment.is_active
            || segment.layer != layer
            || segment.start.distance_to(pair[0].end) > 1e-8
            || segment.end.distance_to(pair[1].end) > 1e-8
        {
            return Err("The star-junction bus does not match the declared phase contacts.".into());
        }
    }
    let mut nets = BTreeSet::new();
    for (lead, &driver_index) in leads.iter().zip(&junction.driver_leads) {
        if lead.is_active || lead.layer != layer || !nets.insert(&lead.net) {
            return Err(
                "The star junction requires one distinct contact per phase on the same layer."
                    .into(),
            );
        }
        let driver = routing
            .segments
            .get(driver_index)
            .ok_or("Invalid star driver lead index.")?;
        if driver.is_active || driver.layer != num_layers - 1 - layer || driver.net != lead.net {
            return Err(
                "Each star phase must have a matching driver lead on the opposite outer layer."
                    .into(),
            );
        }
    }
    let origin = leads[0].end;
    let offset_nm = mm_to_nm(length_mm / 2.0);
    // KiCad IPC deserializes footprint children in board coordinates.
    let point = |p: Point| Vector2 {
        x_nm: mm_to_nm(p.x) - offset_nm,
        y_nm: mm_to_nm(p.y),
    };
    let width = rules.trace_width_mm;
    let size = PadSize { x: width, y: width };
    leads.sort_by(|a, b| a.net.cmp(&b.net));
    let tie = NetTieDefinition {
        pad_number: leads.iter().map(|lead| lead.net.clone()).collect(),
    };
    let mut children = Vec::with_capacity(leads.len() + bus_indices.len());
    for lead in leads {
        children.push(pad_item(
            &lead.net,
            lead.net.clone(),
            IoPadKind::Smd,
            point(lead.end),
            pad_stack(&size, vec![board_layer], None),
        ));
    }
    for index in &bus_indices {
        let segment = &routing.segments[*index];
        let shape = BoardGraphicShape {
            shape: Some(GraphicShape {
                attributes: Some(GraphicAttributes {
                    stroke: Some(StrokeAttributes {
                        width: Some(Distance {
                            value_nm: mm_to_nm(width),
                        }),
                        style: StrokeLineStyle::SlsSolid as i32,
                        color: None,
                    }),
                    fill: Some(GraphicFillAttributes {
                        fill_type: GraphicFillType::GftUnfilled as i32,
                        color: None,
                    }),
                }),
                geometry: Some(Geometry::Segment(GraphicSegmentAttributes {
                    start: Some(point(segment.start)),
                    end: Some(point(segment.end)),
                })),
            }),
            layer: board_layer,
            net: None,
            id: Some(Kiid::default()),
            locked: LockedState::LsUnlocked as i32,
        };
        children.push(pack_any("kiapi.board.types.BoardGraphicShape", &shape));
    }
    let footprint = board_footprint(
        "Star_Junction".into(),
        IoPadKind::Smd,
        point(origin),
        children,
        vec![tie],
    );
    routing.star_junction = None;
    routing.segments = routing
        .segments
        .into_iter()
        .enumerate()
        .filter_map(|(index, segment)| (!bus_indices.contains(&index)).then_some(segment))
        .collect();
    let coils = pcbmotorgen_routing::routing_result_to_phase_coils(&routing, pattern);
    let mut items = super::coils_to_board_items(&coils, num_layers, rules, length_mm);
    items.push(pack_any("kiapi.board.types.FootprintInstance", &footprint));
    Ok(items)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{FootprintInstance, Pad, Track};
    use pcbmotorgen_routing::{generate_routing_result, RoutingContext};
    use prost::Message;

    #[test]
    fn generated_star_moves_only_the_neutral_bus_into_the_net_tie() {
        let context = RoutingContext {
            num_layers: 4,
            active_area_length_mm: 120.0,
            board_width_mm: 12.0,
            phases: 3,
            min_trace_mm: 0.2,
            trace_width_mm: 0.2,
            min_space_mm: 0.15,
            params: [("connection".into(), 2.0)].into(),
            ..Default::default()
        };
        let routing = generate_routing_result(&context, "infinity-braid").unwrap();
        let junction = routing.star_junction.as_ref().unwrap();
        let items = star_winding_items(
            routing.clone(),
            "infinity-braid",
            4,
            &DesignRules::default(),
            120.0,
        )
        .unwrap();
        let tracks: Vec<_> = items
            .iter()
            .filter(|item| item.type_url.ends_with(".Track"))
            .map(|item| Track::decode(item.value.as_slice()).unwrap())
            .collect();
        assert_eq!(tracks.len() + junction.bus.len(), routing.segments.len());
        assert_eq!(
            items
                .iter()
                .filter(|item| item.type_url.ends_with(".Via"))
                .count(),
            routing.vias.len()
        );
        let footprint = FootprintInstance::decode(items.last().unwrap().value.as_slice())
            .unwrap()
            .definition
            .unwrap();
        assert_eq!(footprint.net_ties[0].pad_number, ["A", "B", "C"]);
        assert_eq!(
            footprint.items.len(),
            junction.leads.len() + junction.bus.len()
        );
        assert_eq!(
            items
                .iter()
                .filter(|item| item.type_url.ends_with(".FootprintInstance"))
                .count(),
            1
        );
        for &index in &junction.driver_leads {
            let lead = &routing.segments[index];
            let position = Vector2 {
                x_nm: mm_to_nm(lead.end.x) - mm_to_nm(60.0),
                y_nm: mm_to_nm(lead.end.y),
            };
            let name = format!("/{}", lead.net);
            assert!(tracks
                .iter()
                .any(|track| track.end.as_ref() == Some(&position)
                    && track.net.as_ref().is_some_and(|net| net.name == name)));
        }
        for item in footprint
            .items
            .iter()
            .filter(|item| item.type_url.ends_with(".Pad"))
        {
            let pad = Pad::decode(item.value.as_slice()).unwrap();
            let position = pad.position.unwrap();
            let name = pad.net.unwrap().name;
            assert!(tracks
                .iter()
                .any(|track| track.end.as_ref() == Some(&position)
                    && track.net.as_ref().is_some_and(|net| net.name == name)));
        }
    }
}
