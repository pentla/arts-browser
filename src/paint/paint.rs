use crate::css::Value;
use crate::font::{
    rasterize::{generate_font, init_fontdue},
    FontMetrics,
};
use crate::layout::{BoxType, LayoutBox, Rect};
use crate::paint::background::render_background;
use crate::paint::border::render_borders;
use crate::paint::canvas::Canvas;
use crate::paint::entity::DisplayList;
use crate::paint::DisplayCommand;

pub fn build_display_list(layout_root: &LayoutBox) -> DisplayList {
    let mut list = Vec::new();
    render_layout_box(&mut list, layout_root);
    list
}

fn render_layout_box(list: &mut DisplayList, layout_box: &LayoutBox) {
    render_background(list, layout_box);
    render_borders(list, layout_box);
    let clips = match layout_box.box_type {
        BoxType::BlockNode(style) | BoxType::InlineNode(style) => {
            style.value("overflow") == Some(Value::Keyword("hidden".into()))
        }
        BoxType::AnonymouseBlock => false,
    };
    if clips {
        list.push(DisplayCommand::PushClip(
            layout_box.dimensions.padding_box(),
        ));
    }

    if !layout_box.glyphs.is_empty() {
        let font = init_fontdue();
        for glyph in &layout_box.glyphs {
            let (metrics, bitmap) = generate_font(&font, glyph.character, glyph.size);
            list.push(DisplayCommand::FontSubpixel(
                glyph.color,
                FontMetrics::from_fontdue_metrics(glyph.x, glyph.baseline, metrics),
                bitmap,
            ));
        }
    } else {
        for child in &layout_box.children {
            if child.position().is_none() {
                render_layout_box(list, child);
            }
        }
        for child in &layout_box.children {
            if child.position().is_some() {
                render_layout_box(list, child);
            }
        }
    }
    if clips {
        list.push(DisplayCommand::PopClip);
    }
}

pub fn paint(layout_root: &LayoutBox, bounds: Rect) -> Canvas {
    let display_list = build_display_list(layout_root);
    // println!("{:?}", display_list);
    let mut canvas = Canvas::new(bounds.width as usize, bounds.height as usize);
    for item in display_list {
        canvas.paint_item(&item);
    }
    canvas
}
