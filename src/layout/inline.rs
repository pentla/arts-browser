use crate::css::{Color, Value};
use crate::font::rasterize::init_fontdue;
use crate::layout::{BoxType, Rect};
use crate::style::StyledNode;

#[derive(Clone, Copy, Debug)]
pub struct Glyph {
    pub character: char,
    pub x: f32,
    pub baseline: f32,
    pub size: f32,
    pub color: Color,
}

#[derive(Clone, Copy)]
struct MeasuredGlyph {
    glyph: Glyph,
    advance: f32,
    line_height: f32,
}

fn collect_text<'a>(node: &'a StyledNode<'a>, text: &mut Vec<(&'a str, &'a StyledNode<'a>)>) {
    if matches!(node.display(), crate::style::Display::None) {
        return;
    }
    let content = &node.node.element_data.text;
    if !content.is_empty() {
        text.push((content, node));
    }
    for child in &node.children {
        collect_text(child, text);
    }
}

pub fn layout_inline_children(
    boxes: &[super::LayoutBox<'_>],
    bounds: Rect,
) -> (Vec<Glyph>, f32, f32) {
    let mut text = Vec::new();
    for child in boxes {
        if let BoxType::InlineNode(node) = child.box_type {
            collect_text(node, &mut text);
        }
    }
    if text.is_empty() {
        return (Vec::new(), 0.0, 0.0);
    }

    let font = init_fontdue();
    let mut words: Vec<(Option<MeasuredGlyph>, Vec<MeasuredGlyph>)> = Vec::new();
    let mut separator = None;
    let mut needs_word = true;
    for (content, style) in text {
        let size = style.value("font-size").map_or(24.0, |value| value.to_px());
        let line_height = match style.value("line-height") {
            Some(Value::Number(factor)) => size * factor,
            Some(value) => value.to_px(),
            None => size * 1.2,
        };
        let color = match style.value("color") {
            Some(Value::Color(color)) => color,
            _ => Color::from_rgba(0, 0, 0, 255),
        };
        for character in content.chars() {
            let character = if character.is_ascii_whitespace() {
                ' '
            } else {
                character
            };
            let measured = MeasuredGlyph {
                glyph: Glyph {
                    character,
                    x: 0.0,
                    baseline: 0.0,
                    size,
                    color,
                },
                advance: if size > 0.0 {
                    font.metrics(character, size).advance_width
                } else {
                    0.0
                },
                line_height,
            };
            if character == ' ' {
                if !needs_word {
                    separator = Some(measured);
                    needs_word = true;
                }
            } else {
                if needs_word {
                    words.push((separator.take(), Vec::new()));
                    needs_word = false;
                }
                words.last_mut().unwrap().1.push(measured);
            }
        }
    }

    let mut output = Vec::new();
    let mut line = Vec::new();
    let mut width = 0.0;
    let mut max_width: f32 = 0.0;
    let mut y = bounds.y;
    for (space, word) in words {
        let word_width: f32 = word.iter().map(|glyph| glyph.advance).sum();
        let spacing = space.map_or(0.0, |glyph| glyph.advance);
        if !line.is_empty() && width + spacing + word_width > bounds.width {
            y += finish_line(&mut line, &mut output, bounds.x, y);
            width = 0.0;
        }
        if !line.is_empty() {
            line.extend(space);
            width += spacing;
        }
        line.extend(word);
        width += word_width;
        max_width = max_width.max(width);
    }
    y += finish_line(&mut line, &mut output, bounds.x, y);
    (output, y - bounds.y, max_width)
}

fn finish_line(line: &mut Vec<MeasuredGlyph>, output: &mut Vec<Glyph>, mut x: f32, y: f32) -> f32 {
    let above = |item: &MeasuredGlyph| item.glyph.size + (item.line_height - item.glyph.size) / 2.0;
    let ascent = line.iter().map(above).fold(0.0, f32::max);
    let descent = line
        .iter()
        .map(|item| item.line_height - above(item))
        .fold(0.0, f32::max);
    for item in line.drain(..) {
        let mut glyph = item.glyph;
        glyph.x = x;
        glyph.baseline = y + ascent;
        if glyph.character != ' ' && glyph.size > 0.0 {
            output.push(glyph);
        }
        x += item.advance;
    }
    ascent + descent
}
