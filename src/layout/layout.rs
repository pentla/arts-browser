use crate::layout::{BoxType, Dimensions, LayoutBox};
use crate::style::{Display, StyledNode};

// main関数から呼ばれるトップクラスの関数
pub fn layout_tree<'a>(node: &'a StyledNode, mut containing_block: Dimensions) -> LayoutBox<'a> {
    let viewport = containing_block.content;
    let mut root_box = build_layout_tree(node, false);
    if matches!(root_box.box_type, BoxType::InlineNode(_)) {
        let mut wrapper = LayoutBox::new(BoxType::AnonymouseBlock);
        wrapper.children.push(root_box);
        root_box = wrapper;
    }
    containing_block.content.height = 0.0;
    root_box.layout(containing_block);
    root_box.layout_positioned_descendants(viewport);
    root_box
}

fn build_layout_tree<'a>(style_node: &'a StyledNode<'a>, blockify: bool) -> LayoutBox<'a> {
    let mut root = LayoutBox::new(match style_node.display() {
        Display::Block | Display::Flex => BoxType::BlockNode(style_node),
        Display::Inline
            if blockify
                || style_node.value("position")
                    == Some(crate::css::Value::Keyword("absolute".into())) =>
        {
            BoxType::BlockNode(style_node)
        }
        Display::Inline => BoxType::InlineNode(style_node),
        Display::None => return LayoutBox::new(BoxType::AnonymouseBlock),
    });

    let flex = matches!(style_node.display(), Display::Flex);
    for child in &style_node.children {
        if matches!(child.display(), Display::None) {
            continue;
        }
        let child_box = build_layout_tree(
            child,
            flex && child.node.element_data.name != crate::html::ElementType::Text,
        );
        match child_box.box_type {
            BoxType::BlockNode(_) => root.children.push(child_box),
            _ => root.get_inline_container().children.push(child_box),
        }
    }
    return root;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{css::parse_css, html::parse_nodes, style::style_tree};

    fn viewport(width: f32) -> Dimensions {
        Dimensions {
            content: crate::layout::Rect {
                width,
                height: 200.0,
                ..Default::default()
            },
            ..Default::default()
        }
    }

    #[test]
    fn inline_boxes_share_a_line_until_the_next_word_does_not_fit() {
        let html = parse_nodes("<p><span>MMMM</span> <a>MMMM</a></p>");
        let css = parse_css("p { font-size: 16px; line-height: 28px; }");
        let style = style_tree(&html, &css);
        let wide = layout_tree(&style, viewport(200.0));
        assert_eq!(wide.dimensions.content.height, 28.0);
        let narrow = layout_tree(&style, viewport(65.0));
        let glyphs = &narrow.children[0].glyphs;
        assert_eq!(narrow.dimensions.content.height, 56.0);
        assert_eq!(glyphs.len(), 8);
        assert!(glyphs[3].x > glyphs[0].x);
        assert_eq!(glyphs[4].x, glyphs[0].x);
        assert_eq!(glyphs[4].baseline - glyphs[0].baseline, 28.0);
    }

    #[test]
    fn absolute_descendant_uses_positioned_ancestors_final_height() {
        let html = parse_nodes(
            r#"<div class="outer"><div class="inner"><div class="badge"></div></div></div>"#,
        );
        let css = parse_css(
            ".outer { position: relative; left: 10px; width: 100px; }
             .inner { height: 40px; }
             .badge { position: absolute; right: 5px; bottom: 5px; width: 15px; height: 10px; }",
        );
        let style = style_tree(&html, &css);
        let layout = layout_tree(&style, viewport(200.0));
        let badge = layout.children[0].children[0].dimensions.content;
        assert_eq!((badge.x, badge.y), (90.0, 25.0));
        assert_eq!(layout.dimensions.content.height, 40.0);
    }
}
