use crate::css::{Unit, Value};
use crate::layout::entity::Dimensions;
use crate::layout::layout_box::LayoutBox;

impl<'a> LayoutBox<'a> {
    // widthは親コンポーネントから計算可能だが、高さは子要素の合計値に左右される
    pub fn layout_block(&mut self, containing_block: Dimensions) {
        self.set_block_width(containing_block);
        self.layout_block_contents(containing_block);
    }

    fn layout_block_contents(&mut self, containing_block: Dimensions) {
        self.dimensions.content.height = 0.0;
        self.set_block_position(containing_block);
        if matches!(self.get_style_node().display(), crate::style::Display::Flex) {
            self.layout_flex_children();
        } else {
            self.layout_block_children();
        }
        self.set_block_height();

        if self.position().as_deref() == Some("relative") {
            let style = self.get_style_node();
            let x = style.value("left").map_or_else(
                || -style.value("right").map_or(0.0, |value| value.to_px()),
                |value| value.to_px(),
            );
            let y = style.value("top").map_or_else(
                || -style.value("bottom").map_or(0.0, |value| value.to_px()),
                |value| value.to_px(),
            );
            self.translate(x, y);
        }
    }

    pub fn set_block_width(&mut self, container_block: Dimensions) {
        let style = self.get_style_node();

        let auto = Value::Keyword("auto".to_string());
        let zero = Value::Length(0.0, Unit::Px);
        let margin_left = style.lookup("margin-left", "margin", &zero);
        let margin_right = style.lookup("margin-right", "margin", &zero);
        let border_left = style
            .lookup("border-left-width", "border-width", &zero)
            .to_px();
        let border_right = style
            .lookup("border-right-width", "border-width", &zero)
            .to_px();
        let padding_left = style.lookup("padding-left", "padding", &zero).to_px();
        let padding_right = style.lookup("padding-right", "padding", &zero).to_px();

        let parent_width = container_block.content.width;
        let edges = border_left + border_right + padding_left + padding_right;
        let border_box = style.value("box-sizing") == Some(Value::Keyword("border-box".into()));
        let resolve_width = |name| {
            let width = match style.value(name)? {
                Value::Length(px, Unit::Px) => px,
                Value::Percentage(percent) => parent_width * (percent / 100.0),
                _ => return None,
            };
            Some(if border_box {
                (width - edges).max(0.0)
            } else {
                width
            })
        };

        let specified = resolve_width("width");
        let available = parent_width - edges - margin_left.to_px() - margin_right.to_px();
        let tentative = specified.unwrap_or(available.max(0.0));
        let width = tentative
            .min(resolve_width("max-width").unwrap_or(f32::INFINITY))
            .max(resolve_width("min-width").unwrap_or(0.0));
        let remaining = available - width;

        let left_auto = margin_left == auto;
        let right_auto = margin_right == auto;
        let (left, right) = if (specified.is_none() && width == tentative) || remaining < 0.0 {
            (margin_left.to_px(), margin_right.to_px() + remaining)
        } else {
            match (left_auto, right_auto) {
                (true, true) => (remaining / 2.0, remaining / 2.0),
                (true, false) => (remaining, margin_right.to_px()),
                (false, _) => (margin_left.to_px(), margin_right.to_px() + remaining),
            }
        };

        let d = &mut self.dimensions;
        d.content.width = width;
        d.padding.left = padding_left;
        d.padding.right = padding_right;

        d.border.left = border_left;
        d.border.right = border_right;

        d.margin.left = left;
        d.margin.right = right;
    }

    pub fn set_block_position(&mut self, containing_block: Dimensions) {
        let style = self.get_style_node();
        let d = &mut self.dimensions;

        let zero = Value::Length(0.0, Unit::Px);

        d.margin.top = style.lookup("margin-top", "margin", &zero).to_px();
        d.margin.bottom = style.lookup("margin-bottom", "margin", &zero).to_px();

        d.border.top = style
            .lookup("border-top-width", "border-width", &zero)
            .to_px();
        d.border.bottom = style
            .lookup("border-bottom-width", "border-width", &zero)
            .to_px();

        d.padding.top = style.lookup("padding-top", "padding", &zero).to_px();
        d.padding.bottom = style.lookup("padding-bottom", "padding", &zero).to_px();

        d.content.x = containing_block.content.x + d.margin.left + d.border.left + d.padding.left;
        // boxはすべてのblockの下に配置する
        d.content.y = containing_block.content.height
            + containing_block.content.y
            + d.margin.top
            + d.border.top
            + d.padding.top;
    }

    pub fn layout_block_children(&mut self) {
        let d = &mut self.dimensions;
        for child in &mut self.children {
            if child.position().as_deref() != Some("absolute") {
                child.layout(*d);
                d.content.height += child.dimensions.margin_box().height;
            }
        }
    }

    fn layout_flex_children(&mut self) {
        let base = self.dimensions;
        let gap = self
            .get_style_node()
            .value("gap")
            .map_or(0.0, |value| value.to_px());
        let available = base.content.width;
        let flow = self
            .children
            .iter_mut()
            .filter(|child| child.position().as_deref() != Some("absolute"));
        let mut items = Vec::new();
        for child in flow {
            if matches!(child.box_type, super::BoxType::AnonymouseBlock) {
                let mut measuring = base;
                measuring.content.width = f32::INFINITY;
                child.layout(measuring);
                if child.glyphs.is_empty() {
                    continue;
                }
                let preferred = child.dimensions.content.width;
                items.push((child, preferred, 0.0, preferred, 0.0));
                continue;
            }
            child.set_block_width(base);
            let style = child.get_style_node();
            let preferred = if style.value("width").is_some() {
                child.dimensions.content.width
            } else {
                0.0
            };
            let number = |name, default| match style.value(name) {
                Some(Value::Number(value)) => value,
                _ => default,
            };
            let grow = number("flex-grow", 0.0);
            let shrink = number("flex-shrink", 1.0) * preferred;
            let zero = Value::Length(0.0, Unit::Px);
            child.dimensions.margin.left = style.lookup("margin-left", "margin", &zero).to_px();
            child.dimensions.margin.right = style.lookup("margin-right", "margin", &zero).to_px();
            let edges = child.dimensions.margin_box().width - child.dimensions.content.width;
            items.push((child, preferred, grow, shrink, edges));
        }
        let occupied: f32 = items
            .iter()
            .map(|(_, preferred, _, _, edges)| preferred + edges)
            .sum();
        let remaining = available - occupied - gap * items.len().saturating_sub(1) as f32;
        let total: f32 = items
            .iter()
            .map(|(_, _, grow, shrink, _)| if remaining >= 0.0 { *grow } else { *shrink })
            .sum();
        let mut x = base.content.x;
        for (child, preferred, grow, shrink, edges) in items {
            let weight = if remaining >= 0.0 { grow } else { shrink };
            let share = if total > 0.0 {
                remaining * weight / total
            } else {
                0.0
            };
            let mut slot = base;
            slot.content.x = x;
            slot.content.height = 0.0;
            let width = (preferred + share).max(0.0);
            if matches!(child.box_type, super::BoxType::AnonymouseBlock) {
                slot.content.width = width;
                child.layout(slot);
            } else {
                child.dimensions.content.width = width;
                child.layout_block_contents(slot);
            }
            x += width + edges + gap;
            self.dimensions.content.height = self
                .dimensions
                .content
                .height
                .max(child.dimensions.margin_box().height);
        }
    }

    pub fn layout_positioned_descendants(&mut self, ancestor: super::Rect) {
        let containing_rect = match self.position().as_deref() {
            Some("relative") | Some("absolute") => self.dimensions.padding_box(),
            _ => ancestor,
        };
        for child in &mut self.children {
            if child.position().as_deref() == Some("absolute") {
                child.layout_absolute(containing_rect);
            }
            child.layout_positioned_descendants(containing_rect);
        }
    }

    fn layout_absolute(&mut self, containing_rect: super::Rect) {
        let mut slot = Dimensions {
            content: containing_rect,
            ..Dimensions::default()
        };
        slot.content.height = 0.0;
        let style = self.get_style_node();
        let inset = |name| style.value(name).map(|value| value.to_px());
        let (left, right, top, bottom) =
            (inset("left"), inset("right"), inset("top"), inset("bottom"));
        slot.content.width =
            (slot.content.width - left.unwrap_or(0.0) - right.unwrap_or(0.0)).max(0.0);
        self.layout(slot);
        let border = self.dimensions.border_box();
        let x = match (left, right) {
            (Some(left), _) => left,
            (_, Some(right)) => containing_rect.width - right - border.width,
            _ => 0.0,
        };
        let y = match (top, bottom) {
            (Some(top), _) => top,
            (_, Some(bottom)) => containing_rect.height - bottom - border.height,
            _ => 0.0,
        };
        self.translate(x, y);
    }

    fn content_height(&self, height: f32) -> f32 {
        if self.get_style_node().value("box-sizing") == Some(Value::Keyword("border-box".into())) {
            let d = self.dimensions;
            (height - d.padding.top - d.padding.bottom - d.border.top - d.border.bottom).max(0.0)
        } else {
            height
        }
    }

    pub fn set_block_height(&mut self) {
        if let Some(Value::Length(height, Unit::Px)) = self.get_style_node().value("height") {
            self.dimensions.content.height = self.content_height(height);
        }
    }
}
